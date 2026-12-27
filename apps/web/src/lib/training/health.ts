/** Saúde manda no treino: nenhuma meta passa por cima daqui. Funções puras. */
import type { Day, TrainingCheck, TrainingProfile, TrainingSession } from '@cifrasync/sync';

import { median } from '../singing-eval';
import { daysBetween } from './days';

export type Load = 'completa' | 'leve' | 'canudo' | 'nenhuma';
export interface Gate {
  load: Load;
  why: string | null;
  /** Degrau da volta depois de dor: 1 a 3. */
  step?: number;
  /** Rouquidão longa: só volta com liberação profissional. */
  doctor?: boolean;
}

const KEYS = ['effort', 'discomfort', 'high'] as const;
const BASELINE_DAYS = 14;
const DOCTOR_DAYS = 15;

const usual = (c: TrainingCheck) => c.condition === 'normal';
const hurt = (s: TrainingSession) =>
  !!s.painAt || s.check?.condition === 'dor' || s.check?.condition === 'rouquidao';

/** Quanto a checagem passa do normal da pessoa; `null` enquanto não há normal conhecido. */
export function aboveUsual(
  check: TrainingCheck,
  before: readonly TrainingSession[],
): number | null {
  const checks = before.flatMap((s) =>
    s.check && usual(s.check) ? [{ day: s.day, c: s.check }] : [],
  );
  if (checks.length < 3) return null;
  const first = checks[0]!.day;
  const base = checks.filter((c) => daysBetween(first, c.day) < BASELINE_DAYS);
  return Math.max(...KEYS.map((k) => check[k] - median(base.map((b) => b.c[k]))));
}

function ownLoad(check: TrainingCheck, before: readonly TrainingSession[]): Gate {
  switch (check.condition) {
    case 'dor':
      return { load: 'nenhuma', why: 'Você sentiu dor. Hoje a voz descansa.' };
    case 'rouquidao':
      return { load: 'nenhuma', why: 'Voz rouca não treina. Hoje a voz descansa.' };
    case 'resfriado-garganta':
      return { load: 'nenhuma', why: 'Resfriado na garganta: hoje sem cantar.' };
    case 'resfriado-nariz':
      return { load: 'leve', why: 'Resfriado só no nariz: treino leve.' };
  }
  const above = aboveUsual(check, before);
  if (above === null)
    return KEYS.some((k) => check[k] >= 4)
      ? { load: 'leve', why: 'A voz está pedindo calma. Treino leve.' }
      : { load: 'completa', why: null };
  if (above >= 4)
    return { load: 'nenhuma', why: 'A voz está bem pior que o seu normal. Hoje ela descansa.' };
  if (above >= 2)
    return { load: 'leve', why: 'A voz está um pouco pior que o seu normal. Treino leve.' };
  return { load: 'completa', why: null };
}

/** Degrau em que a pessoa está depois de sentir dor: 0 = já voltou ao normal. */
export function recoveryStep(before: readonly TrainingSession[]): number {
  let step = 0;
  before.forEach((s, i) => {
    if (hurt(s)) step = step ? Math.max(1, step - 1) : 1;
    else if (step && s.check) {
      const g = ownLoad(s.check, before.slice(0, i));
      if (g.load === 'completa') step = s.attempts.length || s.endedAt ? (step + 1) % 4 : step;
      else step = Math.max(1, step - 1);
    }
  });
  return step;
}

/**
 * Dias entre o primeiro e o último registro de uma mesma rouquidão. Passou do limite, uma checagem
 * boa não basta: só a liberação de um profissional zera.
 */
export function hoarseFor(
  sessions: readonly TrainingSession[],
  check: TrainingCheck | null,
  today: Day,
  clearedOn?: Day,
): number {
  let since: Day | null = null;
  let days = 0;
  const all = [...sessions.map((s) => ({ day: s.day, check: s.check })), { day: today, check }];
  for (const s of all) {
    if (!s.check || (clearedOn && s.day <= clearedOn)) continue;
    if (s.check.condition === 'rouquidao') {
      since ??= s.day;
      days = daysBetween(since, s.day);
    } else if (days <= DOCTOR_DAYS) {
      since = null;
      days = 0;
    }
  }
  return days;
}

/** O que a voz pode fazer hoje. `check` nulo = pulou a checagem. `before`: dias anteriores. */
export function healthGate(
  check: TrainingCheck | null,
  before: readonly TrainingSession[],
  today: Day,
  profile?: Pick<TrainingProfile, 'clearedOn'>,
): Gate {
  if (hoarseFor(before, check, today, profile?.clearedOn) > DOCTOR_DAYS)
    return {
      load: 'nenhuma',
      why: 'Mais de 15 dias de rouquidão: procure um otorrino e um fonoaudiólogo antes de voltar a treinar.',
      doctor: true,
    };
  if (!check) return { load: 'leve', why: 'Sem a checagem, o treino de hoje é o leve.' };
  const own = ownLoad(check, before);
  if (own.load !== 'completa') return own;
  const step = recoveryStep(before);
  if (step === 1)
    return {
      load: 'canudo',
      step,
      why: 'Volta depois da dor, 1º de 3 dias: só canudo, de 5 a 10 min.',
    };
  if (step === 2)
    return {
      load: 'leve',
      step,
      why: 'Volta depois da dor, 2º de 3 dias: 15 min na região média.',
    };
  if (step === 3)
    return {
      load: 'completa',
      step,
      why: 'Volta depois da dor, 3º de 3 dias: treino normal, sem extremos.',
    };
  return own;
}

/** Pular a checagem não pode virar costume: nunca duas vezes seguidas. */
export const canSkipCheck = (before: readonly TrainingSession[]) => {
  const last = before.at(-1);
  return !last || !!last.check;
};

export const HELP = [
  {
    when: 'Emergência, agora',
    what: 'Falta de ar, respiração ruidosa, tosse com sangue ou não conseguir engolir.',
  },
  { when: 'Médico no mesmo dia', what: 'Dor intensa ou dificuldade para engolir.' },
  {
    when: 'Médico logo',
    what: 'Voz que some de repente, caroço no pescoço, rouquidão em quem fuma ou que sempre volta.',
  },
  {
    when: 'Rouquidão por mais de 15 dias',
    what: 'Otorrino e fonoaudiólogo, sem treinar até a liberação.',
  },
];
