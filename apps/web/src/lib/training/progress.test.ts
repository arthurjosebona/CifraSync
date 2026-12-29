import type { InitialTest, TrainingAttempt, TrainingSession } from '@cifrasync/sync';
import { expect, it } from 'vitest';

import { daysIn, firstAndLast, judgement, sides, trendOf } from './progress';
import { remedies, scoreInitial, initialPlan, scoreStage, stagePlan } from './tests';

const attempt = (id: string, cents: number, judged: string | null): TrainingAttempt => ({
  id,
  at: '',
  block: 'novo',
  itemId: 'x',
  shift: 0,
  bpm: 60,
  passed: Math.abs(cents) <= 50,
  right: 0,
  total: 1,
  notes: [{ midi: 55, verdict: 'afinada', cents }],
  cause: null,
  tip: null,
  judged,
  revealed: false,
  takeId: `t${id}`,
  voiceSeconds: 1,
});
const session = (day: string, attempts: TrainingAttempt[]): TrainingSession => ({
  id: day,
  day,
  startedAt: day,
  content: '',
  kind: 'completa',
  trackId: null,
  check: null,
  blocks: [],
  block: 0,
  bump: 0,
  technique: null,
  attempts,
  extras: [],
});
const list = [
  session('2027-01-04', [
    attempt('1', 80, 'alto'),
    attempt('2', -90, 'baixo'),
    attempt('3', 5, 'certo'),
  ]),
  session('2027-01-05', [
    attempt('4', 70, 'certo'),
    attempt('5', 0, 'certo'),
    attempt('6', 1230, null),
  ]),
  session('2027-02-01', []),
];

it('conta julgamentos, lados e dias', () => {
  expect(judgement(list)).toEqual({ right: 4, of: 5 });
  expect(judgement(list.slice(0, 1))).toBeNull();
  expect(sides(list)).toEqual({ above: 2, below: 1 });
  expect(daysIn(list, '2027-01')).toBe(2);
  expect(daysIn(list, '2027-02')).toBe(0);
  expect(firstAndLast(list, 'x')!.map((a) => a.id)).toEqual(['1', '6']);
});

it('diferença pequena entre medidas é ruído', () => {
  const t = (right: number) => ({ right, total: 44 }) as InitialTest;
  expect(trendOf([t(20), t(25)])).toBe('igual');
  expect(trendOf([t(20), t(30)])).toBe('melhorou');
  expect(trendOf([t(20)])).toBeNull();
});

it('teste inicial: 44 notas em três partes', () => {
  const { plan } = initialPlan(-4);
  const sung = plan.mine.map((n, i) => ({
    ...n,
    verdict: i < 10 ? ('afinada' as const) : ('alta' as const),
    cents: i < 10 ? 0 : 90,
  }));
  const s = scoreInitial(sung);
  expect(s).toMatchObject({ right: 10, total: 44, sides: { above: 34, below: 0 } });
  expect(s.sections.soltas).toEqual({ right: 8, of: 8 });
});

it.each([0, 1])('teste da etapa, partitura %i', (part) => {
  for (const [id, notes] of [
    ['melodia', part ? 26 : 30],
    ['mover', 10],
  ] as const) {
    const { plan } = stagePlan(1, part, id, -6);
    expect(plan.mine).toHaveLength(notes);
    const all = plan.mine.map((n) => ({ ...n, verdict: 'afinada' as const, cents: 0 }));
    expect(scoreStage(1, part, id, plan, all, []).passed).toBe(true);
    expect(scoreStage(1, part, id, plan, all.slice(0, 7), []).passed).toBe(false);
  }
  const { plan } = stagePlan(1, part, 'segurar', -6);
  const sung = Array.from({ length: Math.round(plan.seconds * 90) }, (_, i) => {
    const n = plan.mine.find((m) => m.start <= i / 90 && m.end > i / 90);
    return { time: i / 90, pitch: n ? n.midi : null };
  });
  expect(scoreStage(1, part, 'segurar', plan, [], sung)).toEqual({
    passed: true,
    score: { right: 8, of: 8 },
  });
});

it('cada condição ruim tem o seu remédio', () => {
  const s = (right: number) => ({ right, of: 5 });
  const base = { conforto: s(5), acima: s(5), abaixo: s(5), letra: s(5), acordes: s(5) };
  expect(remedies(base)).toHaveLength(1);
  expect(remedies({ ...base, acima: s(2) })[0]).toContain('agudo');
  expect(remedies({ ...base, letra: s(1), acordes: s(1) })).toHaveLength(2);
  expect(
    remedies({ ...base, conforto: s(1), acima: s(1), abaixo: s(1), letra: s(4), acordes: s(1) })[0],
  ).toContain('já com a letra');
});

it.each([0, 1])('teste da etapa 2, dia %i: música e cânone', (part) => {
  for (const id of ['musica', 'canone'] as const) {
    const { plan } = stagePlan(2, part, id, -6);
    const all = plan.mine.map((n) => ({ ...n, verdict: 'afinada' as const, cents: 0 }));
    const miss = (n: number) =>
      all.map((x, i) => (i < n ? { ...x, verdict: 'alta' as const, cents: 90 } : x));
    const passed = (r: typeof all | ReturnType<typeof miss>) =>
      scoreStage(2, part, id, plan, r, []).passed;
    const spare = Math.floor(all.length * (id === 'musica' ? 0.1 : 0.2));
    expect(passed(all)).toBe(true);
    expect(passed(miss(spare))).toBe(true);
    expect(passed(miss(spare + 1))).toBe(false);
    // a última conta sozinha
    expect(passed([...all.slice(0, -1), { ...all.at(-1)!, verdict: 'alta' as never }])).toBe(false);
    if (id === 'musica') expect(plan.other).toEqual([]);
  }
});
