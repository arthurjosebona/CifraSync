import { describe, expect, it } from 'vitest';

import { splitPages } from './score-pdf';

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
