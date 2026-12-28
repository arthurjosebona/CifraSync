import { parseScore } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import { printedScore, splitPages } from './score-pdf';

describe('páginas da partitura', () => {
  const lines = [0, 100, 200, 300, 400].map((top) => ({ top, height: 90 }));

  it('não corta linhas e deixa menos espaço na primeira página', () => {
    expect(splitPages(lines, 200, 300)).toEqual([
      { from: 0, to: 190 },
      { from: 200, to: 490 },
    ]);
  });

  it('uma linha maior que a página ainda sai, sozinha', () => {
    expect(splitPages(lines.slice(0, 2), 50, 50)).toHaveLength(2);
  });
});

it('o papel leva o andamento, mas não as marcações do ritmo', () => {
  const { score, issues } = parseScore({
    bpm: 90,
    parts: [{ id: 'melodia' }],
    measures: [
      { notes: { melodia: 'C4/1' }, rhythm: 'B fill hit+@3', section: 'Refrão' },
      { notes: { melodia: 'C4/1' } },
    ],
  });
  expect(issues).toEqual([]);
  expect(score!.measures[0]!.rhythm).toBeTruthy();
  const [first, second] = printedScore(score!).measures;
  expect(first).not.toHaveProperty('rhythm');
  expect(first).toMatchObject({ bpm: 90, section: 'Refrão' });
  expect(second).not.toHaveProperty('bpm');
});
