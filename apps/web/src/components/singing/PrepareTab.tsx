import { parseKey, transposeScore, type Score } from '@cifrasync/core';
import { useMemo } from 'react';

import { keyLabel } from '../../lib/music';
import type { ScorePlayer } from '../../lib/score-player';
import { MAX_BPM, MIN_BPM } from '../../lib/score-prefs';
import {
  lineKey,
  otherLine,
  suggestTone,
  type LineChoice,
  type SingingPlan,
} from '../../lib/singing';
import type { SetSingingPrefs, SingingPrefs, SongSetup } from '../../lib/singing-prefs';
import { Button, Field, IconButton, Select } from '../ui';
import { Check, HeadphoneNotice, noteName } from './parts';
import { RangeEditor } from './RangeEditor';

const OCTAVES = [
  { value: 2, label: '2 oitavas acima' },
  { value: 1, label: '1 oitava acima' },
  { value: 0, label: 'Como está escrito' },
  { value: -1, label: '1 oitava abaixo' },
  { value: -2, label: '2 oitavas abaixo' },
];
const box = 'rounded-xl border border-border bg-surface p-4';

/** Trecho, linha, tom, andamento e voz de quem canta. */
export function PrepareTab({
  written,
  lines,
  setup,
  change,
  plan,
  baseTone,
  songBpm,
  player,
  prefs,
  setPrefs,
  guide,
  onNext,
}: {
  written: Score;
  lines: LineChoice[];
  setup: SongSetup;
  change: (patch: Partial<SongSetup>) => void;
  plan: SingingPlan | null;
  /** Tom em que a música é usada. */
  baseTone: number;
  songBpm: number;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  guide: { name: string; restore: () => void; drop: () => void } | null;
  onNext: (tab: 'nota' | 'cantar') => void;
}) {
  const keyAt = (n: number) =>
    keyLabel(parseKey(transposeScore({ ...written, measures: [] }, n).key));
  const { semitones, octave } = setup;
  const suggestion = useMemo(() => {
    if (!plan || prefs.low === null || prefs.high === null) return null;
    const shift = semitones + 12 * octave;
    return suggestTone(
      plan.mine.map((n) => n.midi - shift),
      { low: prefs.low, high: prefs.high },
      baseTone,
    );
  }, [plan, prefs.low, prefs.high, semitones, octave, baseTone]);
  const applied = suggestion && suggestion.semitones === semitones && suggestion.octave === octave;
  const midis = plan?.mine.map((n) => n.midi) ?? [];
  const low = Math.min(...midis);
  const high = Math.max(...midis);
  const fits = prefs.low !== null && prefs.high !== null && low >= prefs.low && high <= prefs.high;
  const other = setup.other === undefined ? otherLine(lines, setup.line) : setup.other;
  const changeBpm = (d: number) =>
    change({ bpm: Math.max(MIN_BPM, Math.min(MAX_BPM, setup.bpm + d)) });
  const measures = written.measures.map((m, i) => (
    <option key={i} value={i}>
      {i + 1}
      {m.section ? ` · ${m.section}` : ''}
    </option>
  ));

  return (
    <div className="flex flex-col gap-4">
      <HeadphoneNotice />
      <section className={box}>
        <h2 className="mb-3 font-semibold">Trecho</h2>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Do compasso">
            <Select
              className="w-auto max-w-48"
              value={setup.from}
              onChange={(e) => {
                const from = Number(e.target.value);
                change({ from, to: Math.max(from, setup.to) });
              }}
            >
              {measures}
            </Select>
          </Field>
          <Field label="Ao compasso">
            <Select
              className="w-auto max-w-48"
              value={setup.to}
              onChange={(e) => {
                const to = Number(e.target.value);
                change({ to, from: Math.min(to, setup.from) });
              }}
            >
              {measures}
            </Select>
          </Field>
          <Check
            label="Repetir em laço"
            checked={prefs.loop}
            onChange={(loop) => setPrefs({ loop })}
          />
        </div>
        <p className="mt-2 text-xs text-muted">
          O trecho toca direto, sem as repetições escritas na partitura.
        </p>
      </section>

      <section className={box}>
        <h2 className="mb-3 font-semibold">Quem canta o quê</h2>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Linha que vou cantar">
            <Select
              className="w-auto max-w-72"
              value={lineKey(setup.line)}
              onChange={(e) =>
                change({
                  line: lines.find((l) => lineKey(l.line) === e.target.value)!.line,
                  other: undefined,
                })
              }
            >
              {lines.map((l) => (
                <option key={lineKey(l.line)} value={lineKey(l.line)}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Outra voz">
            <Select
              className="w-auto max-w-72"
              value={other ? lineKey(other) : ''}
              onChange={(e) =>
                change({
                  other: lines.find((l) => lineKey(l.line) === e.target.value)?.line ?? null,
                })
              }
            >
              <option value="">Nenhuma</option>
              {lines
                .filter((l) => lineKey(l.line) !== lineKey(setup.line))
                .map((l) => (
                  <option key={lineKey(l.line)} value={lineKey(l.line)}>
                    {l.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        {!plan && (
          <p role="alert" className="mt-3 text-sm text-danger">
            Esta linha não tem notas neste trecho. Escolha outra linha ou outros compassos.
          </p>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-3 font-semibold">Minha voz e o tom</h2>
        <RangeEditor context={() => player.context()} prefs={prefs} setPrefs={setPrefs} />
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Field label="Tom">
            <Select
              className="w-auto"
              value={semitones}
              onChange={(e) => change({ semitones: Number(e.target.value) })}
            >
              {Array.from({ length: 23 }, (_, i) => i - 11).map((n) => (
                <option key={n} value={n}>
                  {keyAt(n)} {n ? `(${n > 0 ? '+' : ''}${n})` : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Oitava das vozes">
            <Select
              className="w-auto"
              value={octave}
              onChange={(e) => change({ octave: Number(e.target.value) })}
            >
              {OCTAVES.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {plan && (
          <p className="mt-3 text-sm" role="status">
            O trecho vai de <strong>{noteName(low, plan.key)}</strong> a{' '}
            <strong>{noteName(high, plan.key)}</strong>.{' '}
            {!suggestion ? (
              <span className="text-muted">
                Diga a sua nota mais grave e a mais aguda para receber uma sugestão de tom.
              </span>
            ) : fits ? (
              'Cabe na sua voz.'
            ) : applied ? (
              `É o tom que mais se aproxima da sua voz; ainda ${suggestion.outside === 1 ? 'sobra 1 semitom' : `sobram ${suggestion.outside} semitons`} fora dela.`
            ) : (
              'Não cabe na sua voz.'
            )}
          </p>
        )}
        {suggestion && !fits && !applied && (
          <Button
            variant="primary"
            className="mt-2"
            onClick={() => change({ semitones: suggestion.semitones, octave: suggestion.octave })}
          >
            Usar {keyAt(suggestion.semitones)}
            {suggestion.octave !== 0 &&
              `, ${OCTAVES.find((o) => o.value === suggestion.octave)!.label}`}
            {suggestion.outside > 0 && ' (o mais próximo)'}
          </Button>
        )}
      </section>

      <section className={box}>
        <h2 className="mb-3 font-semibold">Andamento</h2>
        <div className="flex flex-wrap items-center">
          <IconButton label="Diminuir 5 BPM" onClick={() => changeBpm(-5)}>
            −5
          </IconButton>
          <IconButton label="Diminuir BPM" onClick={() => changeBpm(-1)}>
            −
          </IconButton>
          <span className="min-w-28 text-center text-sm tabular-nums">
            <strong>{setup.bpm}</strong> <span className="text-muted">de {songBpm} BPM</span>
          </span>
          <IconButton label="Aumentar BPM" onClick={() => changeBpm(1)}>
            +
          </IconButton>
          <IconButton label="Aumentar 5 BPM" onClick={() => changeBpm(5)}>
            +5
          </IconButton>
        </div>
      </section>

      {guide && (
        <section className={box}>
          <h2 className="mb-2 font-semibold">Voz guia</h2>
          <p className="mb-3 text-sm text-muted">{guide.name}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={guide.restore}>Usar o trecho, o tom e o BPM dela</Button>
            <Button onClick={guide.drop}>Cantar sem guia</Button>
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={!plan} onClick={() => onNext('cantar')}>
          Cantar o trecho
        </Button>
        <Button disabled={!plan} onClick={() => onNext('nota')}>
          Treinar nota por nota
        </Button>
      </div>
    </div>
  );
}
