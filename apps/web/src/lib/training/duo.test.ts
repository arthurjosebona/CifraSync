import type { VocalTake } from '@cifrasync/sync';
import { expect, it } from 'vitest';

import { builtInScore, itemPassage } from './content';
import { canSend, DUO_ITEMS, duoTone, itemOfTake, leads, opposite } from './duo';

it('sugere o tom mais grave e avisa quando estão longe', () => {
  expect(duoTone(-2, -5)).toEqual({ shift: -5, far: false });
  expect(duoTone(0, -6).far).toBe(true);
});

it('quem recebe canta o papel oposto', () => {
  for (const item of DUO_ITEMS.filter((i) => builtInScore(i.partitura))) {
    const take = { passage: itemPassage(item, 0) } as VocalTake;
    expect(itemOfTake(take, item.partitura)?.linha).toBe(item.linha);
    expect(opposite(item)!.linha, item.id).not.toBe(item.linha);
    expect(leads(opposite(item)!), item.id).toBe(!leads(item));
  }
});

it('só envia com 80% das notas e a gravação inteira', () => {
  const take = (ok: number, partial = false) =>
    ({
      partial,
      result: Array.from({ length: 10 }, (_, i) => ({
        verdict: i < ok ? 'afinada' : 'alta',
        cents: 0,
      })),
    }) as unknown as VocalTake;
  expect(canSend(take(8))).toBe(true);
  expect(canSend(take(7))).toBe(false);
  expect(canSend(take(10, true))).toBe(false);
});
