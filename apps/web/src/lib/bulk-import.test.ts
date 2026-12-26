import 'fake-indexeddb/auto';

import { CifraDB, listSetlistItems, listSetlists, listSongs, saveSong } from '@cifrasync/sync';
import { beforeEach, describe, expect, it } from 'vitest';

import { applyImport, planImport } from './bulk-import';
import { readTextFile } from './transfer';

const TEXT = `=== 3 Marias
Tom: G

G      D
Letra de exemplo

=== Segunda
Artista: Fulano

Am     F
Outra letra

=== Repertório: Sábado
1. Segunda (Fulano)
[Intervalo]
2. 3 Marias | F
3. Não Existe
`;

const src = (text: string, name = 'lote.txt') => [{ name, text }];
let db: CifraDB;
let n = 0;

beforeEach(() => {
  db = new CifraDB(`lote-${n++}`);
});

describe('importação em massa', () => {
  it('cria músicas e repertórios em ordem, com o tom do repertório', async () => {
    const plan = await planImport(db, src(TEXT));
    expect(plan.issues).toEqual([expect.stringContaining('Não Existe')]);
    expect(await listSongs(db)).toHaveLength(0); // só confere, não grava
    expect(await applyImport(db, plan)).toEqual({ songs: 2, setlists: 1 });

    const songs = await listSongs(db);
    const marias = songs.find((s) => s.title === '3 Marias')!;
    const segunda = songs.find((s) => s.title === 'Segunda')!;
    const [setlist] = await listSetlists(db);
    const items = await listSetlistItems(db, setlist!.id);
    expect(items.map((i) => i.songId ?? i.label)).toEqual([segunda.id, 'Intervalo', marias.id]);
    expect(items[2]!.transpose).toBe(-2);
    // tudo entra na fila de sincronização
    expect(await db.outbox.count()).toBe(2 + 1 + 3);
  });

  it('importar de novo não repete nada', async () => {
    await applyImport(db, await planImport(db, src(TEXT)));
    const again = await planImport(db, src(TEXT));
    expect(again.songs).toEqual([]);
    expect(again.existing).toHaveLength(2);
    expect(await applyImport(db, again)).toEqual({ songs: 0, setlists: 0 });
    expect(await listSetlists(db)).toHaveLength(1);
  });

  it('o repertório encontra músicas que já estavam na biblioteca', async () => {
    const song = await saveSong(db, { title: 'Canção Antiga', key: 'Am' });
    const plan = await planImport(db, src('=== Repertório: R\n01 - cancao antiga | Bm'));
    expect(plan.setlists[0]!.items).toEqual([
      { kind: 'song', songId: song.id, title: 'Canção Antiga', transpose: 2 },
    ]);
  });

  it('vários arquivos: um ruim não derruba os outros', async () => {
    const plan = await planImport(db, [
      ...src('G   D\nLetra', 'Minha_Musica.txt'),
      ...src('{title: Outra}\n[G]Letra', 'x.cho'),
      ...src('{"format":"cifrasync-backup","songs":[]}', 'b.json'),
      ...src('  ', 'vazio.txt'),
    ]);
    expect(plan.songs.map((s) => s.title)).toEqual(['Minha Musica', 'Outra']);
    expect(plan.issues).toHaveLength(2);
  });

  it('repetida no próprio lote: igual entra uma vez, diferente entra e avisa', async () => {
    const plan = await planImport(db, src('=== A\n\num\n=== A\n\num\n=== A\n\ndois'));
    expect(plan.songs).toHaveLength(2);
    expect(plan.issues).toHaveLength(2);
  });

  it('150 partituras de uma vez entram todas', async () => {
    const files = Array.from({ length: 150 }, (_, i) => ({
      name: `musica-${i}.json`,
      text: JSON.stringify({
        format: 'cifrasync-score',
        version: 1,
        title: `Música ${i}`,
        artist: 'Banda',
        key: 'G',
        time: '4/4',
        bpm: 90,
        parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
        measures: Array.from({ length: 40 }, () => ({ notes: { melodia: 'G4/4 A4/4 B4/4 C5/4' } })),
      }),
    }));
    const plan = await planImport(db, files);
    expect(plan.issues).toEqual([]);
    expect(await applyImport(db, plan)).toEqual({ songs: 150, setlists: 0 });
    expect(await listSongs(db)).toHaveLength(150);
    expect((await planImport(db, files)).existing).toHaveLength(150);
  });

  it('se algo falha no meio, nada é gravado', async () => {
    const plan = await planImport(db, src(TEXT));
    const broken = { ...plan, setlists: [{ ...plan.setlists[0]!, items: null as never }] };
    await expect(applyImport(db, broken)).rejects.toThrow();
    expect(await listSongs(db)).toHaveLength(0);
    expect(await db.outbox.count()).toBe(0);
  });

  it('lê arquivo salvo em Windows-1252', async () => {
    const file = new File([new Uint8Array([0x63, 0x61, 0x6e, 0xe7, 0xe3, 0x6f])], 'a.txt');
    expect(await readTextFile(file)).toBe('canção');
  });
});
