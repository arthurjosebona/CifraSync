/** Lembrete do treino: ajuste deste aparelho e os próximos horários. */
import { useSyncExternalStore } from 'react';

export interface ReminderPrefs {
  on: boolean;
  /** "19:00" */
  time: string;
}

const KEY = 'cifrasync:lembrete';
const DEFAULTS: ReminderPrefs = { on: false, time: '19:00' };
/** Quatro semanas à frente: quem para de abrir o app deixa de ser lembrado. */
const WINDOW_DAYS = 28;

export function readReminder(text: string | null): ReminderPrefs {
  try {
    const v = JSON.parse(text ?? '{}') as Partial<ReminderPrefs>;
    return {
      on: v.on === true,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(v.time ?? '') ? v.time! : DEFAULTS.time,
    };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<() => void>();
let current: ReminderPrefs | null = null;
const load = () => {
  if (current) return current;
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    // sem armazenamento: vale o padrão
  }
  return (current = readReminder(text));
};

export function setReminder(patch: Partial<ReminderPrefs>): void {
  current = { ...load(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // sem armazenamento: vale só enquanto o app estiver aberto
  }
  for (const fn of listeners) fn();
}

export const useReminder = () =>
  useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, load);

/** Próximos horários, só nos dias de treino. Hoje sai da lista se já treinou ou deve descansar. */
export function reminderTimes(
  prefs: ReminderPrefs,
  days: readonly number[],
  now: Date,
  skipToday: boolean,
): Date[] {
  if (!prefs.on) return [];
  const [hour, minute] = prefs.time.split(':').map(Number) as [number, number];
  const out: Date[] = [];
  for (let i = skipToday ? 1 : 0; i < WINDOW_DAYS; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute);
    if (days.includes(at.getDay()) && at > now) out.push(at);
  }
  return out;
}
