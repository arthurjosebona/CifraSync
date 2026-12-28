import { inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { buildPdf } from './pdf';

describe('PDF', () => {
  it('tem uma página por imagem e um índice que aponta para cada objeto', async () => {
    const gray = Uint8Array.from([0, 128, 255, 10, 20, 30]);
    const pdf = await buildPdf('Canção', [
      { width: 3, height: 2, gray },
      { width: 3, height: 2, gray },
    ]);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    const text = bytes.toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 2 /Kids [4 0 R 7 0 R]');
    expect(text).toContain('/Title <FEFF00430061006E00E700E3006F>');

    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const entries = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    expect(entries).toHaveLength(9);
    entries.forEach((at, i) => expect(text.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));

    const image = /\/DeviceGray.*\/Length (\d+) >>\nstream\n/.exec(text)!;
    const start = image.index + image[0].length;
    expect([...inflateSync(bytes.subarray(start, start + Number(image[1])))]).toEqual([...gray]);
  });
});
