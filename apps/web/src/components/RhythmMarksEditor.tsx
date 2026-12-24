import {
  formatRhythmMarks,
  parseRhythmMarks,
  RHYTHM_PARTS,
  rhythmMarksLabel,
  rhythmPartLabel,
  type RhythmAction,
  type RhythmPart,
  type Style,
  type TimeSig,
} from '@cifrasync/core';
import { useState } from 'react';

import { Button, Select } from './ui';

const ACTIONS: { label: string; title: string; action: RhythmAction; crash?: boolean }[] = [
  { label: 'Pausa', title: 'Silêncio a partir deste tempo', action: 'stop' },
  { label: 'Ataque', title: 'Um toque curto de todos e silêncio', action: 'hit' },
  {
    label: 'Ataque com prato',
    title: 'Um toque curto com prato e silêncio',
    action: 'hit',
    crash: true,
  },
  { label: 'Manter', title: 'O acorde fica soando, sem ritmo', action: 'hold' },
  {
    label: 'Manter com prato',
    title: 'Prato e o acorde fica soando, sem ritmo',
    action: 'hold',
    crash: true,
  },
  {
    label: 'Só prato',
    title: 'Um prato por cima, e o ritmo continua',
    action: 'crash',
    crash: true,
  },
  { label: 'Volta o ritmo', title: 'O ritmo volta neste tempo', action: 'go' },
];

/** O ritmo tem este trecho? Sem ritmo escolhido, oferece todos. */
function available(p: RhythmPart, style: Style | null): boolean {
  if (!style) return true;
  const letter = p.length === 1 ? p : ['A', 'B', 'C'][Number(/\d/.exec(p)?.[0] ?? 1) - 1]!;
  const kind = p.length === 1 ? 'Main' : p.startsWith('intro') ? 'Intro' : 'Ending';
  return !!style.sections[`${kind} ${letter}`];
}

function Chip({
  on,
  title,
  onClick,
  children,
}: {
  on: boolean;
  title: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={`min-h-11 rounded-lg border px-3 text-sm ${on ? 'border-accent bg-accent text-accent-contrast' : 'border-border hover:bg-surface-2'}`}
    >
      {children}
    </button>
  );
}

/** Marcações de acompanhamento de um compasso: trecho, virada, pausa, ataque, manter, final. */
export function RhythmMarksEditor({
  value,
  time,
  style,
  onChange,
}: {
  value: string | undefined;
  time: TimeSig;
  style: Style | null;
  onChange: (rhythm: string | undefined) => void;
}) {
  const [chosenBeat, setBeat] = useState(1);
  const beat = Math.min(chosenBeat, time.num);
  const marks = parseRhythmMarks(value);
  const emit = (m: Partial<typeof marks>) => {
    const next = { ...marks, ...m };
    onChange(formatRhythmMarks(next) || undefined);
  };
  const setPart = (p: RhythmPart | '') => {
    const { part: _old, ...rest } = marks;
    onChange(formatRhythmMarks(p ? { ...rest, part: p } : rest) || undefined);
  };
  const toggleFill = (f: 'fill' | 'break') => {
    const { fill, ...rest } = marks;
    onChange(formatRhythmMarks(fill === f ? rest : { ...rest, fill: f }) || undefined);
  };
  const isOn = (a: (typeof ACTIONS)[number]) =>
    marks.events.some((e) => e.beat === beat && e.action === a.action && e.crash === !!a.crash);
  const toggle = (a: (typeof ACTIONS)[number]) => {
    const others = marks.events.filter((e) => e.beat !== beat);
    emit({
      events: isOn(a) ? others : [...others, { action: a.action, beat, crash: !!a.crash }],
    });
  };
  const parts = RHYTHM_PARTS.filter((p) => available(p, style) || p === marks.part);

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-52"
          aria-label="Trecho do ritmo a partir deste compasso"
          value={marks.part ?? ''}
          onChange={(e) => setPart(e.target.value as RhythmPart | '')}
        >
          <option value="">Segue como está</option>
          {parts.map((p) => (
            <option key={p} value={p}>
              {p.length === 1 ? `Ritmo ${p}` : rhythmPartLabel(p)}
            </option>
          ))}
        </Select>
        <Chip
          on={marks.fill === 'fill'}
          title="Virada de bateria neste compasso"
          onClick={() => toggleFill('fill')}
        >
          Virada
        </Chip>
        <Chip
          on={marks.fill === 'break'}
          title="O ritmo dá uma parada neste compasso"
          onClick={() => toggleFill('break')}
        >
          Breque
        </Chip>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Tempo">
        <span className="text-muted">No tempo</span>
        {Array.from({ length: time.num }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={beat === n}
            aria-label={`Tempo ${n}`}
            onClick={() => setBeat(n)}
            className={`relative size-11 rounded-full border ${beat === n ? 'border-accent font-semibold text-accent' : 'border-border text-muted'}`}
          >
            {n}
            {marks.events.some((e) => e.beat === n) && (
              <span className="absolute top-0 right-0 size-2.5 rounded-full bg-accent" />
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <Chip key={a.label} on={isOn(a)} title={a.title} onClick={() => toggle(a)}>
            {a.label}
          </Chip>
        ))}
      </div>
      <div className="flex min-h-11 items-center gap-3">
        <span className="min-w-0 flex-1 text-muted" role="status">
          {rhythmMarksLabel(value) || 'Nenhuma marcação neste compasso.'}
        </span>
        {value && <Button onClick={() => onChange(undefined)}>Limpar</Button>}
      </div>
    </div>
  );
}
