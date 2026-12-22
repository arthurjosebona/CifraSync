/** Preferências de reprodução da partitura, guardadas só neste aparelho. */
import { useCallback, useState } from 'react';

export interface ScorePrefs {
  zoom: number;
  metronome: boolean;
  countIn: boolean;
  /** Tocar as notas da partitura (guia). */
  guide: boolean;
  guideVolume: number;
  clickVolume: number;
  playbackVolume: number;
}

const DEFAULTS: ScorePrefs = {
  zoom: 1,
  metronome: false,
  countIn: true,
  guide: true,
  guideVolume: 1,
  clickVolume: 0.7,
  playbackVolume: 1,
};
const KEY = 'cifrasync:partitura';

function read(): ScorePrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ScorePrefs>;
    const out: Record<string, unknown> = { ...DEFAULTS };
    for (const [k, v] of Object.entries(DEFAULTS))
      if (typeof saved[k as keyof ScorePrefs] === typeof v) out[k] = saved[k as keyof ScorePrefs];
    return out as unknown as ScorePrefs;
  } catch {
    return DEFAULTS;
  }
}

export function useScorePrefs() {
  const [prefs, setPrefs] = useState(read);
  const update = useCallback((patch: Partial<ScorePrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // sem armazenamento: vale só enquanto a tela estiver aberta
      }
      return next;
    });
  }, []);
  return [prefs, update] as const;
}
