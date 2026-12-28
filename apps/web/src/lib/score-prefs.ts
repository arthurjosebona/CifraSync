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
  /** Tocar o acompanhamento, nas músicas que têm um ritmo. */
  backing: boolean;
  backingVolume: number;
  /** Arquivo de sons dos ritmos; vazio = o mais completo. */
  backingFont: string;
  /** Instrumento para quem a partitura aparece escrita; vazio = como foi escrita. */
  reading: string;
}

const DEFAULTS: ScorePrefs = {
  zoom: 1,
  metronome: false,
  countIn: true,
  guide: true,
  guideVolume: 1,
  clickVolume: 0.7,
  playbackVolume: 1,
  backing: true,
  backingVolume: 1,
  backingFont: '',
  reading: '',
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

const NO_AUDIO_KEY = 'cifrasync:semaudio';

function readNoAudio(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(NO_AUDIO_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
}

/** A pessoa escolheu tocar esta música sem o áudio (com o ritmo no lugar, por exemplo)? */
export const audioIsOff = (songId: string | undefined) =>
  !!songId && readNoAudio().includes(songId);

export function setAudioOff(songId: string, off: boolean) {
  try {
    const rest = readNoAudio().filter((id) => id !== songId);
    localStorage.setItem(NO_AUDIO_KEY, JSON.stringify(off ? [...rest, songId] : rest));
  } catch {
    // sem armazenamento: vale só enquanto a tela estiver aberta
  }
}

const PRACTICE_KEY = 'cifrasync:treino';
export const MIN_BPM = 20;
export const MAX_BPM = 400;

function readPractice(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** BPM em que o treino desta música parou; na primeira vez, 70% do BPM dela. */
export function practiceBpm(songId: string, target: number): number {
  const saved = readPractice()[songId];
  if (typeof saved === 'number' && saved >= MIN_BPM && saved <= MAX_BPM) return saved;
  return Math.max(MIN_BPM, Math.round((target * 0.7) / 5) * 5);
}

export function savePracticeBpm(songId: string, bpm: number) {
  try {
    localStorage.setItem(PRACTICE_KEY, JSON.stringify({ ...readPractice(), [songId]: bpm }));
  } catch {
    // sem armazenamento: vale só enquanto a tela estiver aberta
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
