import {
  barAt,
  bpmTimeMap,
  buildTimeline,
  formatKey,
  measureContexts,
  parseKey,
  parseScore,
  readingInstrument,
  scoreForReading,
  sourcePart,
  steadySync,
  syncedTimeMap,
  syncScale,
  transposeScore,
  type SyncPoint,
} from '@cifrasync/core';
import { deletePlayback, getPlayback, savePlayback, saveSong, saveSongSync } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Drum,
  Dumbbell,
  FileDown,
  Mic,
  Music2,
  Pause,
  Pencil,
  Play,
  SkipBack,
  SlidersHorizontal,
  Timer,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import { BpmControl } from '../components/BpmControl';
import { RhythmPanel } from '../components/RhythmPanel';
import { PdfDialog, ReadingOptions } from '../components/score/PdfDialog';
import { ScoreSheet, type ScoreSheetApi } from '../components/score/ScoreSheet';
import { MissingSounds, SoundPicker } from '../components/SoundPicker';
import { Button, Field, IconButton, Input, Select } from '../components/ui';
import { db, useSong } from '../lib/data';
import { useCanEditSong, useMyId, useSongShared } from '../lib/groups';
import { keyLabel } from '../lib/music';
import { ownSyncOf, useFileHash, useSharedSync, useSongGroup } from '../lib/playback-sync';
import { useSongRhythm } from '../lib/rhythm';
import { ScorePlayer } from '../lib/score-player';
import {
  audioIsOff,
  MAX_BPM,
  MIN_BPM,
  practiceBpm,
  READING_VOICES,
  readingVoices,
  savePracticeBpm,
  setAudioOff,
  useScorePrefs,
} from '../lib/score-prefs';
import { patchMeasure } from '../lib/score-edit';
import { updateScore, useFastSync, useSteadyScore } from '../lib/song-edit';
import { soundName } from '../lib/sound-catalog';
import { useScoreSounds } from '../lib/soundfont';
import { platform } from '../platform';

const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
};

const NO_POINTS: SyncPoint[] = [];

const decimal = (seconds: number) => seconds.toFixed(3).replace('.', ',');
const number = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : NaN);

function Toggle({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition ${on ? 'bg-accent text-accent-contrast' : 'text-muted hover:bg-surface-2'}`}
    >
      {children}
    </button>
  );
}

function Volume({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-28 shrink-0 truncate text-muted">{label}</span>
      <input
        type="range"
        min={0}
        max={1.5}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 min-w-0 flex-1 accent-(--accent)"
      />
    </label>
  );
}

export default function Partitura() {
  const { id } = useParams();
  const { state } = useLocation() as { state: { semitones?: number } | null };
  return <ScoreScreen songId={id} initialSemitones={state?.semitones ?? null} />;
}

/** Partitura tocada dentro do palco: as setas trocam de música, não de compasso. */
export interface StageQueue {
  index: number;
  total: number;
  /** Momento ("Intervalo") que vem antes desta música. */
  moment?: string;
  onNext: () => void;
  onPrev: () => void;
  onExit: () => void;
  /** Chamado antes de abrir o editor, para o palco voltar nesta música. */
  onLeave: () => void;
  onSemitones: (n: number) => void;
}

export function ScoreScreen({
  songId: id,
  initialSemitones,
  queue,
}: {
  songId: string | undefined;
  initialSemitones: number | null;
  queue?: StageQueue;
}) {
  const navigate = useNavigate();
  const song = useSong(id);
  const myId = useMyId();
  const audio = useLiveQuery(async () => (id ? ((await getPlayback(db, id)) ?? null) : null), [id]);
  const isMine = !!song && (!myId || song.ownerId === myId);
  /** Minha, ou de um repertório que o grupo todo edita. */
  const canEdit = useCanEditSong(song) ?? false;
  useFastSync(useSongShared(id));

  const [prefs, setPrefs] = useScorePrefs();
  const [player] = useState(() => new ScorePlayer());
  const [playing, setPlaying] = useState({ playing: false, counting: false });
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'mix' | 'playback' | 'ritmo' | null>(null);
  /** Parte cujo som está sendo escolhido. */
  const [soundOf, setSoundOf] = useState<string | null>(null);
  const [rate, setRate] = useState(1);
  const [bpmNow, setBpmNow] = useState<number | null>(null);
  const [semitonesNow, setSemitones] = useState<number | null>(initialSemitones);
  const [usePlaybackAudio, setPlaybackAudio] = useState(() => !audioIsOff(id));
  /** Fica guardado: a música que usa o ritmo no lugar do áudio abre assim da próxima vez. */
  const setUsePlaybackAudio = (on: boolean) => {
    setPlaybackAudio(on);
    if (id) setAudioOff(id, !on);
  };
  /** Modo treino: só partitura e metrônomo, num BPM próprio que não altera o da música. */
  const [practice, setPractice] = useState<{
    bpm: number;
    guide: boolean;
    metronome: boolean;
  } | null>(null);
  const [muted, setMuted] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [bar, setBar] = useState(0);
  const [intro, setIntro] = useState(0);
  /** Modo de sincronizar: pontos já marcados e o próximo compasso a marcar (a partir de 1). */
  const [sync, setSync] = useState<{ points: SyncPoint[]; next: number } | null>(null);
  /** Gravação sem andamento fixo: guarda cada marca em vez de um BPM inteiro. */
  const [varies, setVaries] = useState(false);
  /** Modo de sincronizar pelo BPM: o que está digitado (aceita vírgula). */
  const [tempo, setTempo] = useState<{ bpm: string; start: string } | null>(null);
  const syncing = !!sync || !!tempo;
  const [pdf, setPdf] = useState(false);
  const sheet = useRef<ScoreSheetApi>(null);
  const scroller = useRef<HTMLElement>(null);
  const inStage = !!queue;
  const exit = () => (queue ? queue.onExit() : navigate(-1));

  // ------------------------------------------------------------ partitura e tempo
  const scoreText = useSteadyScore(song, playing.playing);
  const written = useMemo(() => (scoreText ? parseScore(scoreText).score : null), [scoreText]);
  const semitones = semitonesNow ?? song?.transpose ?? 0;
  const score = useMemo(
    () => (written ? transposeScore(written, semitones) : null),
    [written, semitones],
  );
  // o som segue `score`; na folha, o que o instrumento lê
  const reading = readingInstrument(prefs.reading);
  const voices = readingVoices(prefs.readingVoices);
  const sheetScore = useMemo(
    () => (score && reading ? scoreForReading(score, { instrument: reading.id, voices }) : score),
    [score, reading, voices],
  );
  const timeline = useMemo(() => (score ? buildTimeline(score) : null), [score]);
  const savedBpm = song?.bpm ?? written?.bpm ?? 90;
  const songBpm = bpmNow ?? savedBpm;
  const bpm = practice?.bpm ?? songBpm;

  const withAudio = !!audio && usePlaybackAudio && !practice;
  const sharedSync = useSharedSync(song, written, myId, playing.playing);
  const ownSync = useMemo(() => ownSyncOf(audio), [audio]);
  const activeSync = ownSync ?? sharedSync;
  const songGroup = useSongGroup(id, sharedSync?.userId);
  const fileHash = useFileHash(audio?.data);
  const points = activeSync?.points ?? NO_POINTS;
  /** BPM constante da gravação, se a sincronia foi feita assim: não depende do BPM da música. */
  const steadyBpm = activeSync?.bpm ?? null;
  const mapBpm = withAudio && points.length ? (steadyBpm ?? bpm) : bpm;
  const nominal = useMemo(
    () => (score && timeline ? bpmTimeMap(score, timeline, mapBpm) : null),
    [score, timeline, mapBpm],
  );
  const map = useMemo(
    () => (nominal && timeline && withAudio ? syncedTimeMap(nominal, timeline, points) : nominal),
    [nominal, timeline, withAudio, points],
  );
  /** Andamento da gravação: o informado ou, sem ele, o medido pelos pontos de sincronia. */
  const recordedBpm = !audio
    ? null
    : steadyBpm && points.length
      ? steadyBpm
      : nominal && timeline && points.length > 1
        ? mapBpm / syncScale(nominal, timeline, points)
        : null;
  const audioBpm = withAudio ? recordedBpm : null;
  // no treino quem manda é o BPM, não a velocidade
  const activeRate = practice ? 1 : rate;
  const shownBpm = (audioBpm ?? bpm) * activeRate;
  /** Aonde o treino quer chegar: o andamento em que a música toca com o playback. */
  const targetBpm = Math.round(recordedBpm ?? songBpm);
  const guideOn = practice ? practice.guide : prefs.guide;
  const metronomeOn = practice ? practice.metronome : prefs.metronome;

  // ------------------------------------------------------------ player
  useEffect(() => {
    player.listen(setPlaying, setError);
    return () => player.dispose();
  }, [player]);
  const { missing } = useScoreSounds(player, written?.parts);
  const bytes = audio?.data;
  const audioType = audio?.type;
  useEffect(() => {
    player.setPlayback(withAudio && bytes ? new Blob([bytes], { type: audioType }) : null);
  }, [player, withAudio, bytes, audioType]);
  useEffect(() => {
    if (timeline && map && score)
      player.setScore(
        timeline,
        map,
        Object.fromEntries(score.parts.map((p) => [p.id, p.instrument])),
      );
  }, [player, timeline, map, score, withAudio, bytes]);
  useEffect(() => {
    player.setRate(syncing ? 1 : activeRate);
    player.setCountIn(prefs.countIn && !syncing ? 1 : 0);
    const guide = guideOn && !syncing ? prefs.guideVolume : 0;
    player.setVolumes({
      parts: Object.fromEntries((written?.parts ?? []).map((p) => [p.id, muted[p.id] ? 0 : guide])),
      click: metronomeOn && !syncing ? prefs.clickVolume : 0,
      audio: prefs.playbackVolume,
    });
  }, [player, prefs, activeRate, guideOn, metronomeOn, syncing, muted, written]);

  const rhythm = useSongRhythm({
    songId: id,
    myId,
    score,
    timeline,
    player,
    playing: playing.playing,
    enabled: !practice && !syncing && !withAudio,
    prefs,
  });
  const rhythmGroup = useSongGroup(id, rhythm.group?.userId);
  const contexts = useMemo(() => (score ? measureContexts(score) : []), [score]);

  useEffect(() => {
    if (inStage) return; // o palco já cuida da tela ligada
    void platform().keepAwake(true);
    return () => void platform().keepAwake(false);
  }, [inStage]);

  // cursor a cada quadro, lendo a posição que se ouve
  const syncNext = tempo ? 1 : sync?.next;
  useEffect(() => {
    if (!timeline) return;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (syncNext !== undefined) {
        const target = timeline.bars[syncNext - 1];
        sheet.current?.setCursor(target ? { measure: target.measure, tick: 0 } : null);
        return;
      }
      const tick = Math.min(player.getTick(), timeline.end - 1);
      const i = barAt(timeline, Math.max(0, tick));
      const b = timeline.bars[i];
      if (b) sheet.current?.setCursor({ measure: b.measure, tick: Math.max(0, tick - b.start) });
      setBar(i);
      setIntro(player.isPlaying() ? Math.ceil(player.getIntroRemaining() - 0.05) : 0);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [player, timeline, syncNext]);

  const toggle = () => {
    setError(null);
    if (player.isPlaying()) player.pause();
    else void player.play();
  };
  const goToBar = (i: number) => {
    const target = timeline?.bars[Math.max(0, Math.min(i, timeline.bars.length - 1))];
    if (target) player.seekTick(target.start);
  };

  // ------------------------------------------------------------ treino
  const startPractice = () => {
    if (!id) return;
    player.stop();
    setPanel(null);
    setPractice({ bpm: practiceBpm(id, targetBpm), guide: true, metronome: true });
  };
  const endPractice = () => {
    player.stop();
    setPractice(null);
  };
  const changeBpm = (next: number) => {
    if (practice && id) {
      setPractice({ ...practice, bpm: next });
      savePracticeBpm(id, next);
      return;
    }
    // o número mostrado já conta a velocidade escolhida
    setBpmNow(Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(next / activeRate))));
  };

  // ------------------------------------------------------------ playback e sincronia
  const syncedBy =
    sharedSync?.userId === myId ? 'você' : (songGroup?.author ?? 'outra pessoa do grupo');
  /** O áudio daqui não é o usado na sincronia do grupo: a partitura pode ficar fora do tempo. */
  const otherFile =
    !ownSync && !!sharedSync?.fileHash && !!fileHash && sharedSync.fileHash !== fileHash;

  /** Ajuste só desta pessoa (`null` volta para a sincronia do grupo). */
  const saveOwnSync = async (next: SyncPoint[] | null, steady: number | null) => {
    if (!audio) return;
    const { sync: _points, syncBpm: _bpm, ...rest } = audio;
    await savePlayback(db, {
      ...rest,
      ...(next ? { sync: next } : {}),
      ...(next && steady ? { syncBpm: steady } : {}),
    });
  };

  const savePoints = async (next: SyncPoint[], steady: number | null, toGroup = !ownSync) => {
    if (!written || !song || !audio) return;
    const rounded = next.map((p) => ({ bar: p.bar, time: Math.round(p.time * 1000) / 1000 }));
    if (!toGroup) return saveOwnSync(rounded, steady);
    await saveSongSync(db, {
      songId: song.id,
      fileName: audio.name.slice(0, 255),
      fileHash: fileHash ?? '',
      points: rounded,
      bpm: steady,
    });
    // também dentro da partitura: é de lá que as versões antigas do app e o backup leem
    if (isMine)
      await updateScore(song.id, (s) => ({
        ...s,
        playback: {
          points: rounded,
          ...(steady ? { bpm: steady } : {}),
          file: audio.name,
        },
      }));
  };

  const chooseAudio = async () => {
    if (!song) return;
    const file = await platform().openFile(Object.keys(AUDIO_TYPES).map((e) => `.${e}`));
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const type = file.type || AUDIO_TYPES[ext];
    if (!type?.startsWith('audio/')) {
      setError('Escolha um arquivo de áudio (mp3, m4a, ogg, wav ou flac).');
      return;
    }
    try {
      await savePlayback(db, {
        songId: song.id,
        name: file.name,
        type,
        // copia o conteúdo: no Android a referência ao arquivo original pode expirar
        data: await file.arrayBuffer(),
      });
      setUsePlaybackAudio(true);
      setError(null);
    } catch {
      setError('Não foi possível guardar o áudio. Verifique o espaço livre no aparelho.');
    }
  };

  /** Troca as marcas por um BPM inteiro e o começo que melhor combina com elas. */
  const saveSteady = async (marks: SyncPoint[]) => {
    const steady = score && timeline && steadySync(score, timeline, marks);
    if (steady) await savePoints([{ bar: 1, time: steady.start }], steady.bpm);
    // uma marca só: não há o que medir, vale o BPM da música
    else await savePoints(marks, Math.round(savedBpm));
  };

  const startTempo = () => {
    player.stop();
    setRate(1);
    setPanel(null);
    const first = steadyBpm ? points[0] : undefined;
    setTempo({
      bpm: String(Math.round(recordedBpm ?? savedBpm)),
      start: first ? decimal(first.time) : '',
    });
  };
  const tempoBpm = tempo ? number(tempo.bpm) : NaN;
  const tempoStart = tempo ? number(tempo.start) : NaN;
  const tempoOk = tempoBpm >= MIN_BPM && tempoBpm <= MAX_BPM && Number.isFinite(tempoStart);
  const markStart = () => {
    if (tempo && player.isPlaying()) setTempo({ ...tempo, start: decimal(player.getMediaTime()) });
  };
  const endTempo = async (save: boolean) => {
    if (save && !tempoOk) return;
    player.stop();
    if (save) {
      await savePoints([{ bar: 1, time: tempoStart }], tempoBpm);
      // volta para o painel: é lá que se confere e se faz o ajuste fino
      setPanel('playback');
    }
    setTempo(null);
  };

  const startSync = () => {
    player.stop();
    setRate(1);
    setPanel(null);
    setSync({ points: [], next: 1 });
  };
  const markBar = () => {
    if (!sync || !timeline || !player.isPlaying()) return;
    const time = player.getMediaTime();
    if (sync.next > timeline.bars.length || time <= (sync.points.at(-1)?.time ?? -1)) return;
    setSync({ points: [...sync.points, { bar: sync.next, time }], next: sync.next + 1 });
  };
  const endSync = async (save: boolean) => {
    player.stop();
    if (save && sync?.points.length)
      await (varies ? savePoints(sync.points, null) : saveSteady(sync.points));
    setSync(null);
  };
  const nudge = (ms: number) =>
    void savePoints(
      points.map((p) => ({ ...p, time: p.time + ms / 1000 })),
      steadyBpm,
    );

  /** Rola a partitura; na ponta, passa para a música vizinha (pedal que manda ↓ e ↑). */
  const scrollOrSkip = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el || !queue) return;
    const atEdge =
      dir > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 4 : el.scrollTop <= 4;
    if (!atEdge) el.scrollBy({ top: dir * el.clientHeight * 0.8, behavior: 'smooth' });
    else if (dir > 0) queue.onNext();
    else queue.onPrev();
  };

  // ------------------------------------------------------------ teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const onRange = tag === 'INPUT' && (e.target as HTMLInputElement).type === 'range';
      if (tag === 'SELECT' || onRange || e.ctrlKey || e.metaKey) return;
      if (tag === 'INPUT' && (!queue || syncing || e.key === ' ')) return;
      if (e.key === ' ' || (syncing && e.key === 'Enter')) {
        e.preventDefault();
        if (e.repeat) return;
        if (tempo && player.isPlaying()) markStart();
        else if (sync && player.isPlaying()) markBar();
        else toggle();
      } else if (syncing) return;
      else if (queue && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        scrollOrSkip(e.key === 'ArrowDown' ? 1 : -1);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (queue) {
          if (!e.repeat) queue.onNext();
        } else goToBar(bar + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (queue) {
          if (!e.repeat) queue.onPrev();
        } else goToBar(bar - 1);
      } else if (e.key === 'Home') player.stop();
      else if (e.key === 'Escape') {
        if (panel) setPanel(null);
        else exit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------ render
  if (song === undefined || audio === undefined) return null;
  if (!song || !written || !score || !sheetScore || !timeline)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p>{song ? 'Esta música ainda não tem partitura.' : 'Música não encontrada.'}</p>
        {song && canEdit && !song.content.trim() && (
          <Link to={`/partitura/${song.id}/editar`} replace className="text-accent underline">
            Criar partitura
          </Link>
        )}
        <Link to="/" className="text-accent underline">
          Voltar para as músicas
        </Link>
      </div>
    );

  const picking = canEdit ? written.parts.find((p) => p.id === soundOf) : undefined;
  const visible = score.parts.filter((p) => !hidden[p.id]).map((p) => p.id);
  const soundingKey = parseKey(score.key);
  const bars = timeline.bars.length;
  const measureNow = timeline.bars[Math.min(bar, bars - 1)]!.measure;
  const panelTitle =
    panel === 'mix' ? 'Ajustes' : panel === 'ritmo' ? 'Acompanhamento' : 'Playback';

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <IconButton label={queue ? 'Sair do palco' : 'Voltar'} onClick={exit}>
          {queue ? <X className="size-5" /> : <ArrowLeft className="size-5" />}
        </IconButton>
        {queue && queue.total > 1 && !syncing && (
          <div className="flex shrink-0 items-center">
            <IconButton
              label="Música anterior"
              disabled={queue.index === 0}
              onClick={queue.onPrev}
              className="max-sm:w-8"
            >
              <ChevronLeft className="size-5" />
            </IconButton>
            <span className="text-sm text-muted tabular-nums">
              {queue.index + 1}/{queue.total}
            </span>
            <IconButton
              label="Próxima música"
              disabled={queue.index === queue.total - 1}
              onClick={queue.onNext}
              className="max-sm:w-8"
            >
              <ChevronRight className="size-5" />
            </IconButton>
          </div>
        )}
        <h1 className="min-w-0 flex-1 truncate font-semibold">
          {song.title}
          {song.artist && <span className="font-normal text-muted"> · {song.artist}</span>}
        </h1>
        <div className={`shrink-0 ${queue ? 'w-20 sm:w-32' : 'w-32'}`}>
          <Select
            aria-label="Tom"
            value={semitones}
            onChange={(e) => {
              setSemitones(Number(e.target.value));
              queue?.onSemitones(Number(e.target.value));
              // devolve as setas do teclado para a navegação
              if (queue) e.target.blur();
            }}
            className="font-mono"
          >
            {Array.from({ length: 23 }, (_, i) => i - 11).map((n) => {
              const key = parseKey(transposeScore({ ...written, measures: [] }, n).key);
              return (
                <option key={n} value={n}>
                  {keyLabel(key)} {n ? `(${n > 0 ? '+' : ''}${n})` : ''}
                </option>
              );
            })}
          </Select>
        </div>
        {canEdit && !syncing && (
          <IconButton
            label="Editar partitura"
            onClick={() => {
              queue?.onLeave();
              navigate(`/partitura/${song.id}/editar`);
            }}
          >
            <Pencil className="size-5" />
          </IconButton>
        )}
      </header>

      {queue?.moment && (
        <div className="shrink-0 bg-surface-2 px-3 py-1 text-center text-sm">{queue.moment}</div>
      )}

      <main ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-1 py-2 md:px-6">
        {reading && (
          <p className="px-2 pb-1 text-sm text-muted">
            Escrita para {reading.name}, em {keyLabel(parseKey(sheetScore.key))}. O som continua em{' '}
            {keyLabel(parseKey(score.key))}.
          </p>
        )}
        <ScoreSheet
          ref={sheet}
          score={sheetScore}
          zoom={prefs.zoom}
          parts={sheetScore.parts
            .map((p) => p.id)
            .filter((p) => !visible.length || visible.includes(sourcePart(p)))}
          onPick={(p) => {
            if (syncing) return;
            // compasso repetido: prefere a passagem mais perto de onde a música está
            const all = timeline.bars
              .map((b, i) => ({ i, b }))
              .filter(({ b }) => b.measure === p.measure)
              .sort((a, b) => Math.abs(a.i - bar) - Math.abs(b.i - bar));
            if (all[0]) goToBar(all[0].i);
          }}
        />
        <div className="h-[40vh]" />
      </main>

      {error && (
        <p role="alert" className="shrink-0 bg-surface px-4 py-2 text-center text-sm text-danger">
          {error}
        </p>
      )}

      {missing.length > 0 && !queue && !syncing && panel !== 'mix' && !playing.playing && (
        <div className="shrink-0 border-t border-border bg-surface px-4 py-2">
          <div className="mx-auto max-w-2xl">
            <MissingSounds missing={missing} />
          </div>
        </div>
      )}

      {pdf && (
        <PdfDialog
          score={{ ...score, bpm: songBpm }}
          title={song.title}
          artist={song.artist}
          reading={prefs.reading}
          voices={voices}
          {...(visible.length ? { shown: visible } : {})}
          onClose={() => setPdf(false)}
        />
      )}

      {picking && (
        <SoundPicker
          part={picking}
          player={player}
          onChange={({ instrument, sound }) =>
            void updateScore(song.id, (s) => ({
              ...s,
              parts: s.parts.map((p) => {
                if (p.id !== picking.id) return p;
                const { sound: _s, ...rest } = p;
                return { ...rest, instrument, ...(sound ? { sound } : {}) };
              }),
            }))
          }
          onClose={() => setSoundOf(null)}
        />
      )}

      {panel && (
        <section
          aria-label={panelTitle}
          className="max-h-[55vh] shrink-0 overflow-y-auto border-t border-border bg-surface p-4"
        >
          <div className="mx-auto max-w-2xl">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">{panelTitle}</h2>
              <IconButton label="Fechar painel" onClick={() => setPanel(null)}>
                <X className="size-5" />
              </IconButton>
            </div>
            {panel === 'ritmo' ? (
              <RhythmPanel
                rhythm={rhythm}
                prefs={prefs}
                setPrefs={setPrefs}
                inGroup={!!rhythmGroup?.inGroup}
                author={rhythm.group?.userId === myId ? 'você' : (rhythmGroup?.author ?? null)}
                songTime={written.time}
                measure={{
                  index: measureNow,
                  data: written.measures[measureNow]!,
                  time: contexts[measureNow]!.time,
                }}
                playing={playing.playing}
                audioOn={withAudio}
                onToggle={toggle}
                onUseInsteadOfAudio={() => {
                  setUsePlaybackAudio(false);
                  setPrefs({ backing: true });
                }}
                onMark={
                  canEdit
                    ? (mark, at) =>
                        updateScore(song.id, (s) => patchMeasure(s, at, { rhythm: mark }))
                    : undefined
                }
              />
            ) : panel === 'mix' ? (
              <>
                <label className="flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-muted">Tamanho</span>
                  <input
                    type="range"
                    min={0.6}
                    max={2.2}
                    step={0.1}
                    value={prefs.zoom}
                    onChange={(e) => setPrefs({ zoom: Number(e.target.value) })}
                    className="h-11 min-w-0 flex-1 accent-(--accent)"
                  />
                </label>
                <div className="flex min-h-11 items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-muted">Escrita para</span>
                  <Select
                    aria-label="Escrita para"
                    value={reading?.id ?? ''}
                    onChange={(e) => setPrefs({ reading: e.target.value })}
                    className="min-w-0 flex-1"
                  >
                    <ReadingOptions />
                  </Select>
                  <Button onClick={() => setPdf(true)}>
                    <FileDown className="size-4" aria-hidden />
                    PDF
                  </Button>
                </div>
                {reading && (
                  <label className="flex min-h-11 items-center gap-3 text-sm">
                    <span className="w-28 shrink-0 text-muted">Notas juntas</span>
                    <Select
                      value={voices}
                      onChange={(e) => setPrefs({ readingVoices: e.target.value })}
                      className="min-w-0 flex-1"
                    >
                      {READING_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                <Volume
                  label="Partitura"
                  value={prefs.guideVolume}
                  onChange={(guideVolume) => setPrefs({ guideVolume })}
                />
                <Volume
                  label="Metrônomo"
                  value={prefs.clickVolume}
                  onChange={(clickVolume) => setPrefs({ clickVolume })}
                />
                {audio && (
                  <Volume
                    label="Playback"
                    value={prefs.playbackVolume}
                    onChange={(playbackVolume) => setPrefs({ playbackVolume })}
                  />
                )}
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={prefs.countIn}
                    onChange={(e) => setPrefs({ countIn: e.target.checked })}
                    className="size-5 accent-(--accent)"
                  />
                  Contar um compasso antes de começar
                </label>
                {score.parts.map((p) => (
                  <div key={p.id} className="flex min-h-11 items-center gap-3 text-sm">
                    <span className="w-28 shrink-0 truncate text-muted">
                      {score.parts.length > 1 ? `Som: ${p.name}` : 'Som'}
                    </span>
                    {canEdit ? (
                      <Button
                        className="min-w-0"
                        aria-label={`Som de ${p.name}: ${soundName(p)}`}
                        onClick={() => setSoundOf(p.id)}
                      >
                        <span className="truncate">{soundName(p)}</span>
                        <ChevronRight className="size-4 shrink-0" aria-hidden />
                      </Button>
                    ) : (
                      <span className="truncate">{soundName(p)}</span>
                    )}
                  </div>
                ))}
                <MissingSounds missing={missing} />
                {score.parts.length > 1 &&
                  score.parts.map((p) => (
                    <div key={p.id} className="flex min-h-11 items-center gap-4 text-sm">
                      <span className="w-28 shrink-0 truncate text-muted">{p.name}</span>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!hidden[p.id]}
                          onChange={(e) => setHidden({ ...hidden, [p.id]: !e.target.checked })}
                          className="size-5 accent-(--accent)"
                        />
                        Mostrar
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!muted[p.id]}
                          onChange={(e) => setMuted({ ...muted, [p.id]: !e.target.checked })}
                          className="size-5 accent-(--accent)"
                        />
                        Tocar
                      </label>
                    </div>
                  ))}
              </>
            ) : audio ? (
              <div className="flex flex-col gap-3 text-sm">
                <div className="flex items-center gap-2">
                  <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={usePlaybackAudio}
                      onChange={(e) => setUsePlaybackAudio(e.target.checked)}
                      className="size-5 shrink-0 accent-(--accent)"
                    />
                    <span className="truncate">Tocar com “{audio.name}”</span>
                  </label>
                  <Button onClick={() => void chooseAudio()}>Trocar</Button>
                  <IconButton
                    label="Remover áudio"
                    onClick={() => {
                      if (confirm('Remover o áudio deste aparelho? A sincronia continua salva.'))
                        void deletePlayback(db, song.id);
                    }}
                  >
                    <Trash2 className="size-5" />
                  </IconButton>
                </div>
                <p className="text-muted">
                  {points.length === 0
                    ? 'Ainda não sincronizado: a partitura começa junto com o áudio e segue o BPM da música.'
                    : steadyBpm
                      ? `Gravação em ${steadyBpm.toLocaleString('pt-BR')} BPM fixos · compasso 1 em ${decimal(points[0]!.time)} s.`
                      : points.length === 1
                        ? `Compasso ${points[0]!.bar} em ${points[0]!.time.toFixed(2)} s, seguindo o BPM da música.`
                        : `${points.length} compassos marcados · andamento variável, em média ${Math.round(recordedBpm ?? bpm)} BPM.`}
                </p>
                {ownSync ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-full">Usando um ajuste só seu, neste aparelho.</span>
                    {sharedSync && (
                      <Button onClick={() => void saveOwnSync(null, null)}>
                        Usar a sincronia do grupo
                      </Button>
                    )}
                    {(songGroup?.inGroup || isMine) && (
                      <Button
                        title="Substitui a sincronia de todos por este ajuste"
                        onClick={() =>
                          void savePoints(points, steadyBpm, true).then(() =>
                            saveOwnSync(null, null),
                          )
                        }
                      >
                        Usar este ajuste para todos
                      </Button>
                    )}
                  </div>
                ) : (
                  songGroup?.inGroup && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-full">
                        {sharedSync ? (
                          <>
                            Sincronizado por <strong>{syncedBy}</strong>.{' '}
                          </>
                        ) : null}
                        O que você mudar aqui vale para todo o grupo.
                      </span>
                      {sharedSync && (
                        <Button onClick={() => void saveOwnSync(points, steadyBpm)}>
                          Ajustar só para mim
                        </Button>
                      )}
                    </div>
                  )
                )}
                {otherFile && (
                  <p role="status" className="rounded-xl border border-border p-3">
                    O seu áudio não é o mesmo arquivo usado na sincronia (“{sharedSync?.fileName}”).
                    Se a partitura ficar fora do tempo, peça o mesmo arquivo a quem sincronizou ou
                    ajuste só para você.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" onClick={startTempo} disabled={!usePlaybackAudio}>
                    {steadyBpm ? 'Mudar BPM e começo' : 'Informar BPM e começo'}
                  </Button>
                  <Button onClick={startSync} disabled={!usePlaybackAudio}>
                    Marcar compassos
                  </Button>
                  {!steadyBpm && points.length > 1 && (
                    <Button
                      title="Troca as marcas por um andamento constante"
                      onClick={() => void saveSteady(points)}
                    >
                      Fixar em {score && steadySync(score, timeline, points)?.bpm} BPM
                    </Button>
                  )}
                  {audioBpm && canEdit && Math.round(audioBpm) !== savedBpm && (
                    <Button
                      onClick={() => {
                        setBpmNow(null);
                        void saveSong(db, { id: song.id, bpm: Math.round(audioBpm) });
                      }}
                    >
                      Usar {Math.round(audioBpm)} BPM na música
                    </Button>
                  )}
                </div>
                {points.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted">Ajuste fino da partitura:</span>
                    {[-50, -10, 10, 50].map((ms) => (
                      <Button key={ms} onClick={() => nudge(ms)}>
                        {ms > 0 ? `+${ms}` : ms} ms
                      </Button>
                    ))}
                    <span className="w-full text-xs text-muted">
                      Partitura entrando antes do áudio? Use “+”. Entrando depois? Use “−”.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3 text-sm">
                <p className="text-muted">
                  Escolha o áudio (playback) desta música para tocar junto com a partitura. O
                  arquivo fica só neste aparelho; a sincronia vai com a música para todo o grupo.
                  {sharedSync?.fileName && (
                    <>
                      {' '}
                      Já está sincronizada por {syncedBy} com <strong>{sharedSync.fileName}</strong>
                      : escolha o mesmo arquivo.
                    </>
                  )}
                </p>
                <Button variant="primary" onClick={() => void chooseAudio()}>
                  <AudioLines className="size-4" aria-hidden />
                  Escolher áudio
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {tempo ? (
        <footer
          data-bottom-bar
          className="shrink-0 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <form
            className="mx-auto flex max-w-2xl flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void endTempo(true);
            }}
          >
            <p className="text-center text-sm text-muted">
              Digite o BPM da gravação e diga onde o compasso 1 começa: em segundos ou tocando no
              botão na hora certa.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="BPM da gravação">
                <Input
                  inputMode="decimal"
                  value={tempo.bpm}
                  onChange={(e) => setTempo({ ...tempo, bpm: e.target.value })}
                />
              </Field>
              <Field label="Compasso 1 começa em (segundos)">
                <Input
                  inputMode="decimal"
                  placeholder="Ex.: 0 ou 6,5"
                  value={tempo.start}
                  onChange={(e) => setTempo({ ...tempo, start: e.target.value })}
                />
              </Field>
            </div>
            {playing.playing ? (
              <button
                type="button"
                onPointerDown={(e) => {
                  // no toque, não ao soltar: a precisão do ponto depende disso
                  e.preventDefault();
                  markStart();
                }}
                className="min-h-20 rounded-2xl bg-accent text-lg font-semibold text-accent-contrast active:opacity-80"
              >
                Começa aqui
              </button>
            ) : (
              <Button className="min-h-14" onClick={toggle}>
                <Play className="size-5" aria-hidden />
                Tocar o áudio para marcar
              </Button>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              {playing.playing && (
                <Button onClick={() => player.stop()}>
                  <SkipBack className="size-4" aria-hidden />
                  Voltar ao início
                </Button>
              )}
              <Button onClick={() => void endTempo(false)}>Cancelar</Button>
              <Button type="submit" variant="primary" disabled={!tempoOk}>
                Salvar
              </Button>
            </div>
          </form>
        </footer>
      ) : sync ? (
        <footer
          data-bottom-bar
          className="shrink-0 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            <p className="text-center text-sm text-muted">
              {!playing.playing
                ? 'Dê o play e toque no botão exatamente no começo de cada compasso (ou use a barra de espaço).'
                : sync.next > bars
                  ? 'Todos os compassos marcados. Salve para terminar.'
                  : 'Marque alguns compassos: quanto mais longe um do outro, melhor. O BPM é arredondado ao salvar.'}
            </p>
            {playing.playing ? (
              <button
                type="button"
                disabled={sync.next > bars}
                onPointerDown={(e) => {
                  // no toque, não ao soltar: a precisão do ponto depende disso
                  e.preventDefault();
                  markBar();
                }}
                className="min-h-20 rounded-2xl bg-accent text-lg font-semibold text-accent-contrast active:opacity-80 disabled:opacity-40"
              >
                {sync.next > bars ? 'Fim da partitura' : `Marcar compasso ${sync.next}`}
              </button>
            ) : (
              <Button variant="primary" className="min-h-20 text-lg" onClick={toggle}>
                <Play className="size-5" aria-hidden />
                Tocar o áudio
              </Button>
            )}
            <label className="flex min-h-11 items-center justify-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={varies}
                onChange={(e) => setVaries(e.target.checked)}
                className="size-5 accent-(--accent)"
              />
              O andamento da gravação varia (seguir cada marca, sem BPM fixo)
            </label>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                disabled={!sync.points.length}
                onClick={() =>
                  setSync({ next: sync.points.at(-1)!.bar, points: sync.points.slice(0, -1) })
                }
              >
                <Undo2 className="size-4" aria-hidden />
                Desfazer
              </Button>
              <Button
                disabled={sync.next >= bars}
                title="Deixa este compasso sem marca e passa para o próximo"
                onClick={() => setSync({ ...sync, next: sync.next + 1 })}
              >
                Pular compasso
              </Button>
              <Button onClick={() => void endSync(false)}>Cancelar</Button>
              <Button
                variant="primary"
                disabled={!sync.points.length}
                onClick={() => void endSync(true)}
              >
                Salvar ({sync.points.length})
              </Button>
            </div>
          </div>
        </footer>
      ) : (
        <footer
          data-bottom-bar
          className="shrink-0 border-t border-border bg-surface px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <IconButton label="Voltar ao começo" onClick={() => player.stop()}>
              <SkipBack className="size-5" />
            </IconButton>
            <button
              type="button"
              aria-label={playing.playing ? 'Pausar' : 'Tocar'}
              onClick={toggle}
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              {playing.playing ? <Pause className="size-6" /> : <Play className="size-6" />}
            </button>
            <span className="w-24 text-center text-sm tabular-nums" aria-live="off">
              {playing.counting ? (
                'Contagem…'
              ) : intro > 0 ? (
                `Entra em ${intro} s`
              ) : (
                <>
                  <span className="text-muted">Comp.</span> {bar + 1}/{bars}
                </>
              )}
            </span>

            {audioBpm ? (
              <span className="min-w-20 text-center text-sm tabular-nums">
                <strong>{Math.round(shownBpm)}</strong> <span className="text-muted">BPM</span>
              </span>
            ) : (
              <BpmControl
                value={shownBpm}
                onChange={changeBpm}
                fives={!!practice}
                suffix={practice ? `de ${targetBpm} BPM` : 'BPM'}
              />
            )}
            {practice && audio && practice.bpm >= targetBpm && (
              <Button
                variant="primary"
                onClick={() => {
                  endPractice();
                  setUsePlaybackAudio(true);
                  setRate(1);
                }}
              >
                <AudioLines className="size-4" aria-hidden />
                Tocar com playback
              </Button>
            )}
            {!practice && bpm !== savedBpm && canEdit && (
              <Button
                onClick={() => {
                  void saveSong(db, { id: song.id, bpm }).then(() => setBpmNow(null));
                }}
              >
                Salvar BPM
              </Button>
            )}
            {!practice && (
              <div className="w-24 shrink-0">
                <Select
                  aria-label="Velocidade"
                  title="Velocidade para estudar (não muda o tom)"
                  value={rate}
                  onChange={(e) => {
                    setRate(Number(e.target.value));
                    if (queue) e.target.blur();
                  }}
                >
                  {[0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2].map((r) => (
                    <option key={r} value={r}>
                      {Math.round(r * 100)}%
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-1">
              <Toggle
                on={guideOn}
                label="Som da partitura"
                onClick={() =>
                  practice
                    ? setPractice({ ...practice, guide: !guideOn })
                    : setPrefs({ guide: !guideOn })
                }
              >
                <Music2 className="size-5" />
              </Toggle>
              {rhythm.active && !practice && !withAudio && (
                <Toggle
                  on={prefs.backing && !rhythm.silent}
                  label="Acompanhamento"
                  onClick={() =>
                    rhythm.silent ? setPanel('ritmo') : setPrefs({ backing: !prefs.backing })
                  }
                >
                  <Drum className="size-5" />
                </Toggle>
              )}
              <Toggle
                on={metronomeOn}
                label="Metrônomo"
                onClick={() =>
                  practice
                    ? setPractice({ ...practice, metronome: !metronomeOn })
                    : setPrefs({ metronome: !metronomeOn })
                }
              >
                <Timer className="size-5" />
              </Toggle>
              <Button
                variant={practice ? 'primary' : undefined}
                aria-pressed={!!practice}
                title="Só partitura e metrônomo, no BPM que você escolher, sem o playback"
                onClick={practice ? endPractice : startPractice}
              >
                <Dumbbell className="size-4" aria-hidden />
                Treino
              </Button>
              {!practice && !queue && (
                <Button
                  title="Treinar afinação e duas vozes com esta partitura"
                  onClick={() => navigate(`/canto/${song.id}`, { state: { semitones } })}
                >
                  <Mic className="size-4" aria-hidden />
                  Cantar
                </Button>
              )}
              {!practice && (
                <Button
                  aria-expanded={panel === 'ritmo'}
                  onClick={() => setPanel(panel === 'ritmo' ? null : 'ritmo')}
                >
                  <Drum className={`size-4 ${rhythm.active ? 'text-accent' : ''}`} aria-hidden />
                  Ritmo
                </Button>
              )}
              {!practice && (
                <Button
                  aria-expanded={panel === 'playback'}
                  onClick={() => setPanel(panel === 'playback' ? null : 'playback')}
                >
                  <AudioLines className={`size-4 ${withAudio ? 'text-accent' : ''}`} aria-hidden />
                  Playback
                </Button>
              )}
              <IconButton
                label="Ajustes"
                aria-expanded={panel === 'mix'}
                onClick={() => setPanel(panel === 'mix' ? null : 'mix')}
              >
                <SlidersHorizontal className="size-5" />
              </IconButton>
            </div>
          </div>
          <span className="sr-only">Tom {soundingKey ? formatKey(soundingKey) : ''}</span>
        </footer>
      )}
    </div>
  );
}
