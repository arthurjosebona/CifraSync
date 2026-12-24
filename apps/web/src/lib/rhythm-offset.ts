/**
 * Ajuste fino do ritmo: quanto ele toca antes (negativo) ou depois (positivo) do tempo da partitura.
 * Fica só neste aparelho, porque o atraso que se percebe depende da saída de som e dos arquivos dele.
 */
import { useState } from 'react';

interface Offsets {
  /** Vale para todo ritmo sem ajuste próprio. */
  standard: number;
  /** Por música e ritmo, em ms. */
  own: Record<string, number>;
}

const KEY = 'cifrasync:ajusteritmo';
export const MAX_OFFSET_MS = 300;

const valid = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= MAX_OFFSET_MS;

function read(): Offsets {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Offsets> | null;
    return {
      standard: valid(saved?.standard) ? saved.standard : 0,
      own: Object.fromEntries(Object.entries(saved?.own ?? {}).filter(([, v]) => valid(v))),
    };
  } catch {
    return { standard: 0, own: {} };
  }
}

export function useRhythmOffset(songId: string | undefined, styleId: string | undefined) {
  const [offsets, setOffsets] = useState(read);
  const key = songId && styleId ? `${songId}|${styleId}` : null;
  const msOf = (id: string) => offsets.own[`${songId}|${id}`] ?? offsets.standard;
  const ms = styleId ? msOf(styleId) : offsets.standard;
  const update = (next: Offsets) => {
    setOffsets(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // sem armazenamento: vale só enquanto a tela estiver aberta
    }
  };
  const set = (value: number, standard = offsets.standard) => {
    if (!key) return;
    const limited = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, value));
    update({ standard, own: { ...offsets.own, [key]: limited } });
  };
  return {
    ms,
    /** Ajuste de outro ritmo da mesma música. */
    msOf,
    standard: offsets.standard,
    nudge: (by: number) => set(ms + by),
    useStandard: () => set(offsets.standard),
    /** Esta música guarda o valor como seu: mudar o padrão depois não mexe nela. */
    saveAsStandard: () => set(ms, ms),
  };
}
