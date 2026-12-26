import { Mic } from 'lucide-react';
import { useRef, useState } from 'react';

import { median } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { Button, Field, Select } from '../ui';
import { noteName } from './parts';
import { useVoiceInput } from './useVoiceInput';

const NOTES = Array.from({ length: 61 }, (_, i) => 36 + i);

/** Notas mais grave e mais aguda confortáveis: escolhidas na lista ou cantando. */
export function RangeEditor({
  context,
  prefs,
  setPrefs,
}: {
  context: () => AudioContext;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
}) {
  const [heard, setHeard] = useState<number | null>(null);
  const recent = useRef<{ time: number; pitch: number }[]>([]);
  const shownAt = useRef(0);
  const voice = useVoiceInput({
    context,
    deviceId: prefs.deviceId,
    onFrame: (f) => {
      if (f.pitch !== null) recent.current.push({ time: f.time, pitch: f.pitch });
      recent.current = recent.current.filter((r) => f.time - r.time < 0.4);
      // sem voz, a última nota continua na tela para poder ser escolhida
      if (recent.current.length < 20 || Math.abs(f.time - shownAt.current) < 0.1) return;
      shownAt.current = f.time;
      setHeard(Math.round(median(recent.current.map((r) => r.pitch))));
    },
  });
  const set = (side: 'low' | 'high', midi: number | null) => {
    const other = side === 'low' ? prefs.high : prefs.low;
    const crossed =
      midi !== null && other !== null && (side === 'low' ? midi > other : midi < other);
    // passou da outra ponta: as duas ficam na mesma nota
    setPrefs({ [side]: midi, ...(crossed ? { [side === 'low' ? 'high' : 'low']: midi } : {}) });
  };
  const select = (side: 'low' | 'high', label: string) => (
    <Field label={label}>
      <Select
        className="w-auto"
        value={prefs[side] ?? ''}
        onChange={(e) => set(side, e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">Não sei</option>
        {NOTES.map((m) => (
          <option key={m} value={m}>
            {noteName(m)}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        {select('low', 'Nota mais grave confortável')}
        {select('high', 'Nota mais aguda confortável')}
        <Button
          aria-pressed={voice.active}
          onClick={() => {
            setHeard(null);
            recent.current = [];
            if (voice.active) voice.close();
            else {
              void context().resume();
              void voice.open();
            }
          }}
        >
          <Mic className="size-4" aria-hidden />
          {voice.active ? 'Concluir' : 'Medir cantando'}
        </Button>
      </div>
      {voice.error && (
        <p role="alert" className="text-danger">
          {voice.error}
        </p>
      )}
      {voice.active && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
          <span className="min-w-40">
            {heard === null ? (
              <span className="text-muted">Cante e segure uma nota…</span>
            ) : (
              <>
                Você cantou <strong className="text-lg">{noteName(heard)}</strong>
              </>
            )}
          </span>
          <Button disabled={heard === null} onClick={() => set('low', heard)}>
            É a mais grave
          </Button>
          <Button disabled={heard === null} onClick={() => set('high', heard)}>
            É a mais aguda
          </Button>
        </div>
      )}
    </div>
  );
}
