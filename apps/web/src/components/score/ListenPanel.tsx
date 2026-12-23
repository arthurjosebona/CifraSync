import { formatPitch } from '@cifrasync/core';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useListenPrefs } from '../../lib/listen-prefs';
import {
  listInputs,
  microphoneError,
  openMicrophone,
  type HeardFrame,
  type Microphone,
} from '../../lib/microphone';
import { addPoint, NoteTracker, tune, type NoteEvent } from '../../lib/pitch';
import { pitchFromMidi } from '../../lib/score-edit';
import { Button, Field, IconButton, Select } from '../ui';

/** Pedaços de som (~11 ms cada) de nota firme para valer como referência de afinação. */
const STEADY = 45;
const DELAYS = [0, 50, 100, 150, 200, 250, 300, 400];

const cents = (x: number) => {
  const n = Math.round(x * 100);
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} cents`;
};

/** Abre o microfone, mostra o que está ouvindo e guarda a afinação do instrumento. */
export function ListenPanel({
  context,
  musicKey,
  recording,
  onNote,
}: {
  context: () => AudioContext;
  musicKey: string;
  recording: boolean;
  /** Começo e fim das notas, com o atraso da entrada já descontado. */
  onNote: (e: NoteEvent) => void;
}) {
  const [prefs, setPrefs] = useListenPrefs();
  const [inputs, setInputs] = useState<{ id: string; label: string }[]>([]);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tuningMode, setTuningMode] = useState(false);
  const [now, setNow] = useState<{ level: number; heard: number | null }>({
    level: 0,
    heard: null,
  });
  const [opened, setOpened] = useState<string | undefined>();
  const mic = useRef<Microphone | null>(null);
  const tracker = useRef(new NoteTracker());
  const steady = useRef<number[]>([]);
  const shownAt = useRef(0);
  const name = (midi: number) => formatPitch(pitchFromMidi(midi, musicKey));

  const learn = (heard: number | null) => {
    const list = steady.current;
    if (heard === null || (list.length && Math.abs(heard - list[0]!) > 0.6)) list.length = 0;
    if (heard === null) return;
    list.push(heard);
    // uma vez por nota segurada
    if (list.length !== STEADY) return;
    const median = [...list].sort((a, b) => a - b)[STEADY >> 1]!;
    const midi = Math.round(tune(median, prefs.tuning));
    setPrefs({ tuning: addPoint(prefs.tuning, { heard: median, midi }) });
  };
  const onFrame = (f: HeardFrame) => {
    const pitch = f.heard === null ? null : tune(f.heard, prefs.tuning);
    const late = (mic.current?.latency ?? 0) + prefs.delay / 1000;
    for (const e of tracker.current.push({ time: f.time, level: f.level, pitch }))
      onNote({ ...e, time: e.time - late });
    if (tuningMode && !recording) learn(f.heard);
    if (f.time - shownAt.current > 0.1 || f.time < shownAt.current) {
      shownAt.current = f.time;
      setNow({ level: f.level, heard: f.heard });
    }
  };

  // o microfone fica aberto e chama sempre a versão mais recente das funções
  const latest = useRef({ onFrame, context });
  useEffect(() => {
    latest.current = { onFrame, context };
  });
  const { deviceId } = prefs;
  useEffect(() => {
    let alive = true;
    openMicrophone(
      latest.current.context(),
      deviceId,
      (f) => latest.current.onFrame(f),
      () => {
        setActive(false);
        setError('A entrada de som foi desconectada.');
      },
    ).then(
      async (m) => {
        if (!alive) return m.close();
        mic.current = m;
        setOpened(m.deviceId);
        tracker.current.reset();
        setActive(true);
        setError(null);
        const list = await listInputs();
        if (alive) setInputs(list);
      },
      (e: unknown) => {
        if (!alive) return;
        setActive(false);
        setError(microphoneError(e));
      },
    );
    return () => {
      alive = false;
      mic.current?.close();
      mic.current = null;
    };
  }, [deviceId, attempt]);

  if (error)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
        {error}
        <Button onClick={() => setAttempt(attempt + 1)}>Tentar de novo</Button>
      </div>
    );
  if (!active) return <p className="text-sm text-muted">Abrindo a entrada de som…</p>;

  const heard = now.heard === null ? null : tune(now.heard, prefs.tuning);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-11 flex-wrap items-center gap-3 text-sm">
        <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div
            className="h-full bg-accent"
            style={{ width: `${Math.min(100, Math.sqrt(now.level) * 160)}%` }}
          />
        </div>
        <span className="min-w-44 tabular-nums">
          {heard === null ? (
            <span className="text-muted">Toque uma nota…</span>
          ) : (
            <>
              Ouvindo <strong>{name(Math.round(heard))}</strong>{' '}
              <span className="text-muted">{cents(heard - Math.round(heard))}</span>
            </>
          )}
        </span>
        {!recording && (
          <>
            <Button aria-pressed={tuningMode} onClick={() => setTuningMode(!tuningMode)}>
              {tuningMode ? 'Concluir afinação' : 'Afinar com o instrumento'}
            </Button>
            {prefs.tuning.length > 0 && !tuningMode && (
              <span className="text-muted">
                {prefs.tuning.length}{' '}
                {prefs.tuning.length === 1 ? 'nota de referência' : 'notas de referência'}
              </span>
            )}
          </>
        )}
      </div>
      {!recording && tuningMode && (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
          <p className="text-muted">
            Toque e segure algumas notas, uma de cada vez, por um segundo. O app guarda o quanto
            cada uma está fora e desconta na gravação. Se o nome sair errado, corrija na lista.
          </p>
          <ul className="flex flex-wrap gap-2">
            {prefs.tuning.map((p) => {
              const near = Math.round(p.heard);
              const options = [...new Set([near - 1, near, near + 1, p.midi])].sort(
                (a, b) => a - b,
              );
              return (
                <li
                  key={p.midi}
                  className="flex items-center gap-2 rounded-lg border border-border pl-2"
                >
                  <Select
                    aria-label={`Nota ouvida como ${name(p.midi)}`}
                    value={p.midi}
                    onChange={(e) => {
                      const midi = Number(e.target.value);
                      const others = prefs.tuning.filter((x) => x !== p);
                      setPrefs({ tuning: addPoint(others, { ...p, midi }) });
                      e.target.blur();
                    }}
                    className="w-auto"
                  >
                    {options.map((m) => (
                      <option key={m} value={m}>
                        {name(m)}
                      </option>
                    ))}
                  </Select>
                  <span className="tabular-nums">{cents(p.heard - p.midi)}</span>
                  <IconButton
                    label={`Esquecer ${name(p.midi)}`}
                    onClick={() => setPrefs({ tuning: prefs.tuning.filter((x) => x !== p) })}
                  >
                    <X className="size-4" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
          {prefs.tuning.length > 0 && (
            <div>
              <Button onClick={() => setPrefs({ tuning: [] })}>
                Trocar de instrumento (zerar)
              </Button>
            </div>
          )}
        </div>
      )}
      {!recording && (
        <div className="flex flex-wrap items-end gap-2">
          {inputs.length > 1 && (
            <Field label="Entrada de som">
              <Select
                value={opened ?? deviceId ?? ''}
                onChange={(e) => {
                  setPrefs({ deviceId: e.target.value });
                  e.target.blur();
                }}
                className="w-auto max-w-64"
              >
                {inputs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Atraso do fone">
            <Select
              value={prefs.delay}
              onChange={(e) => {
                setPrefs({ delay: Number(e.target.value) });
                e.target.blur();
              }}
              className="w-auto"
            >
              {DELAYS.map((d) => (
                <option key={d} value={d}>
                  {d ? `${d} ms` : 'Sem atraso (fio)'}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
    </div>
  );
}
