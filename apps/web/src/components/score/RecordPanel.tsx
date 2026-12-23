import {
  barAt,
  bpmTimeMap,
  buildTimeline,
  PPQ,
  type Score,
  type ScoreInstrument,
  type Timeline,
} from '@cifrasync/core';
import { ChevronLeft, ChevronRight, Circle, Keyboard, Mic, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import type { NoteEvent } from '../../lib/pitch';
import { getElements, type Caret } from '../../lib/score-edit';
import type { ScorePlayer, SoundSource } from '../../lib/score-player';
import { MAX_BPM, MIN_BPM } from '../../lib/score-prefs';
import { recordingScore, transcribe, type RecordedNote } from '../../lib/score-record';
import { Button, Field, IconButton, Select } from '../ui';
import { ListenPanel } from './ListenPanel';
import { Piano } from './Piano';
import type { ScoreSheetApi } from './ScoreSheet';

/** Teclas na posição de um piano, pelo lugar físico (vale em qualquer layout de teclado). */
const KEYS = [
  ['KeyA', 'A'],
  ['KeyW', 'W'],
  ['KeyS', 'S'],
  ['KeyE', 'E'],
  ['KeyD', 'D'],
  ['KeyF', 'F'],
  ['KeyT', 'T'],
  ['KeyG', 'G'],
  ['KeyY', 'Y'],
  ['KeyH', 'H'],
  ['KeyU', 'U'],
  ['KeyJ', 'J'],
  ['KeyK', 'K'],
  ['KeyO', 'O'],
  ['KeyL', 'L'],
  ['KeyP', 'P'],
  ['Semicolon', 'Ç'],
] as const;

const GRIDS = [
  { ticks: PPQ, label: 'Semínima' },
  { ticks: PPQ / 2, label: 'Colcheia' },
  { ticks: PPQ / 4, label: 'Semicolcheia' },
];

interface Session {
  timeline: Timeline;
  from: number;
  notes: RecordedNote[];
  open: Map<string, { midi: number; start: number }>;
}

/** Identifica a nota que vem do microfone. */
const HEARD = 'som';

/** Quanto tempo atrás o evento aconteceu: a tela pode atrasar o tratamento da tecla. */
const ago = (timeStamp: number) => {
  const ms = performance.now() - timeStamp;
  return ms > 0 && ms < 1000 ? ms : 0;
};

/** Gravação de uma linha pelo teclado, pelo piano da tela ou ouvindo o instrumento. */
export function RecordPanel({
  score,
  caret,
  songBpm,
  player,
  counting,
  sheet,
  sound,
  onLive,
  onDone,
}: {
  score: Score;
  caret: Caret;
  songBpm: number;
  player: ScorePlayer;
  counting: boolean;
  sheet: RefObject<ScoreSheetApi | null>;
  /** Som de arquivo da parte que está sendo gravada. */
  sound?: SoundSource | undefined;
  /** Partitura provisória durante a gravação; `null` quando termina. */
  onLive: (score: Score | null) => void;
  onDone: (score: Score, caret: Caret, message: string) => void;
}) {
  const part = score.parts.find((p) => p.id === caret.part) ?? score.parts[0]!;
  const instrument: ScoreInstrument = part.instrument;
  // mais lento que a música, para dar tempo de tocar certo
  const [bpm, setBpm] = useState(() => Math.max(40, Math.round((songBpm * 0.6) / 5) * 5));
  const [grid, setGrid] = useState(PPQ / 2);
  const [countIn, setCountIn] = useState(1);
  const [others, setOthers] = useState(true);
  const [root, setRoot] = useState(part.clef === 'bass' ? 48 : 60);
  const [recording, setRecording] = useState(false);
  const [source, setSource] = useState<'keys' | 'mic'>('keys');
  /** Nota que o microfone está ouvindo. */
  const [heard, setHeard] = useState<number | null>(null);
  const [bar, setBar] = useState(0);
  const [held, setHeld] = useState<ReadonlySet<number>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  const sounding = useRef(new Map<string, { midi: number; stop: () => void }>());
  const hearing = useRef<number | null>(null);
  const alive = useRef(true);

  const labels = useMemo(() => new Map(KEYS.map(([, label], i) => [root + i, label])), [root]);
  const line = { part: caret.part, voice: caret.voice };
  const changeOctave = (d: number) => setRoot((r) => Math.max(36, Math.min(72, r + d)));
  const showHeld = () => setHeld(new Set([...sounding.current.values()].map((s) => s.midi)));

  const press = (id: string, midi: number, timeStamp: number) => {
    if (sounding.current.has(id)) return;
    session.current?.open.set(id, { midi, start: player.getTick(ago(timeStamp)) });
    sounding.current.set(id, { midi, stop: player.hold(midi, instrument, sound) });
    showHeld();
  };
  const release = (id: string, timeStamp: number) => {
    sounding.current.get(id)?.stop();
    if (!sounding.current.delete(id)) return;
    const s = session.current;
    const n = s?.open.get(id);
    // apertada e solta ainda na contagem: não faz parte da música
    if (s && n) s.notes.push({ ...n, end: player.getTick(ago(timeStamp)) });
    s?.open.delete(id);
    showHeld();
  };
  const releaseAll = () => {
    for (const id of [...sounding.current.keys()]) release(id, performance.now());
  };
  const endHeard = (tick: number) => {
    const s = session.current;
    const n = s?.open.get(HEARD);
    if (s && n) s.notes.push({ ...n, end: tick });
    s?.open.delete(HEARD);
  };
  const onNote = (e: NoteEvent) => {
    hearing.current = e.type === 'on' ? e.midi : null;
    setHeard(hearing.current);
    const tick = player.getTickAt(e.time);
    if (e.type === 'off') endHeard(tick);
    else session.current?.open.set(HEARD, { midi: e.midi, start: tick });
  };

  const start = async () => {
    // o espaço também "clicaria" no botão em foco
    (document.activeElement as HTMLElement | null)?.blur();
    setNote(null);
    player.pause();
    const guide = recordingScore(score, caret, caret.measure, bpm);
    const timeline = buildTimeline(guide);
    player.setCountIn(countIn);
    player.setVolumes({
      parts: Object.fromEntries(guide.parts.map((p) => [p.id, others ? 0.7 : 0])),
      click: 0.9,
      audio: 0,
    });
    player.setScore(
      timeline,
      bpmTimeMap(guide, timeline, bpm),
      Object.fromEntries(guide.parts.map((p) => [p.id, p.instrument])),
    );
    player.stop();
    onLive(score);
    setBar(0);
    try {
      await player.play();
    } catch {
      onLive(null);
      return setNote('O navegador bloqueou o som. Tente de novo.');
    }
    if (!alive.current) return player.stop();
    // o que já soava antes de começar vale desde o primeiro tempo
    const open: Session['open'] = new Map();
    const tick = player.getTick();
    for (const [key, v] of sounding.current) open.set(key, { midi: v.midi, start: tick });
    if (hearing.current !== null) open.set(HEARD, { midi: hearing.current, start: tick });
    session.current = { timeline, from: caret.measure, notes: [], open };
    setRecording(true);
  };

  const finish = (save: boolean) => {
    const s = session.current;
    if (!s) return;
    releaseAll();
    endHeard(player.getTick());
    session.current = null;
    player.stop();
    setRecording(false);
    onLive(null);
    sheet.current?.setCursor(null);
    if (!save) return setNote('Gravação descartada.');
    const take = transcribe(score, line, s.from, s.timeline.bars, s.notes, grid);
    if (!take) return setNote('Nenhuma nota foi tocada: a partitura continua como estava.');
    const bars =
      take.first === take.last
        ? `no compasso ${take.first + 1}`
        : `do compasso ${take.first + 1} ao ${take.last + 1}`;
    const end = { ...caret, measure: take.last };
    onDone(
      take.score,
      { ...end, index: getElements(take.score, end).length - 1 },
      `Gravado ${bars}. Ctrl+Z desfaz.`,
    );
  };

  // desenha o cursor e, a cada compasso, o que já foi tocado
  const drawn = useRef(-1);
  const frame = () => {
    const s = session.current;
    if (!s) return;
    if (!player.isPlaying()) return finish(true);
    const tick = Math.max(0, player.getTick());
    const i = barAt(s.timeline, tick);
    if (i !== drawn.current) {
      drawn.current = i;
      setBar(i);
      const done = transcribe(score, line, s.from, s.timeline.bars, s.notes, grid)?.score ?? score;
      const missing = s.from + i + 2 - done.measures.length;
      const extra = Array.from({ length: Math.max(0, missing) }, () => ({ notes: {} }));
      onLive({ ...done, measures: [...done.measures, ...extra] });
    }
    sheet.current?.setCursor({
      measure: s.from + i,
      tick: tick - s.timeline.bars[i]!.start,
    });
  };

  const onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const down = e.type === 'keydown';
    const index = KEYS.findIndex(([code]) => code === e.code);
    if (!down) {
      release(e.code, e.timeStamp);
      return;
    }
    const mod = e.ctrlKey || e.metaKey || e.altKey;
    // gravando, nenhum atalho do editor pode mexer na partitura
    if (mod && !recording) return;
    if (!mod && !e.repeat) {
      if (index >= 0) press(e.code, root + index, e.timeStamp);
      else if (e.code === 'KeyZ') changeOctave(-12);
      else if (e.code === 'KeyX') changeOctave(12);
      else if (e.code === 'Space') {
        if (recording) finish(true);
        else void start();
      } else if (e.key === 'Escape' && recording) finish(false);
    }
    // letras e números aqui são o piano, não a digitação de notas
    if (recording || index >= 0 || /^(Key|Digit|Space|Semicolon)/.test(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  // os ouvintes ficam fixos e chamam sempre a versão mais recente das funções
  const latest = useRef({ onKey, frame, releaseAll });
  useEffect(() => {
    latest.current = { onKey, frame, releaseAll };
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => latest.current.onKey(e);
    const blur = () => latest.current.releaseAll();
    // na captura: chega antes dos atalhos do editor
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', key, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', key, true);
      window.removeEventListener('blur', blur);
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    drawn.current = -1;
    let id = 0;
    const loop = () => {
      id = requestAnimationFrame(loop);
      latest.current.frame();
    };
    loop();
    return () => cancelAnimationFrame(id);
  }, [recording]);
  useEffect(() => {
    alive.current = true;
    const voices = sounding.current;
    return () => {
      alive.current = false;
      session.current = null;
      for (const v of voices.values()) v.stop();
      voices.clear();
    };
  }, []);

  const changeBpm = (d: number) => setBpm((b) => Math.max(MIN_BPM, Math.min(MAX_BPM, b + d)));

  const chooseSource = (next: 'keys' | 'mic') => {
    setSource(next);
    hearing.current = null;
    setHeard(null);
    setNote(null);
  };
  const lit = heard === null ? held : new Set([...held, heard]);

  return (
    <div className="flex flex-col gap-2">
      {!recording && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Gravar com">
          <Button
            variant={source === 'keys' ? 'primary' : undefined}
            aria-pressed={source === 'keys'}
            onClick={() => chooseSource('keys')}
          >
            <Keyboard className="size-4" aria-hidden />
            Teclado
          </Button>
          <Button
            variant={source === 'mic' ? 'primary' : undefined}
            aria-pressed={source === 'mic'}
            onClick={() => chooseSource('mic')}
          >
            <Mic className="size-4" aria-hidden />
            Ouvir instrumento
          </Button>
        </div>
      )}
      {source === 'mic' && (
        <ListenPanel
          context={() => player.context()}
          musicKey={score.key}
          recording={recording}
          onNote={onNote}
        />
      )}
      <div className="flex flex-wrap items-end gap-2">
        {recording ? (
          <>
            <Button variant="primary" onClick={() => finish(true)}>
              <Square className="size-4" aria-hidden />
              Parar e escrever
            </Button>
            <Button onClick={() => finish(false)}>Descartar</Button>
            <strong role="status" className="flex min-h-11 items-center text-sm">
              {counting ? 'Contagem…' : `Gravando o compasso ${caret.measure + bar + 1}`}
            </strong>
          </>
        ) : (
          <>
            <Button variant="primary" onClick={() => void start()}>
              <Circle className="size-4 fill-current" aria-hidden />
              Gravar do compasso {caret.measure + 1}
            </Button>
            <div className="flex items-center">
              <IconButton label="Diminuir 5 BPM da gravação" onClick={() => changeBpm(-5)}>
                −5
              </IconButton>
              <IconButton label="Diminuir BPM da gravação" onClick={() => changeBpm(-1)}>
                −
              </IconButton>
              <span className="min-w-28 text-center text-sm tabular-nums">
                <strong>{bpm}</strong> <span className="text-muted">BPM (música: {songBpm})</span>
              </span>
              <IconButton label="Aumentar BPM da gravação" onClick={() => changeBpm(1)}>
                +
              </IconButton>
              <IconButton label="Aumentar 5 BPM da gravação" onClick={() => changeBpm(5)}>
                +5
              </IconButton>
            </div>
            <Field label="Menor figura">
              <Select
                value={grid}
                onChange={(e) => {
                  setGrid(Number(e.target.value));
                  e.target.blur();
                }}
                className="w-auto"
              >
                {GRIDS.map((g) => (
                  <option key={g.ticks} value={g.ticks}>
                    {g.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Contagem">
              <Select
                value={countIn}
                onChange={(e) => {
                  setCountIn(Number(e.target.value));
                  e.target.blur();
                }}
                className="w-auto"
              >
                <option value={1}>1 compasso</option>
                <option value={2}>2 compassos</option>
              </Select>
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={others}
                onChange={(e) => {
                  setOthers(e.target.checked);
                  e.target.blur();
                }}
                className="size-5 accent-(--accent)"
              />
              Ouvir o que já está escrito nas outras linhas
            </label>
          </>
        )}
      </div>
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 text-sm text-muted">
          {note ??
            (source === 'mic'
              ? 'Toque uma nota por vez, de preferência com fone, para o metrônomo não entrar no microfone. Espaço começa e termina, Esc descarta.'
              : 'Segure cada tecla pelo tempo da nota. Z e X mudam a oitava, espaço começa e termina, Esc descarta.')}
        </p>
        <IconButton label="Oitava abaixo (Z)" onClick={() => changeOctave(-12)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <span className="text-sm text-muted">Oitava</span>
        <IconButton label="Oitava acima (X)" onClick={() => changeOctave(12)}>
          <ChevronRight className="size-5" />
        </IconButton>
      </div>
      <Piano
        center={root + 8}
        labels={labels}
        held={lit}
        onHold={(midi, t) => press(`tela${midi}`, midi, t)}
        onRelease={(midi, t) => release(`tela${midi}`, t)}
      />
    </div>
  );
}
