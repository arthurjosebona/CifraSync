/** Ajustes da área de Canto, guardados só neste aparelho. */
import type { VocalLine } from '@cifrasync/sync';
import { useCallback, useState } from 'react';

export interface SingingPrefs {
  /** Notas mais grave e mais aguda confortáveis (MIDI). */
  low: number | null;
  high: number | null;
  /** Cents para cada lado. */
  tolerance: 30 | 50;
  /** Segundos que a nota precisa ficar afinada no modo de acertar a nota. */
  hold: number;
  /** Só mostra o resultado no fim. */
  blind: boolean;
  loop: boolean;
  deviceId: string | null;
  /** Atraso extra do fone, em ms, além do que o aparelho informa. */
  delay: number;
  mineVolume: number;
  otherVolume: number;
  backingVolume: number;
  clickVolume: number;
  guideVolume: number;
  voiceVolume: number;
}

const DEFAULTS: SingingPrefs = {
  low: null,
  high: null,
  tolerance: 50,
  hold: 2,
  blind: false,
  loop: false,
  deviceId: null,
  delay: 0,
  mineVolume: 0.6,
  otherVolume: 0.6,
  backingVolume: 0.8,
  clickVolume: 0.5,
  guideVolume: 1,
  voiceVolume: 1,
};
const KEY = 'cifrasync:canto';

const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && v >= min && v <= max;

export function readSingingPrefs(text: string | null): SingingPrefs {
  const out = { ...DEFAULTS };
  try {
    const s = JSON.parse(text ?? '{}') as Partial<SingingPrefs>;
    if (within(s.low, 24, 96)) out.low = Math.round(s.low);
    if (within(s.high, 24, 96)) out.high = Math.round(s.high);
    if (s.tolerance === 30) out.tolerance = 30;
    if (within(s.hold, 0.5, 10)) out.hold = s.hold;
    if (typeof s.blind === 'boolean') out.blind = s.blind;
    if (typeof s.loop === 'boolean') out.loop = s.loop;
    if (typeof s.deviceId === 'string') out.deviceId = s.deviceId;
    if (within(s.delay, 0, 1000)) out.delay = s.delay;
    for (const k of [
      'mineVolume',
      'otherVolume',
      'backingVolume',
      'clickVolume',
      'guideVolume',
      'voiceVolume',
    ] as const)
      if (within(s[k], 0, 1.5)) out[k] = s[k];
  } catch {
    // ajustes ilegíveis: começa do zero
  }
  return out;
}

const load = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // sem armazenamento: vale só enquanto a tela estiver aberta
  }
};

export type SetSingingPrefs = (patch: Partial<SingingPrefs>) => void;

export function useSingingPrefs(): [SingingPrefs, SetSingingPrefs] {
  const [prefs, setPrefs] = useState(() => readSingingPrefs(load(KEY)));
  const update = useCallback<SetSingingPrefs>((patch) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      store(KEY, next);
      return next;
    });
  }, []);
  return [prefs, update];
}

/** O que foi preparado em cada música. */
export interface SongSetup {
  /** Compassos escritos, a partir de 0. */
  from: number;
  to: number;
  line: VocalLine;
  /** Ausente = a linha que sobra; null = nenhuma. */
  other?: VocalLine | null;
  semitones: number;
  octave: number;
  bpm: number;
  /** Gravação que toca como guia. */
  guideId?: string;
}

const songKey = (songId: string) => `cifrasync:canto:${songId}`;

export function readSongSetup(songId: string): Partial<SongSetup> {
  try {
    const saved: unknown = JSON.parse(load(songKey(songId)) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as Partial<SongSetup>) : {};
  } catch {
    return {};
  }
}

export const saveSongSetup = (songId: string, setup: SongSetup) => store(songKey(songId), setup);
