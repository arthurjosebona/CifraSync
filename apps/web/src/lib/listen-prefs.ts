/** Ajustes da escuta do instrumento, guardados só neste aparelho. */
import { useCallback, useState } from 'react';

import type { TuningPoint } from './pitch';

export interface ListenPrefs {
  deviceId: string | null;
  /** Atraso extra a descontar, em ms (fone Bluetooth). */
  delay: number;
  tuning: TuningPoint[];
}

const KEY = 'cifrasync:escuta';

function read(): ListenPrefs {
  const out: ListenPrefs = { deviceId: null, delay: 0, tuning: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ListenPrefs>;
    if (typeof saved.deviceId === 'string') out.deviceId = saved.deviceId;
    if (typeof saved.delay === 'number' && saved.delay >= 0 && saved.delay <= 1000)
      out.delay = saved.delay;
    if (Array.isArray(saved.tuning))
      out.tuning = saved.tuning.filter(
        (p) =>
          Number.isFinite(p?.heard) && Number.isInteger(p?.midi) && Math.abs(p.heard - p.midi) < 3,
      );
  } catch {
    // ajustes ilegíveis: começa do zero
  }
  return out;
}

export function useListenPrefs() {
  const [prefs, setPrefs] = useState(read);
  const update = useCallback((patch: Partial<ListenPrefs>) => {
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
