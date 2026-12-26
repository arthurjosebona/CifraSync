/**
 * Propriedades da paginação do palco com alturas aleatórias (semente fixa).
 * No palco, nenhuma linha pode sumir, repetir ou aparecer fora de ordem — em qualquer tela.
 */
import { describe, expect, it } from 'vitest';

import { paginate } from './paginate';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('paginate (propriedades)', () => {
  it('cada unidade aparece uma vez, em ordem; nenhuma página passa da altura sem necessidade', () => {
    const r = rng(42);
    for (let run = 0; run < 2000; run++) {
      const n = Math.floor(r() * 120);
      const heights = Array.from({ length: n }, () => Math.floor(r() * 140));
      const keep = Array.from({ length: n }, () => r() < 0.15);
      // telas de celular deitado até TV; inclui altura 0 e negativa (janela minimizada)
      const pageHeight = Math.floor(r() * 1200) - 50;
      const pages = paginate(heights, keep, pageHeight);

      const flat = pages.flat();
      expect(flat, `run ${run}`).toEqual([...Array(n).keys()]);
      expect(pages.every((p) => p.length > 0)).toBe(true);
      const h = Math.max(1, pageHeight);
      for (const p of pages) {
        const used = p.reduce((s, i) => s + heights[i]!, 0);
        if (p.length > 1) expect(used, `run ${run}`).toBeLessThanOrEqual(h);
      }
    }
  });

  it('cabeçalho nunca fica sozinho no fim de uma página quando cabe com a linha seguinte', () => {
    const r = rng(7);
    for (let run = 0; run < 2000; run++) {
      const n = 2 + Math.floor(r() * 60);
      const heights = Array.from({ length: n }, () => 10 + Math.floor(r() * 40));
      const keep = heights.map(() => r() < 0.2);
      const pageHeight = 120 + Math.floor(r() * 400);
      const pages = paginate(heights, keep, pageHeight);
      for (const p of pages.slice(0, -1)) {
        const last = p.at(-1)!;
        // (dois cabeçalhos seguidos são caso à parte: o segundo puxa a próxima linha)
        if (
          keep[last] &&
          !keep[last + 1] &&
          heights[last]! + heights[last + 1]! <= pageHeight &&
          p.length > 1
        )
          throw new Error(`run ${run}: cabeçalho ${last} ficou no pé da página`);
      }
    }
  });

  it('música enorme (5000 linhas) pagina rápido', () => {
    const heights = Array.from({ length: 5000 }, (_, i) => 20 + (i % 3) * 18);
    const t0 = performance.now();
    const pages = paginate(
      heights,
      heights.map(() => false),
      560,
    );
    expect(performance.now() - t0).toBeLessThan(200);
    expect(pages.flat()).toHaveLength(5000);
  });
});
