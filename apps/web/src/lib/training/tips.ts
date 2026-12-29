/**
 * Banco de dicas: cada causa tem várias frases, para a correção não se repetir. Qual vem agora sai
 * do que já foi mostrado, guardado na tentativa. Funções puras.
 */
import type { Day, TrainingAttempt, TrainingProfile, TrainingSession } from '@cifrasync/sync';

import { CONTENT, type Trouble } from './content';
import { daysBetween } from './days';
import { heard, seeded } from './engine';

const { porCausa, porBloco } = CONTENT.dicas;
type Shown = Pick<TrainingAttempt, 'cause' | 'tip' | 'passed' | 'hint'>;

/** Lista de frases de uma tentativa; null quando nenhuma serve. */
const bankOf = (a: Shown) => a.cause ?? a.tip ?? (a.passed ? 'acertou' : null);

/** Elogio constante vira ruído: um a cada três acertos. */
const PRAISE_EVERY = 3;

/**
 * Próxima frase, sem repetir antes de passar por todas. `before`: todas as tentativas anteriores,
 * da mais antiga à mais nova. A que a pessoa marcou como inútil espera uma volta a mais.
 */
export function nextHint(
  now: Shown,
  before: readonly TrainingAttempt[],
  useless: readonly string[] = [],
): number | undefined {
  const key = bankOf(now);
  const bank = key ? porCausa[key] : undefined;
  if (!bank) return undefined;
  const same = before.filter((a) => a.hint !== undefined && bankOf(a) === key);
  if (key === 'acertou' && same.length) {
    const since = before.slice(before.indexOf(same.at(-1)!) + 1);
    if (since.filter((a) => heard(a) && a.passed).length + 1 < PRAISE_EVERY) return undefined;
  }
  const cost = bank.map(
    (text, i) => same.filter((a) => a.hint === i).length + (useless.includes(text) ? 1 : 0),
  );
  const least = Math.min(...cost);
  const ready = bank.flatMap((text, i) => (cost[i] === least ? [{ i, text }] : []));
  return (ready.find((r) => !useless.includes(r.text)) ?? ready[0]!).i;
}

/** Frase da causa ou da dica; sem número, a primeira. */
export const hintText = (a: Shown): string | null => {
  const key = bankOf(a);
  return (key && porCausa[key]?.[a.hint ?? 0]) || null;
};

/** Uma frase por tentativa. */
export function feedback(a: Shown): string {
  if (a.passed && !a.cause && !a.tip) return (a.hint !== undefined && hintText(a)) || 'Certo.';
  const text = hintText(a);
  if (!text) return 'Quase todas certas. Cuide da última nota.';
  return a.passed ? `Certo. ${text}` : text;
}

/** Nas duas primeiras semanas a tela já tem novidade demais. */
const QUIET_DAYS = 14;

/** Uma linha no começo de um bloco, no máximo uma por sessão. */
export function blockTip(
  session: Pick<TrainingSession, 'day' | 'blocks' | 'block'>,
  sessions: readonly TrainingSession[],
): string | null {
  const first = sessions[0];
  if (!first || daysBetween(first.day, session.day) < QUIET_DAYS) return null;
  const rnd = seeded(`${session.day}|dica`);
  const at = session.blocks.flatMap((b, i) => (porBloco[b.id] ? [i] : []));
  const chosen = at[Math.floor(rnd() * at.length)];
  if (chosen === undefined || chosen !== session.block) return null;
  const list = porBloco[session.blocks[chosen]!.id]!;
  return list[Math.floor(rnd() * list.length)]!;
}

// ---------------------------------------------------------------------------
// Está difícil?
// ---------------------------------------------------------------------------

export const TROUBLES: { area: string; list: Trouble[] }[] = [
  ...new Set(CONTENT.problemas.map((p) => p.area)),
].map((area) => ({ area, list: CONTENT.problemas.filter((p) => p.area === area) }));

const KEEP_DAYS = 30;

/** Guarda só o problema e o dia; o mesmo toque duas vezes no dia conta uma. */
export function noteTrouble(
  troubles: TrainingProfile['troubles'],
  id: string,
  today: Day,
): NonNullable<TrainingProfile['troubles']> {
  const recent = (troubles ?? []).filter((t) => daysBetween(t.day, today) <= KEEP_DAYS);
  return recent.some((t) => t.id === id && t.day === today)
    ? recent
    : [...recent, { id, day: today }];
}
