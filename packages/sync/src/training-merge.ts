/** Junta o mesmo registro do treino mudado em dois aparelhos. */
import type { ListeningEvent, TrainingAttempt, TrainingSession } from './training';

type Data = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Campo a campo: vale o deste aparelho no que ele mudou, e o da conta no resto. */
function byField(base: Data | undefined, mine: Data, theirs: Data): Data {
  const out: Data = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const own = base ? !same(mine[k], base[k]) : (theirs[k] ?? null) === null;
    const v = own ? mine[k] : theirs[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function sessions(
  base: Data | undefined,
  mine: TrainingSession,
  theirs: TrainingSession,
): TrainingSession {
  const attempts = new Map<string, TrainingAttempt>(theirs.attempts.map((a) => [a.id, a]));
  for (const a of mine.attempts)
    if (a.judged !== null || !attempts.has(a.id)) attempts.set(a.id, a);
  const out = byField(base, mine as never, theirs as never) as unknown as TrainingSession;
  const undone = [mine.painUndoneAt, theirs.painUndoneAt]
    .filter((p) => p !== undefined)
    .sort()
    .at(-1);
  const valid = (at: string | undefined) => at !== undefined && (!undone || at > undone);
  const pain = [mine.painAt, theirs.painAt].filter(valid).sort()[0];
  const ended = [mine.endedAt, theirs.endedAt].find(valid);
  delete out.painAt;
  delete out.endedAt;
  return {
    ...out,
    attempts: [...attempts.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
    extras: [...new Set([...theirs.extras, ...mine.extras])],
    block: Math.max(mine.block, theirs.block),
    check: out.check ?? mine.check ?? theirs.check,
    ...(undone ? { painUndoneAt: undone } : {}),
    // dor registrada em qualquer aparelho só some se a pessoa desfizer
    ...(pain ? { painAt: pain } : {}),
    ...(ended ? { endedAt: ended } : {}),
  };
}

/** Acontecimentos da escuta só se acrescentam: a união não perde resposta nem conta duas vezes. */
export function mergeEvents(
  a: readonly ListeningEvent[],
  b: readonly ListeningEvent[],
): ListeningEvent[] {
  const all = new Map([...a, ...b].map((e) => [`${e.at} ${e.t}`, e]));
  return [...all.values()].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
}

export function mergeTrainingData(
  kind: string,
  base: Data | undefined,
  mine: Data,
  theirs: Data,
): Data {
  if (kind === 'sessao') return sessions(base, mine as never, theirs as never) as never;
  if (kind === 'escuta')
    return { ...theirs, events: mergeEvents(theirs.events as never, mine.events as never) };
  return byField(base, mine, theirs);
}
