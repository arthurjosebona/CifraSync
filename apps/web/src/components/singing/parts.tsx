/* eslint-disable react-refresh/only-export-components */
import { formatPitch } from '@cifrasync/core';
import type { VocalNoteResult, VocalTake, VocalVerdict } from '@cifrasync/sync';
import { Headphones } from 'lucide-react';

import { pitchFromMidi } from '../../lib/score-edit';
import { summarize, trendLabel, VERDICTS } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { Field, Select } from '../ui';

export const noteName = (midi: number, key = 'C') => formatPitch(pitchFromMidi(midi, key));

export const centsLabel = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)} cents`;

export const megabytes = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;

export const takeDate = (t: VocalTake) =>
  new Date(t.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function Volume({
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
      <span className="w-32 shrink-0 text-muted">{label}</span>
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

export function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.checked);
          // devolve a barra de espaço para começar e parar
          e.target.blur();
        }}
        className="size-5 shrink-0 accent-(--accent)"
      />
      {label}
    </label>
  );
}

export function HeadphoneNotice() {
  return (
    <p className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 text-sm">
      <Headphones className="size-5 shrink-0 text-accent" aria-hidden />
      <span>
        <strong>Use fone de ouvido.</strong> Sem ele, o som do app entra no microfone, é avaliado
        como se fosse a sua voz e sai na gravação.
      </span>
    </p>
  );
}

export function ToleranceField({
  prefs,
  setPrefs,
}: {
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
}) {
  return (
    <Field label="Tolerância">
      <Select
        className="w-auto"
        value={prefs.tolerance}
        onChange={(e) => {
          setPrefs({ tolerance: e.target.value === '30' ? 30 : 50 });
          e.target.blur();
        }}
      >
        <option value={50}>±50 cents (padrão)</option>
        <option value={30}>±30 cents (exigente)</option>
      </Select>
    </Field>
  );
}

const DELAYS = [0, 25, 50, 75, 100, 150, 200, 250, 300, 400];

export function InputFields({
  prefs,
  setPrefs,
  inputs,
}: {
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  inputs: { id: string; label: string }[];
}) {
  return (
    <>
      {inputs.length > 1 && (
        <Field label="Microfone">
          <Select
            className="w-auto max-w-64"
            value={prefs.deviceId ?? inputs[0]!.id}
            onChange={(e) => {
              setPrefs({ deviceId: e.target.value });
              e.target.blur();
            }}
          >
            {inputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Atraso extra do fone">
        <Select
          className="w-auto"
          value={prefs.delay}
          onChange={(e) => {
            setPrefs({ delay: Number(e.target.value) });
            e.target.blur();
          }}
        >
          {DELAYS.map((d) => (
            <option key={d} value={d}>
              {d ? `${d} ms (Bluetooth)` : 'Nenhum (fone com fio)'}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

const COLOR: Record<VocalVerdict, string> = {
  afinada: 'var(--sing-ok)',
  baixa: 'var(--sing-near)',
  alta: 'var(--sing-near)',
  'outra-nota': 'var(--sing-off)',
  'outra-oitava': 'var(--sing-other)',
  'outra-voz': 'var(--sing-other)',
  'nao-cantada': 'var(--muted)',
};

/** Porcentagem, tendência e cada nota, por compasso. */
export function ResultView({
  result,
  musicKey,
}: {
  result: readonly VocalNoteResult[];
  musicKey: string;
}) {
  const { percent, inTune, total, trend } = summarize(result);
  const counts = (Object.keys(VERDICTS) as VocalVerdict[])
    .map((v) => ({ v, n: result.filter((r) => r.verdict === v).length }))
    .filter((c) => c.n);
  const measures = [...new Set(result.map((r) => r.measure))];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <strong className="text-4xl tabular-nums">{percent}%</strong>
        <span>
          {inTune} de {total} {total === 1 ? 'nota afinada' : 'notas afinadas'}
        </span>
        <span className="text-sm text-muted">{trendLabel(trend)}</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Resumo das notas">
        {counts.map(({ v, n }) => (
          <li key={v} className="flex items-center gap-1.5">
            <span className="font-bold" style={{ color: COLOR[v] }} aria-hidden>
              {VERDICTS[v].mark}
            </span>
            {VERDICTS[v].label}: {n}
          </li>
        ))}
      </ul>
      <details className="rounded-lg border border-border text-sm">
        <summary className="min-h-11 cursor-pointer px-3 py-2.5">Nota por nota</summary>
        <ul className="divide-y divide-border border-t border-border">
          {measures.map((m) => (
            <li key={m} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
              <span className="w-16 shrink-0 text-muted">Comp. {m + 1}</span>
              {result
                .filter((r) => r.measure === m)
                .map((r) => (
                  <span key={r.start} className="tabular-nums">
                    <strong>{noteName(r.midi, musicKey)}</strong>{' '}
                    <span style={{ color: COLOR[r.verdict] }}>
                      {VERDICTS[r.verdict].label.toLowerCase()}
                    </span>
                    {r.cents !== null && <span className="text-muted"> {centsLabel(r.cents)}</span>}
                  </span>
                ))}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
