import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CifraDB } from './db';
import { clearAccountData } from './engine';
import { uuidv7 } from './ids';
import {
  addSetlistItem,
  copySongToLibrary,
  deleteSetlist,
  deleteRhythmMix,
  deleteSong,
  deleteSongRhythm,
  deleteSoundFont,
  deleteVocalTakes,
  duplicateSetlist,
  getCurrentUserId,
  getDeviceId,
  getPlayback,
  getSettingsRows,
  getSong,
  getSongRhythms,
  getSongSync,
  getSoundFontData,
  getVocalAudio,
  listRhythmMixes,
  listSetlistItems,
  listSetlists,
  listSongs,
  listSoundFonts,
  listVocalTakes,
  moveSetlistItem,
  pendingCount,
  removeSetlistItem,
  savePlayback,
  saveSetlist,
  saveSettings,
  saveExtraRhythm,
  saveSong,
  saveRhythmMix,
  saveSongRhythm,
  saveSongSync,
  setOwnRhythmActive,
  saveSoundFont,
  saveVocalTake,
} from './repo';
import { matchesQuery, normalize, songWords } from './search';

let db: CifraDB;
beforeEach(() => {
  db = new CifraDB(`teste-${uuidv7()}`);
});
afterEach(async () => {
  await db.delete();
});

describe('uuidv7', () => {
  it('gera ids v7 ordenáveis', () => {
    const a = uuidv7(1_000);
    const b = uuidv7(2_000);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});

describe('ritmo da música', () => {
  const input = (styleName: string) => ({
    styleId: 'abc',
    styleName,
    mixId: null,
    mix: { 9: { on: true, volume: 1 } },
    part: 'A' as const,
    autoFill: true,
  });

  it('o do grupo e o individual convivem, e a escolha fica guardada', async () => {
    const song = await saveSong(db, { title: 'Estrada' });
    const me = await getCurrentUserId(db);
    await saveSongRhythm(db, song.id, 'group', input('Guarânia'));
    await saveSongRhythm(db, song.id, 'user', input('Vaneira'));
    await saveSongRhythm(db, song.id, 'user', input('Xote'));
    let both = await getSongRhythms(db, song.id, me);
    expect(both.group).toMatchObject({ id: song.id, styleName: 'Guarânia' });
    expect(both.own).toMatchObject({ styleName: 'Xote', active: true });
    expect(await db.songRhythms.count()).toBe(2);

    await setOwnRhythmActive(db, song.id, false);
    both = await getSongRhythms(db, song.id, me);
    expect(both.own).toMatchObject({ styleName: 'Xote', active: false });
    // o individual de outra pessoa não aparece
    expect((await getSongRhythms(db, song.id, 'outra')).own).toBeNull();

    const copy = await copySongToLibrary(db, song.id);
    expect((await getSongRhythms(db, copy!.id, me)).group!.styleName).toBe('Guarânia');
    await deleteSongRhythm(db, song.id);
    expect((await getSongRhythms(db, song.id, me)).group).toBeNull();
    await deleteSong(db, copy!.id);
    expect(await db.songRhythms.where('songId').equals(copy!.id).count()).toBe(0);
  });

  it('ritmos do meio da música: um não mexe no outro nem no principal, e a cópia leva todos', async () => {
    const song = await saveSong(db, { title: 'Herr Schmidt' });
    const me = await getCurrentUserId(db);
    const { autoFill: _a, ...waltz } = input('Valsa');
    await saveSongRhythm(db, song.id, 'group', input('Marcha'));
    await saveExtraRhythm(db, song.id, 2, waltz);
    await saveExtraRhythm(db, song.id, 3, { ...waltz, styleName: 'Polca' });
    await saveSongRhythm(db, song.id, 'group', input('Schottisch'));
    const names = (r: { styleName: string; extras?: Record<string, { styleName: string }> }) => [
      r.styleName,
      r.extras?.[2]?.styleName,
      r.extras?.[3]?.styleName,
    ];
    const wanted = ['Schottisch', 'Valsa', 'Polca'];
    expect(names((await getSongRhythms(db, song.id, me)).group!)).toEqual(wanted);
    const copy = await copySongToLibrary(db, song.id);
    expect(names((await getSongRhythms(db, copy!.id, me)).group!)).toEqual(wanted);
  });

  it('mixes prontos: cria, troca e apaga', async () => {
    const mix = { styleId: 'abc', styleName: 'Guarânia', groupId: null, channels: {} };
    const a = await saveRhythmMix(db, { ...mix, name: 'Só bateria' });
    await saveRhythmMix(db, { ...mix, name: 'Baixo' });
    await saveRhythmMix(db, { ...mix, id: a.id, name: 'Só bateria 2' });
    expect((await listRhythmMixes(db)).map((m) => m.name)).toEqual(['Baixo', 'Só bateria 2']);
    await deleteRhythmMix(db, a.id);
    expect(await listRhythmMixes(db)).toHaveLength(1);
  });
});

describe('sincronia do playback', () => {
  const input = (songId: string, time: number) => ({
    songId,
    fileName: 'base.mp3',
    fileHash: 'abc',
    points: [{ bar: 1, time }],
    bpm: 80,
  });

  it('uma por música, com o autor; acompanha a cópia e some com a música', async () => {
    const song = await saveSong(db, { title: 'Estrada' });
    await saveSongSync(db, input(song.id, 1));
    await saveSongSync(db, input(song.id, 2));
    const saved = await getSongSync(db, song.id);
    expect(saved).toMatchObject({ id: song.id, points: [{ bar: 1, time: 2 }] });
    expect(saved!.userId).toBe(await getCurrentUserId(db));
    expect(await db.outbox.where('[table+rowId]').equals(['songSyncs', song.id]).count()).toBe(1);

    const copy = await copySongToLibrary(db, song.id);
    expect(await getSongSync(db, copy!.id)).toMatchObject({ songId: copy!.id, bpm: 80 });

    await deleteSong(db, song.id);
    expect(await getSongSync(db, song.id)).toBeUndefined();
  });

  it('ao atualizar o app, o próximo pull recomeça do zero e nada se perde', async () => {
    const name = `antigo-${uuidv7()}`;
    const old = new Dexie(name);
    old.version(3).stores({ songs: 'id', meta: 'key' });
    await old.table('songs').put({ id: 's1', title: 'Estrada' });
    await old.table('meta').put({ key: 'cursors', value: { me: 10, 'group:g': 7 } });
    old.close();
    const updated = new CifraDB(name);
    expect((await updated.meta.get('cursors'))?.value).toEqual({ me: 0, 'group:g': 0 });
    expect(await updated.songs.count()).toBe(1);
    await updated.delete();
  });
});

describe('identidade', () => {
  it('device e usuário local são estáveis', async () => {
    expect(await getDeviceId(db)).toBe(await getDeviceId(db));
    expect(await getCurrentUserId(db)).toBe(await getCurrentUserId(db));
  });
});

describe('músicas', () => {
  it('salva, enfileira e funde edições pendentes', async () => {
    const s = await saveSong(db, { title: 'Estrada', content: 'G\nPeguei a estrada' });
    expect(s.ownerId).toBe(await getCurrentUserId(db));
    expect(await pendingCount(db)).toBe(1);

    await saveSong(db, { id: s.id, title: 'Estrada de terra' });
    expect(await pendingCount(db)).toBe(1);
    const m = (await db.outbox.toArray())[0]!;
    expect(m.data.title).toBe('Estrada de terra');
    expect(m.data._words).toBeUndefined();
    expect(m.data.content).toBe('G\nPeguei a estrada');
  });

  it('não funde com mutação em envio', async () => {
    const s = await saveSong(db, { title: 'A' });
    await db.outbox.toCollection().modify({ inFlight: true });
    await saveSong(db, { id: s.id, title: 'B' });
    expect(await pendingCount(db)).toBe(2);
  });

  it('exclusão é lógica e some da biblioteca', async () => {
    const s = await saveSong(db, { title: 'Apagar' });
    await deleteSong(db, s.id);
    expect(await getSong(db, s.id)).toBeUndefined();
    expect((await db.songs.get(s.id))?.deleted).toBe(true);
    expect(await listSongs(db)).toEqual([]);
    const ops = (await db.outbox.toArray()).map((m) => m.op);
    expect(ops).toEqual(['delete']);
  });

  it('busca por título, artista e trecho da letra, sem acento', async () => {
    await saveSong(db, { title: 'Canção da Manhã', artist: 'Zé', content: 'C\nO café passando' });
    await saveSong(db, { title: 'Outra', artist: 'Ana', content: 'G\nNada a ver', key: 'G' });
    expect((await listSongs(db, { query: 'cancao' })).map((s) => s.title)).toEqual([
      'Canção da Manhã',
    ]);
    expect((await listSongs(db, { query: 'cafe pass' })).length).toBe(1);
    expect((await listSongs(db, { query: 'ze' })).length).toBe(1);
    expect((await listSongs(db, { key: 'G' })).map((s) => s.title)).toEqual(['Outra']);
    expect((await listSongs(db)).map((s) => s.title)).toEqual(['Canção da Manhã', 'Outra']);
  });
});

describe('busca', () => {
  it('normaliza e indexa só a letra (sem cifras)', () => {
    expect(normalize('ÁÉÎõü Ç')).toBe('aeiou c');
    const words = songWords({ title: 'T', artist: '', style: '', content: 'G7M\nLetra boa' });
    expect(words).toContain('letra');
    expect(words).not.toContain('g7m');
    expect(matchesQuery(['estrada', 'terra'], 'est ter')).toBe(true);
    expect(matchesQuery(['estrada'], 'mar')).toBe(false);
  });
});

describe('repertórios', () => {
  it('adiciona, ordena, move e remove itens', async () => {
    const sl = await saveSetlist(db, { name: 'Show' });
    const a = await saveSong(db, { title: 'A' });
    const b = await saveSong(db, { title: 'B' });
    const c = await saveSong(db, { title: 'C' });
    const ia = await addSetlistItem(db, sl.id, { kind: 'song', songId: a.id });
    const ib = await addSetlistItem(db, sl.id, { kind: 'song', songId: b.id });
    await addSetlistItem(db, sl.id, { kind: 'moment', label: 'Intervalo' }, ia.id);
    const ic = await addSetlistItem(db, sl.id, { kind: 'song', songId: c.id, transpose: 2 }, null);

    const order = async () => (await listSetlistItems(db, sl.id)).map((i) => i.label ?? i.songId);
    expect(await order()).toEqual([c.id, a.id, 'Intervalo', b.id]);

    await moveSetlistItem(db, ic.id, 3);
    expect(await order()).toEqual([a.id, 'Intervalo', b.id, c.id]);
    await moveSetlistItem(db, ib.id, 0);
    expect(await order()).toEqual([b.id, a.id, 'Intervalo', c.id]);

    await removeSetlistItem(db, ia.id);
    expect(await order()).toEqual([b.id, 'Intervalo', c.id]);
  });

  it('apagar repertório não apaga as músicas', async () => {
    const sl = await saveSetlist(db, { name: 'Ensaio' });
    const s = await saveSong(db, { title: 'Fica' });
    await addSetlistItem(db, sl.id, { kind: 'song', songId: s.id });
    await deleteSetlist(db, sl.id);
    expect(await listSetlists(db)).toEqual([]);
    expect(await listSetlistItems(db, sl.id)).toEqual([]);
    expect(await getSong(db, s.id)).toBeDefined();
  });

  it('duplica com os itens e ordena por data', async () => {
    const sl = await saveSetlist(db, { name: 'Sábado', eventDate: '2026-12-05' });
    await saveSetlist(db, { name: 'Sem data' });
    await saveSetlist(db, { name: 'Antigo', eventDate: '2026-01-01' });
    const s = await saveSong(db, { title: 'X' });
    await addSetlistItem(db, sl.id, { kind: 'song', songId: s.id, transpose: -1 });
    const copy = (await duplicateSetlist(db, sl.id))!;
    expect(copy.name).toBe('Sábado (cópia)');
    expect((await listSetlistItems(db, copy.id))[0]?.transpose).toBe(-1);
    expect((await listSetlists(db)).map((x) => x.name)).toEqual([
      'Sábado',
      'Sábado (cópia)',
      'Antigo',
      'Sem data',
    ]);
  });
});

describe('configurações', () => {
  it('separa global e override do dispositivo', async () => {
    await saveSettings(db, { theme: 'dark' }, 'global');
    await saveSettings(db, { stage: { fontSize: 40 } }, 'device');
    await saveSettings(db, { theme: 'light' }, 'global');
    const rows = await getSettingsRows(db);
    expect(rows.global?.data).toEqual({ theme: 'light' });
    expect(rows.device?.data).toEqual({ stage: { fontSize: 40 } });
    expect(await db.userSettings.count()).toBe(2);
  });
});

describe('consultas reativas (liveQuery)', () => {
  it('ler configurações num banco novo não tenta gravar (ReadOnlyError)', async () => {
    const { liveQuery } = await import('dexie');
    const result = await new Promise<unknown>((resolve, reject) => {
      const sub = liveQuery(() => getSettingsRows(db)).subscribe({
        next: (v) => {
          sub.unsubscribe();
          resolve(v);
        },
        error: (e: unknown) => {
          sub.unsubscribe();
          reject(e);
        },
      });
    });
    expect(result).toEqual({});
  });

  it('configuração salva chega na consulta reativa (com conta e sem conta)', async () => {
    const { liveQuery } = await import('dexie');
    for (const comConta of [false, true]) {
      const base = new CifraDB(`teste-${uuidv7()}`);
      await getCurrentUserId(base);
      if (comConta) await base.meta.put({ key: 'userId', value: 'usuario-da-conta' });
      const seen: unknown[] = [];
      const sub = liveQuery(() => getSettingsRows(base)).subscribe({
        next: (v) => seen.push(v.global?.data.theme),
      });
      await new Promise((r) => setTimeout(r, 50));
      await saveSettings(base, { theme: 'dark' }, 'global');
      await new Promise((r) => setTimeout(r, 100));
      await saveSettings(base, { theme: 'light' }, 'global');
      await new Promise((r) => setTimeout(r, 100));
      sub.unsubscribe();
      expect(seen.at(-1)).toBe('light');
      expect(seen).toContain('dark');
      await base.delete();
    }
  });
});

describe('arquivos de sons', () => {
  const font = {
    id: 'f1',
    name: 'Pacote.sf2',
    size: 3,
    presets: [{ key: '0:0:0', name: 'Piano' }],
  };

  it('ficam só no aparelho e continuam depois de sair da conta', async () => {
    await saveSong(db, { title: 'Hino' });
    await saveSoundFont(db, font, new Uint8Array([1, 2, 3]).buffer);
    expect(await pendingCount(db)).toBe(1); // só a música vai para a fila
    await clearAccountData(db);
    expect(await db.songs.count()).toBe(0);
    expect(await listSoundFonts(db)).toEqual([font]);
    expect((await getSoundFontData(db, 'f1'))!.byteLength).toBe(3);

    await deleteSoundFont(db, 'f1');
    expect(await listSoundFonts(db)).toEqual([]);
    expect(await getSoundFontData(db, 'f1')).toBeNull();
  });
});

describe('partitura e playback', () => {
  it('música nova nasce sem partitura e guarda a que for salva', async () => {
    const s = await saveSong(db, { title: 'Hino' });
    expect(s.score).toBeNull();
    await saveSong(db, { id: s.id, score: '{"measures":[]}' });
    expect((await getSong(db, s.id))!.score).toBe('{"measures":[]}');
    const [m] = await db.outbox.toArray();
    expect(m!.data.score).toBe('{"measures":[]}');
  });

  it('o áudio fica só no aparelho e some junto com a música', async () => {
    const s = await saveSong(db, { title: 'Hino' });
    await savePlayback(db, {
      songId: s.id,
      name: 'hino.mp3',
      type: 'audio/mpeg',
      data: new TextEncoder().encode('abc').buffer,
    });
    expect((await getPlayback(db, s.id))!.name).toBe('hino.mp3');
    expect(await pendingCount(db)).toBe(1); // só a música vai para a fila
    await deleteSong(db, s.id);
    expect(await getPlayback(db, s.id)).toBeUndefined();
  });

  it('gravações de canto não entram na sincronização e não somem com a música', async () => {
    const s = await saveSong(db, { title: 'Dueto' });
    const line = { part: 'voz', voice: 0, pick: 'top' as const };
    const take = {
      id: 't1',
      songId: s.id,
      title: s.title,
      createdAt: '2026-12-26T10:00:00.000Z',
      kind: 'own' as const,
      passage: { bars: [{ measure: 0 }], line, other: null, semitones: 0, octave: 0, bpm: 80 },
      lineName: 'Voz',
      seconds: 3,
      lead: 0.5,
      size: 3,
    };
    await saveVocalTake(db, take, { data: new Uint8Array([1, 2, 3]).buffer });
    await saveVocalTake(
      db,
      { ...take, id: 't2', createdAt: '2026-12-27T10:00:00.000Z' },
      { data: new ArrayBuffer(3) },
    );
    expect(await pendingCount(db)).toBe(1); // só a música vai para a fila
    await deleteSong(db, s.id);
    expect((await listVocalTakes(db, s.id)).map((t) => t.id)).toEqual(['t2', 't1']);
    expect((await getVocalAudio(db, 't1'))!.data.byteLength).toBe(3);
    await deleteVocalTakes(db, ['t1']);
    expect(await getVocalAudio(db, 't1')).toBeUndefined();
    expect(await listVocalTakes(db)).toHaveLength(1);
  });
});
