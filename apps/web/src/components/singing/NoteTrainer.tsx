import type { ScoreInstrument } from '@cifrasync/core';
import {
  ArrowDown,
  ArrowUp,
  Check as CheckIcon,
  ChevronLeft,
  ChevronRight,
  Dices,
  Mic,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { ScorePlayer, SoundSource } from '../../lib/score-player';
import { HoldTracker, type HoldState } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import type { VoicePoint } from '../../lib/voice-meter';
import { Piano } from '../score/Piano';
import { Button, Field, IconButton, Select } from '../ui';
import { centsLabel, HeadphoneNotice, InputFields, noteName, ToleranceField } from './parts';
import { useVoiceInput } from './useVoiceInput';

/** Quanto a nota de exemplo soa. */
const EXAMPLE = 1.2;
const SILENT: HoldState = { hint: null, pitch: null, cents: null, progress: 0 };
const HOLDS = [0.5, 1, 1.5, 2, 3, 4, 5];

/** Modo de acertar a nota: o app toca, a pessoa canta até ficar afinada. */
export function NoteTrainer({
  notes,
  musicKey,
  player,
  instrument,
  sound,
  prefs,
  setPrefs,
}: {
  /** Notas do trecho, uma a uma; null = notas soltas. */
  notes: readonly number[] | null;
  musicKey: string;
  player: ScorePlayer;
  instrument: ScoreInstrument;
  sound?: SoundSource | undefined;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
}) {
  const low = prefs.low ?? 57;
  const high = Math.max(low, prefs.high ?? 69);
  const [index, setIndex] = useState(0);
  const [loose, setLoose] = useState(() => Math.round((low + high) / 2));
  const [running, setRunning] = useState(false);
  const [state, setState] = useState<HoldState>(SILENT);
  const [listening, setListening] = useState(false);
  const [done, setDone] = useState(false);
  const [finished, setFinished] = useState(false);
  const midi = notes ? (notes[index] ?? notes[0]!) : loose;

  const tracker = useRef<HoldTracker | null>(null);
  /** Até quando o microfone é ignorado: a nota de exemplo não pode valer como voz. */
  const deafUntil = useRef(Infinity);
  const shownAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turn = useRef(0);

  const onFrame = (f: VoicePoint) => {
    const t = tracker.current;
    if (!t || f.time < deafUntil.current) return;
    const next = t.push(f.time, f.pitch);
    const complete = next.progress >= 1;
    if (complete) {
      tracker.current = null;
      setDone(true);
      timer.current = setTimeout(() => latest.current.advance(), 900);
    }
    if (complete || Math.abs(f.time - shownAt.current) > 0.08) {
      shownAt.current = f.time;
      setListening(false);
      setState(next);
    }
  };
  const voice = useVoiceInput({
    context: () => player.context(),
    deviceId: prefs.deviceId,
    onFrame,
  });

  const present = async (note: number) => {
    const id = ++turn.current;
    if (timer.current) clearTimeout(timer.current);
    tracker.current = null;
    setDone(false);
    setState(SILENT);
    setListening(true);
    void player.context().resume();
    if (!(await voice.open()) || id !== turn.current) return;
    setRunning(true);
    await player.preview([note], instrument, sound, EXAMPLE / 1.5);
    if (id !== turn.current) return;
    const late = player.getOutputDelay() + voice.latency() + prefs.delay / 1000;
    deafUntil.current = player.context().currentTime + EXAMPLE + 0.25 + late;
    tracker.current = new HoldTracker(note, prefs.tolerance, prefs.hold);
  };
  const goTo = (i: number) => {
    setFinished(false);
    setIndex(i);
    void present(notes![i]!);
  };
  const random = () => {
    const options = Array.from({ length: high - low + 1 }, (_, i) => low + i).filter(
      (m) => m !== loose,
    );
    const next = options[Math.floor(Math.random() * options.length)] ?? loose;
    setLoose(next);
    void present(next);
  };
  const advance = () => {
    if (!notes) return random();
    if (index + 1 < notes.length) return goTo(index + 1);
    turn.current++;
    setRunning(false);
    setFinished(true);
    voice.close();
  };
  const latest = useRef({ advance });
  useEffect(() => {
    latest.current = { advance };
  });
  // mudar a exigência no meio recomeça a contagem da nota
  const { tolerance, hold } = prefs;
  useEffect(() => {
    if (tracker.current) tracker.current = new HoldTracker(midi, tolerance, hold);
  }, [midi, tolerance, hold]);
  useEffect(
    () => () => {
      turn.current++;
      tracker.current = null;
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const failed = !!voice.error;
  const { hint, pitch, cents } = state;
  const octaves = pitch === null ? 0 : Math.round((pitch - midi) / 12);
  const big = done
    ? {
        text: 'Afinado!',
        icon: <CheckIcon className="size-16" aria-hidden />,
        tint: 'var(--sing-ok)',
      }
    : listening && !failed
      ? { text: 'Ouça…', icon: <Volume2 className="size-16" aria-hidden />, tint: 'var(--muted)' }
      : hint === 'ok'
        ? {
            text: 'Afinado, segure',
            icon: <CheckIcon className="size-16" aria-hidden />,
            tint: 'var(--sing-ok)',
          }
        : hint === 'up'
          ? {
              text: 'Suba',
              icon: <ArrowUp className="size-16" aria-hidden />,
              tint: 'var(--sing-near)',
            }
          : hint === 'down'
            ? {
                text: 'Desça',
                icon: <ArrowDown className="size-16" aria-hidden />,
                tint: 'var(--sing-near)',
              }
            : hint === 'octave'
              ? {
                  text: `Nota certa, outra oitava: cante ${octaves < 0 ? 'mais agudo' : 'mais grave'}`,
                  icon: <span className="text-5xl font-bold">8ª</span>,
                  tint: 'var(--sing-other)',
                }
              : {
                  text: 'Cante a nota',
                  icon: <Mic className="size-16" aria-hidden />,
                  tint: 'var(--muted)',
                };

  return (
    <div className="flex flex-col gap-4">
      {!running && !finished && <HeadphoneNotice />}
      {voice.error && (
        <p role="alert" className="text-sm text-danger">
          {voice.error}
        </p>
      )}
      {finished ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-border bg-surface p-6 text-center">
          <CheckIcon className="size-16" style={{ color: 'var(--sing-ok)' }} aria-hidden />
          <p className="text-lg font-semibold">
            Você acertou {notes!.length === 1 ? 'a nota' : `as ${notes!.length} notas`} do trecho.
          </p>
          <Button variant="primary" onClick={() => goTo(0)}>
            Recomeçar
          </Button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-border bg-surface p-4">
          <div className="flex w-full items-center justify-between gap-2">
            {notes ? (
              <IconButton
                label="Nota anterior"
                disabled={index === 0}
                onClick={() => goTo(index - 1)}
              >
                <ChevronLeft className="size-6" />
              </IconButton>
            ) : (
              <span className="size-11" />
            )}
            <div className="text-center">
              <div className="text-sm text-muted">
                {notes ? `Nota ${index + 1} de ${notes.length}` : 'Nota pedida'}
              </div>
              <strong className="text-5xl tabular-nums">{noteName(midi, musicKey)}</strong>
            </div>
            {notes ? (
              <IconButton
                label="Próxima nota"
                disabled={index === notes.length - 1}
                onClick={() => goTo(index + 1)}
              >
                <ChevronRight className="size-6" />
              </IconButton>
            ) : (
              <IconButton label="Sortear outra nota" onClick={random}>
                <Dices className="size-6" />
              </IconButton>
            )}
          </div>

          {running ? (
            <>
              <div
                role="status"
                className="flex min-h-36 flex-col items-center justify-center gap-2 text-center text-2xl font-bold"
                style={{ color: big.tint }}
              >
                {big.icon}
                {big.text}
              </div>
              <p className="min-h-6 text-center tabular-nums" aria-live="off">
                {pitch !== null && cents !== null && (
                  <>
                    Você canta <strong>{noteName(Math.round(pitch), musicKey)}</strong>
                    {' · '}
                    {centsLabel(cents)}
                  </>
                )}
              </p>
              <div
                role="progressbar"
                aria-label="Tempo afinado"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(state.progress * 100)}
                className="h-3 w-full max-w-md overflow-hidden rounded-full bg-surface-2"
              >
                <div
                  className="h-full"
                  style={{ width: `${state.progress * 100}%`, background: 'var(--sing-ok)' }}
                />
              </div>
              <Button onClick={() => void present(midi)}>
                <Volume2 className="size-4" aria-hidden />
                Ouvir de novo
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              className="min-h-14 px-6 text-base"
              onClick={() => void present(midi)}
            >
              <Mic className="size-5" aria-hidden />
              Começar
            </Button>
          )}
        </div>
      )}

      {!notes && (
        <div>
          <p className="mb-2 text-sm text-muted">
            Toque numa tecla para escolher a nota. As próximas são sorteadas entre {noteName(low)} e{' '}
            {noteName(high)}.
          </p>
          <Piano
            center={Math.round((low + high) / 2)}
            held={new Set([midi])}
            onPress={(m) => {
              setLoose(m);
              void present(m);
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label="Segurar afinado por">
          <Select
            className="w-auto"
            value={prefs.hold}
            onChange={(e) => setPrefs({ hold: Number(e.target.value) })}
          >
            {[...new Set([...HOLDS, prefs.hold])]
              .sort((a, b) => a - b)
              .map((s) => (
                <option key={s} value={s}>
                  {s.toLocaleString('pt-BR')} s
                </option>
              ))}
          </Select>
        </Field>
        <ToleranceField prefs={prefs} setPrefs={setPrefs} />
        <InputFields prefs={prefs} setPrefs={setPrefs} inputs={voice.inputs} />
      </div>
    </div>
  );
}
