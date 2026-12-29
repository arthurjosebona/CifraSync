import { listListeningDays } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState } from 'react';

import { db } from '../../lib/data';
import { earStateOf, readEarPrefs, type EarPrefs } from '../../lib/training/ear-progress';

const KEY = 'cifrasync:escuta';

/** Histórico da escuta e o estado que sai dele; `undefined` enquanto carrega. */
export function useListening() {
  const days = useLiveQuery(() => listListeningDays(db), []);
  return useMemo(() => days && { days, state: earStateOf(days) }, [days]);
}

function load(): EarPrefs {
  try {
    return readEarPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return readEarPrefs(null);
  }
}

/** Som da escuta, guardado só neste aparelho. */
export function useEarPrefs(): [EarPrefs, (patch: Partial<EarPrefs>) => void] {
  const [prefs, setPrefs] = useState(load);
  const update = useCallback((patch: Partial<EarPrefs>) => {
    const next = { ...load(), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // sem armazenamento: vale só enquanto a tela estiver aberta
    }
    setPrefs(next);
  }, []);
  return [prefs, update];
}
