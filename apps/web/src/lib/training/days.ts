/** Dias locais como texto "AAAA-MM-DD". */
import type { Day } from '@cifrasync/sync';

export const dayOf = (d: Date): Day =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const utc = (day: Day) => Date.parse(`${day}T00:00:00Z`);
export const daysBetween = (from: Day, to: Day) => Math.round((utc(to) - utc(from)) / 86_400_000);
export const addDays = (day: Day, n: number): Day =>
  new Date(utc(day) + n * 86_400_000).toISOString().slice(0, 10);
export const weekday = (day: Day) => new Date(utc(day)).getUTCDay();
/** Segunda-feira da semana do dia. */
export const weekStart = (day: Day) => addDays(day, -((weekday(day) + 6) % 7));
export const dayLabel = (day: Day) =>
  new Date(utc(day)).toLocaleDateString('pt-BR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
