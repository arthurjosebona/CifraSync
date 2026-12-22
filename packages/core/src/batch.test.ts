import { describe, expect, it } from 'vitest';

import { isBatch, looseName, parseBatch } from './batch';

const TEXT = `=== Primeira Canção
Artista: Fulano
Tom: G
Estilo: Pop
Capotraste: 2ª casa
BPM: 80

 G        D
Letra de exemplo

{refrao:1}
C        G
Refrão de exemplo
{/refrao}

=== Segunda

Am     F
Outra letra aqui

=== Repertório: Casamento
Data: 20/02/2027
1. Primeira Canção
2. Segunda | Beltrano | Bm
[Intervalo]
3. Primeira Canção (Fulano) — A
`;

describe('parseBatch', () => {
  it('lê músicas com os campos e a cifra alinhada', () => {
    const { songs, issues } = parseBatch(TEXT.replace(/\n/g, '\r\n'));
    expect(issues).toEqual([]);
    expect(songs).toHaveLength(2);
    expect(songs[0]).toMatchObject({
      title: 'Primeira Canção',
      artist: 'Fulano',
      key: 'G',
      style: 'Pop',
      capo: 2,
      bpm: 80,
    });
    expect(songs[0]!.content.split('\n').slice(0, 2)).toEqual([' G        D', 'Letra de exemplo']);
    expect(songs[0]!.content).toContain('{refrao:1}');
    expect(songs[1]).toMatchObject({ artist: '', key: null, capo: 0, bpm: null });
  });

  it('lê repertórios com data, ordem, tom, artista e momentos', () => {
    expect(parseBatch(TEXT).setlists).toEqual([
      {
        name: 'Casamento',
        eventDate: '2027-02-20',
        items: [
          { kind: 'song', title: '1. Primeira Canção', artist: '', key: null },
          { kind: 'song', title: '2. Segunda', artist: 'Beltrano', key: 'Bm' },
          { kind: 'moment', label: 'Intervalo' },
          { kind: 'song', title: '3. Primeira Canção (Fulano)', artist: '', key: 'A' },
        ],
      },
    ]);
  });

  it('avisa o que não entendeu em vez de descartar em silêncio', () => {
    const { songs, issues } = parseBatch(
      'solto\n=== A\nTom: H\nBPM: 9\nCapo: 15\n\nletra\n=== Vazia\n=== Repertório: R\nData: 31/02/2027',
    );
    expect(songs).toHaveLength(1);
    expect(songs[0]).toMatchObject({ key: null, bpm: null, capo: 0 });
    expect(issues).toHaveLength(7);
  });

  it('só trata como lote o texto que começa com "==="', () => {
    expect(isBatch('\uFEFF\n\n=== Título\nletra')).toBe(true);
    expect(isBatch('Letra\n=== Refrão ===\nmais letra')).toBe(false);
    expect(isBatch('=====\nLetra')).toBe(false);
  });

  it('compara nomes sem acento, caixa nem pontuação', () => {
    expect(looseName('  Canção – do   MAR! ')).toBe(looseName('cancao do mar'));
  });
});
