import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { parseScore, unrollMeasures } from '@cifrasync/core';
import { expect, it } from 'vitest';

// as instruções para a IA e o leitor do app não podem se desencontrar
const text = readFileSync(
  fileURLToPath(new URL('./partitura-template-ia.md', import.meta.url)),
  'utf8',
);
const blocks = [...text.matchAll(/```json\r?\n([\s\S]*?)```/g)].map((m) => m[1]!);

it('os exemplos do template são lidos sem erro nem aviso', () => {
  expect(blocks).toHaveLength(2);
  for (const b of blocks) expect(parseScore(b).issues).toEqual([]);
  expect(unrollMeasures(parseScore(blocks[1]!).score!)).toEqual([0, 1, 2, 3, 1, 2, 4]);
});
