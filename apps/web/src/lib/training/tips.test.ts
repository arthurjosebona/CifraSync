import type { TrainingAttempt, TrainingSession } from '@cifrasync/sync';
import { expect, it } from 'vitest';

import { CONTENT } from './content';
import { addDays } from './days';
import { blockTip, feedback, nextHint, noteTrouble, TROUBLES } from './tips';

const bank = CONTENT.dicas.porCausa.alto!;
const wrong = (hint?: number) =>
  ({ cause: 'alto', tip: null, passed: false, hint }) as TrainingAttempt;
const right = (hint?: number) =>
  ({ cause: null, tip: null, passed: true, hint, notes: [] }) as unknown as TrainingAttempt;

/** Cada tentativa vem depois de todas as anteriores. */
const run = (n: number, now: (hint?: number) => TrainingAttempt, useless: string[] = []) => {
  const past: TrainingAttempt[] = [];
  for (let i = 0; i < n; i++) past.push(now(nextHint(now(), past, useless)));
  return past.map((a) => a.hint);
};

it('começa na primeira frase e só repete depois de passar por todas', () => {
  const all = bank.map((_, i) => i);
  expect(run(bank.length * 2, wrong)).toEqual([...all, ...all]);
  expect(feedback(wrong(1))).toBe(bank[1]);
});

it('a que não ajudou vai para o fim da fila', () => {
  const order = run(bank.length, wrong, [bank[0]!]);
  expect(order[0]).toBe(1);
  expect(order.slice(0, bank.length - 1)).not.toContain(0);
});

it('elogio no máximo a cada três acertos', () => {
  expect(run(7, right).map((h) => h !== undefined)).toEqual([
    true,
    false,
    false,
    true,
    false,
    false,
    true,
  ]);
  expect(feedback(right())).toBe('Certo.');
});

it('toda causa e dica tem frase', () => {
  for (const [id, list] of Object.entries(CONTENT.dicas.porCausa))
    expect(list.length, id).toBeGreaterThan(0);
});

it('dica de bloco: nada nas duas primeiras semanas, depois no máximo uma por sessão', () => {
  const blocks = ['frio', 'novo', 'misturar', 'contra', 'musica'].map((id) => ({
    id,
    minutes: 5,
    items: [],
  })) as unknown as TrainingSession['blocks'];
  const first = { day: '2027-01-04' } as TrainingSession;
  const shown = (day: string) =>
    blocks.filter((_, block) => blockTip({ day, blocks, block }, [first])).length;
  expect(shown('2027-01-10')).toBe(0);
  for (let i = 14; i < 60; i++) expect(shown(addDays('2027-01-04', i))).toBeLessThanOrEqual(1);
  expect(shown('2027-02-01')).toBe(1);
});

it('guarda só problema e dia, uma vez por dia, por trinta dias', () => {
  const id = TROUBLES[0]!.list[0]!.id;
  const once = noteTrouble(undefined, id, '2027-01-04');
  expect(once).toEqual([{ id, day: '2027-01-04' }]);
  expect(noteTrouble(once, id, '2027-01-04')).toEqual(once);
  expect(noteTrouble(once, id, '2027-03-04')).toEqual([{ id, day: '2027-03-04' }]);
});
