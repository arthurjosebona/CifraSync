import { expect, it } from 'vitest';

import { isValid, makeMelody, melodiesOf, melodyPlan, RULES, toMidi } from './surprise';

it('a mesma semente dá a mesma melodia', () => {
  expect(makeMelody(20260110)).toEqual(makeMelody(20260110));
  expect(melodiesOf('2027-01-04', 'eu', false)).toEqual(melodiesOf('2027-01-04', 'eu', false));
  expect(melodiesOf('2027-01-05', 'eu', false)).not.toEqual(melodiesOf('2027-01-04', 'eu', false));
  expect(melodiesOf('2027-01-04', 'outra', false)).not.toEqual(
    melodiesOf('2027-01-04', 'eu', false),
  );
});

it('todas respeitam as regras e não repetem o que já foi treinado', () => {
  const avoid = ['5-4-3-2-1', '1-2-3-2-1', '5-4-3-2-3', '5-3-4-2-1', '1-2-3-4-5'];
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    const g = makeMelody(i, {}, avoid)!;
    if (!isValid(g) || avoid.includes(g.join('-'))) throw new Error(String(g));
    seen.add(g.join('-'));
  }
  expect(seen.size).toBeGreaterThan(40);
});

it('com o sexto grau e um salto maior', () => {
  const r = { graus: [1, 2, 3, 4, 5, 6], saltosGrandes: 1 };
  for (let i = 0; i < 300; i++) expect(isValid(makeMelody(i, r)!, { ...RULES, ...r })).toBe(true);
});

it('regra impossível devolve null, sem travar', () =>
  expect(makeMelody(1, { graus: [2] })).toBeNull());

it('graus viram MIDI a partir da tônica', () =>
  expect(toMidi([1, 3, 5, 6], 48)).toEqual([48, 52, 55, 57]));

it('três melodias por dia, diferentes entre si, cada uma cantável no tom da pessoa', () => {
  for (const sixth of [false, true])
    for (let d = 1; d <= 28; d++) {
      const list = melodiesOf(`2027-02-${d}`, 'eu', sixth);
      expect(new Set(list.map(String)).size).toBe(3);
      for (const g of list) {
        const plan = melodyPlan(g, -6);
        expect(plan.mine.map((n) => n.midi)).toEqual(toMidi(g, 55 - 6));
        expect(plan.other.map((n) => n.midi)).toEqual(toMidi(g, 55 - 6));
        expect(plan.other.at(-1)!.end).toBeLessThanOrEqual(plan.mine[0]!.start + 0.001);
      }
    }
});
