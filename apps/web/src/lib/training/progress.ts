/** Números da tela de progresso. Funções puras. */
import type { InitialTest, TrainingAttempt, TrainingSession } from '@cifrasync/sync';

import { PARAMS } from './content';
import { perceived } from './diagnose';
import { heard, takesToDrop, trained } from './engine';

/** Do que a pessoa disse antes de ver, quanto bateu com a medida; null com poucas respostas. */
export function judgement(
  sessions: readonly TrainingSession[],
): { right: number; of: number } | null {
  const all = sessions.flatMap((s) => s.attempts.flatMap((a) => perceived(a) ?? []));
  return all.length >= 5 ? { right: all.filter(Boolean).length, of: all.length } : null;
}

/** Erros para cima e para baixo, em todas as tentativas. */
export function sides(sessions: readonly TrainingSession[]) {
  const cents = sessions.flatMap((s) =>
    s.attempts
      // entrada fora da hora não é nota alta nem baixa
      .filter((a) => heard(a) && a.cause !== 'perdeu-entrada')
      .flatMap((a) =>
        a.notes.flatMap((n) =>
          n.cents === null ? [] : [n.cents - 1200 * Math.round(n.cents / 1200)],
        ),
      ),
  );
  return { above: cents.filter((c) => c > 50).length, below: cents.filter((c) => c < -50).length };
}

export const daysIn = (sessions: readonly TrainingSession[], month: string) =>
  new Set(sessions.filter((s) => s.day.startsWith(month) && trained(s)).map((s) => s.day)).size;

/** Primeira e última gravação guardadas do item. */
export function firstAndLast(
  sessions: readonly TrainingSession[],
  itemId: string,
): [TrainingAttempt, TrainingAttempt] | null {
  const drop = new Set(takesToDrop(sessions));
  const list = sessions.flatMap((s) =>
    s.attempts.filter((a) => a.itemId === itemId && a.takeId && !drop.has(a.takeId)),
  );
  return list.length > 1 ? [list[0]!, list.at(-1)!] : null;
}

/** A diferença entre a primeira e a última medida é maior que o ruído? */
export function trendOf(tests: readonly InitialTest[]): 'melhorou' | 'piorou' | 'igual' | null {
  const [first, last] = [tests[0], tests.at(-1)];
  if (!first || !last || first === last) return null;
  const points = 100 * (last.right / last.total - first.right / first.total);
  if (Math.abs(points) < PARAMS.ruidoEntreMedidasPontos) return 'igual';
  return points > 0 ? 'melhorou' : 'piorou';
}
