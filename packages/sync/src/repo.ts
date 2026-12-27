/**
 * Leitura e escrita no banco local. Toda escrita grava o registro e enfileira a mutação
 * na MESMA transação — nunca fica dado salvo sem ir para a fila (PLAN, concorrência).
 */
import type {
  Group,
  GroupMember,
  GroupRole,
  GroupSetlist,
  Profile,
  ExtraRhythm,
  RhythmMix,
  Setlist,
  SetlistItem,
  Song,
  SongRhythm,
  SongSync,
  SyncColumns,
  UserSettings,
} from '@cifrasync/shared';
import Dexie from 'dexie';
import { generateKeyBetween } from 'fractional-indexing';

import type {
  CifraDB,
  LocalSong,
  Mutation,
  Playback,
  VocalAudio,
  VocalTake,
  SoundFont,
  StyleFile,
  SyncedTable,
} from './db';
import { uuidv7 } from './ids';
import { matchesQuery, songWords, tokens } from './search';

// ---------------------------------------------------------------------------
// Identidade do dispositivo e do usuário local
// ---------------------------------------------------------------------------

async function metaGet<T>(db: CifraDB, key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function getDeviceId(db: CifraDB): Promise<string> {
  const existing = await metaGet<string>(db, 'deviceId');
  if (existing) return existing;
  const id = uuidv7();
  await db.meta.put({ key: 'deviceId', value: id });
  return id;
}

/**
 * Id do dono dos dados. Sem login, é um id local; ao entrar numa conta, o motor de sync
 * troca pelo id do usuário (T49).
 */
export async function getCurrentUserId(db: CifraDB): Promise<string> {
  const user = await metaGet<string>(db, 'userId');
  if (user) return user;
  const local = await metaGet<string>(db, 'localUserId');
  if (local) return local;
  const id = uuidv7();
  await db.meta.put({ key: 'localUserId', value: id });
  return id;
}

/**
 * Id do dono dos dados sem criar nada (seguro dentro de liveQuery). Uma leitura só, para o
 * Dexie continuar observando as consultas feitas depois dela.
 */
export async function peekCurrentUserId(db: CifraDB): Promise<string | undefined> {
  const [user, local] = await db.meta.bulkGet(['userId', 'localUserId']);
  return (user?.value ?? local?.value) as string | undefined;
}

/**
 * Garante que o id do aparelho e o do usuário local existem. Chamado na inicialização do app,
 * fora de consultas reativas (que são somente leitura).
 */
export async function ensureIdentity(db: CifraDB): Promise<{ deviceId: string; userId: string }> {
  return { deviceId: await getDeviceId(db), userId: await getCurrentUserId(db) };
}

// ---------------------------------------------------------------------------
// Escrita com fila de mutações
// ---------------------------------------------------------------------------

export type SyncRow = SyncColumns & Record<string, unknown>;

/** Remove campos que só existem localmente antes de enviar ao servidor. */
function toWire(row: SyncRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) if (!k.startsWith('_') && k !== 'seq') out[k] = v;
  return out;
}

/**
 * Enfileira a mutação. Se já existe uma pendente (não em envio) para o mesmo registro,
 * substitui os dados por estes — o servidor recebe só o estado final.
 */
export async function enqueue(
  db: CifraDB,
  table: SyncedTable,
  op: Mutation['op'],
  row: SyncRow,
  /** Como o registro estava antes desta edição, para juntar com a edição de outra pessoa. */
  before?: SyncRow,
) {
  const pending = await db.outbox
    .where('[table+rowId]')
    .equals([table, row.id])
    .filter((m) => !m.inFlight)
    .first();
  const data = toWire(row);
  if (pending) {
    await db.outbox.update(pending.localSeq!, { op, data, createdAt: new Date().toISOString() });
    return;
  }
  await db.outbox.add({
    mid: uuidv7(),
    table,
    op,
    rowId: row.id,
    baseVersion: row.version,
    data,
    createdAt: new Date().toISOString(),
    inFlight: false,
    ...(before ? { base: toWire(before) } : {}),
  });
}

export async function stamp<T extends SyncColumns>(db: CifraDB, row: T): Promise<T> {
  return { ...row, updatedAt: new Date().toISOString(), updatedByDevice: await getDeviceId(db) };
}

export function newSyncColumns(id = uuidv7()): Omit<SyncColumns, 'updatedByDevice'> {
  return { id, version: 0, seq: null, deleted: false, updatedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------------------
// Músicas
// ---------------------------------------------------------------------------

export type SongInput = Partial<Omit<Song, keyof SyncColumns | 'ownerId'>> & { id?: string };

export async function saveSong(db: CifraDB, input: SongInput): Promise<Song> {
  return db.transaction('rw', db.songs, db.outbox, db.meta, async () => {
    const existing = input.id ? await db.songs.get(input.id) : undefined;
    const base: Song = existing ?? {
      ...newSyncColumns(input.id),
      updatedByDevice: '',
      ownerId: await getCurrentUserId(db),
      title: 'Sem título',
      artist: '',
      key: null,
      capo: 0,
      transpose: 0,
      style: '',
      bpm: null,
      durationSec: null,
      scrollSpeed: null,
      content: '',
      chordPrefs: {},
      score: null,
      notes: '',
    };
    const { id: _id, ...fields } = input;
    const merged = await stamp(db, { ...stripLocal(base), ...fields } as Song);
    const local: LocalSong = { ...merged, _words: songWords(merged) };
    await db.songs.put(local);
    await enqueue(
      db,
      'songs',
      'upsert',
      merged as unknown as SyncRow,
      existing && (stripLocal(existing) as unknown as SyncRow),
    );
    return merged;
  });
}

function stripLocal(s: LocalSong | Song): Song {
  const { _words: _w, ...rest } = s as LocalSong;
  return rest;
}

export async function deleteSong(db: CifraDB, id: string): Promise<void> {
  const tables = [db.songs, db.playbacks, db.songSyncs, db.songRhythms, db.outbox, db.meta];
  await db.transaction('rw', tables, async () => {
    const s = await db.songs.get(id);
    if (!s || s.deleted) return;
    await db.playbacks.delete(id);
    await db.songSyncs.delete(id);
    await db.songRhythms.where('songId').equals(id).delete();
    const row = await stamp(db, { ...stripLocal(s), deleted: true });
    await db.songs.put({ ...row, _words: [] });
    await enqueue(db, 'songs', 'delete', row as unknown as SyncRow);
  });
}

export async function getSong(db: CifraDB, id: string): Promise<Song | undefined> {
  const s = await db.songs.get(id);
  return s && !s.deleted ? stripLocal(s) : undefined;
}

export interface SongFilter {
  query?: string;
  artist?: string;
  key?: string;
  style?: string;
}

/** Biblioteca: músicas não excluídas, filtradas e ordenadas por título. */
export async function listSongs(db: CifraDB, filter: SongFilter = {}): Promise<Song[]> {
  const terms = filter.query ? tokens(filter.query) : [];
  const first = terms.length ? terms.reduce((a, b) => (b.length > a.length ? b : a)) : '';
  const collection = first
    ? db.songs.where('_words').startsWith(first).distinct()
    : db.songs.toCollection();
  const rows = await collection
    .filter(
      (s) =>
        !s.deleted &&
        (!terms.length || matchesQuery(s._words, filter.query!)) &&
        (!filter.artist || s.artist === filter.artist) &&
        (!filter.key || s.key === filter.key) &&
        (!filter.style || s.style === filter.style),
    )
    .toArray();
  return rows
    .map(stripLocal)
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' }));
}

// ---------------------------------------------------------------------------
// Playback (só neste aparelho)
// ---------------------------------------------------------------------------

export async function getPlayback(db: CifraDB, songId: string): Promise<Playback | undefined> {
  return db.playbacks.get(songId);
}

export async function savePlayback(db: CifraDB, playback: Playback): Promise<void> {
  await db.playbacks.put(playback);
}

export async function deletePlayback(db: CifraDB, songId: string): Promise<void> {
  await db.playbacks.delete(songId);
}

// ---------------------------------------------------------------------------
// Gravações de canto (só neste aparelho)
// ---------------------------------------------------------------------------

export async function saveVocalTake(
  db: CifraDB,
  take: VocalTake,
  audio: Omit<VocalAudio, 'id'>,
): Promise<void> {
  await db.transaction('rw', db.vocalTakes, db.vocalAudio, async () => {
    await db.vocalTakes.put(take);
    await db.vocalAudio.put({ ...audio, id: take.id });
  });
}

/** Da mais recente para a mais antiga; sem música, as de todas. */
export async function listVocalTakes(db: CifraDB, songId?: string): Promise<VocalTake[]> {
  const rows = await (songId === undefined
    ? db.vocalTakes.toArray()
    : db.vocalTakes.where('songId').equals(songId).toArray());
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getVocalAudio(db: CifraDB, id: string): Promise<VocalAudio | undefined> {
  return db.vocalAudio.get(id);
}

export async function deleteVocalTakes(db: CifraDB, ids: string[]): Promise<void> {
  await db.transaction('rw', db.vocalTakes, db.vocalAudio, async () => {
    await db.vocalTakes.bulkDelete(ids);
    await db.vocalAudio.bulkDelete(ids);
  });
}

// ---------------------------------------------------------------------------
// Sincronia do playback (vale para todos que têm a música)
// ---------------------------------------------------------------------------

export type SongSyncInput = Pick<SongSync, 'songId' | 'fileName' | 'fileHash' | 'points' | 'bpm'>;

export async function getSongSync(db: CifraDB, songId: string): Promise<SongSync | undefined> {
  return db.songSyncs.get(songId);
}

/** Troca a sincronia da música. Vale a última gravada, de qualquer membro. */
export async function saveSongSync(db: CifraDB, input: SongSyncInput): Promise<void> {
  await db.transaction('rw', db.songSyncs, db.outbox, db.meta, async () => {
    const existing = await db.songSyncs.get(input.songId);
    const row = await stamp(db, {
      ...(existing ?? { ...newSyncColumns(input.songId), updatedByDevice: '' }),
      ...input,
      userId: await getCurrentUserId(db),
      deleted: false,
    } satisfies SongSync);
    await db.songSyncs.put(row);
    await enqueue(db, 'songSyncs', 'upsert', row as unknown as SyncRow);
  });
}

// ---------------------------------------------------------------------------
// Acompanhamento por ritmo
// ---------------------------------------------------------------------------

export type SongRhythmInput = Pick<
  SongRhythm,
  'styleId' | 'styleName' | 'mixId' | 'mix' | 'part' | 'autoFill' | 'extras'
>;

export interface SongRhythms {
  group: SongRhythm | null;
  /** O individual de quem usa este aparelho. */
  own: SongRhythm | null;
}

export async function getSongRhythms(
  db: CifraDB,
  songId: string,
  userId: string | undefined,
): Promise<SongRhythms> {
  const rows = (await db.songRhythms.where('songId').equals(songId).toArray()).filter(
    (r) => !r.deleted,
  );
  const own = rows
    .filter((r) => r.scope === 'user' && r.userId === userId)
    // criado em dois aparelhos sem internet: vale o mexido por último
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { group: rows.find((r) => r.scope === 'group') ?? null, own: own[0] ?? null };
}

/** Grava o acompanhamento do grupo ou o individual (que passa a ser o usado). */
export async function saveSongRhythm(
  db: CifraDB,
  songId: string,
  scope: SongRhythm['scope'],
  input: SongRhythmInput,
): Promise<void> {
  await db.transaction('rw', db.songRhythms, db.outbox, db.meta, async () => {
    const userId = await getCurrentUserId(db);
    const existing =
      scope === 'group'
        ? await db.songRhythms.get(songId)
        : (await getSongRhythms(db, songId, userId)).own;
    const row = await stamp(db, {
      ...(existing ?? {
        ...newSyncColumns(scope === 'group' ? songId : undefined),
        updatedByDevice: '',
      }),
      ...input,
      songId,
      scope,
      userId,
      active: true,
      deleted: false,
    } satisfies SongRhythm);
    await db.songRhythms.put(row);
    await enqueue(db, 'songRhythms', 'upsert', row as unknown as SyncRow);
  });
}

/** Grava um dos ritmos que entram no meio da música, sem mexer nos outros. */
export async function saveExtraRhythm(
  db: CifraDB,
  id: string,
  slot: number,
  extra: ExtraRhythm,
): Promise<void> {
  await db.transaction('rw', db.songRhythms, db.outbox, db.meta, async () => {
    const existing = await db.songRhythms.get(id);
    if (!existing || existing.deleted) return;
    const row = await stamp(db, {
      ...existing,
      extras: { ...existing.extras, [slot]: extra },
      userId: await getCurrentUserId(db),
    });
    await db.songRhythms.put(row);
    await enqueue(db, 'songRhythms', 'upsert', row as unknown as SyncRow);
  });
}

/** Escolhe entre o individual e o do grupo, sem perder nenhum dos dois. */
export async function setOwnRhythmActive(
  db: CifraDB,
  songId: string,
  active: boolean,
): Promise<void> {
  await db.transaction('rw', db.songRhythms, db.outbox, db.meta, async () => {
    const { own } = await getSongRhythms(db, songId, await getCurrentUserId(db));
    if (!own || own.active === active) return;
    const row = await stamp(db, { ...own, active });
    await db.songRhythms.put(row);
    await enqueue(db, 'songRhythms', 'upsert', row as unknown as SyncRow);
  });
}

export async function deleteSongRhythm(db: CifraDB, id: string): Promise<void> {
  await db.transaction('rw', db.songRhythms, db.outbox, db.meta, async () => {
    const existing = await db.songRhythms.get(id);
    if (!existing || existing.deleted) return;
    const row = await stamp(db, {
      ...existing,
      deleted: true,
      // no do grupo, o autor é quem mexeu por último
      userId: await getCurrentUserId(db),
    });
    await db.songRhythms.put(row);
    await enqueue(db, 'songRhythms', 'delete', row as unknown as SyncRow);
  });
}

export type RhythmMixInput = Pick<
  RhythmMix,
  'styleId' | 'styleName' | 'name' | 'channels' | 'groupId'
> & { id?: string };

export async function listRhythmMixes(db: CifraDB): Promise<RhythmMix[]> {
  const rows = await db.rhythmMixes.filter((m) => !m.deleted).toArray();
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export async function saveRhythmMix(db: CifraDB, input: RhythmMixInput): Promise<RhythmMix> {
  return db.transaction('rw', db.rhythmMixes, db.outbox, db.meta, async () => {
    const { id, ...fields } = input;
    const existing = id ? await db.rhythmMixes.get(id) : undefined;
    const row = await stamp(db, {
      ...(existing ?? {
        ...newSyncColumns(id),
        updatedByDevice: '',
        userId: await getCurrentUserId(db),
      }),
      ...fields,
      deleted: false,
    } satisfies RhythmMix);
    await db.rhythmMixes.put(row);
    await enqueue(db, 'rhythmMixes', 'upsert', row as unknown as SyncRow);
    return row;
  });
}

export async function deleteRhythmMix(db: CifraDB, id: string): Promise<void> {
  await db.transaction('rw', db.rhythmMixes, db.outbox, db.meta, async () => {
    const existing = await db.rhythmMixes.get(id);
    if (!existing || existing.deleted) return;
    const row = await stamp(db, { ...existing, deleted: true });
    await db.rhythmMixes.put(row);
    await enqueue(db, 'rhythmMixes', 'delete', row as unknown as SyncRow);
  });
}

// ---------------------------------------------------------------------------
// Arquivos de ritmo (só neste aparelho)
// ---------------------------------------------------------------------------

export async function listStyleFiles(db: CifraDB): Promise<StyleFile[]> {
  const rows = await db.styles.toArray();
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export async function saveStyleFiles(db: CifraDB, files: StyleFile[]): Promise<void> {
  await db.styles.bulkPut(files);
}

export async function deleteStyleFile(db: CifraDB, id: string): Promise<void> {
  await db.styles.delete(id);
}

// ---------------------------------------------------------------------------
// Arquivos de sons (só neste aparelho)
// ---------------------------------------------------------------------------

export async function listSoundFonts(db: CifraDB): Promise<SoundFont[]> {
  const rows = await db.soundfonts.toArray();
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

export async function getSoundFontData(db: CifraDB, id: string): Promise<ArrayBuffer | null> {
  return (await db.soundfontData.get(id))?.data ?? null;
}

export async function saveSoundFont(
  db: CifraDB,
  font: SoundFont,
  data: ArrayBuffer,
): Promise<void> {
  await db.transaction('rw', db.soundfonts, db.soundfontData, async () => {
    await db.soundfontData.put({ id: font.id, data });
    await db.soundfonts.put(font);
  });
}

export async function deleteSoundFont(db: CifraDB, id: string): Promise<void> {
  await db.transaction('rw', db.soundfonts, db.soundfontData, async () => {
    await db.soundfonts.delete(id);
    await db.soundfontData.delete(id);
  });
}

// ---------------------------------------------------------------------------
// Repertórios
// ---------------------------------------------------------------------------

export type SetlistInput = Partial<Omit<Setlist, keyof SyncColumns | 'ownerId'>> & { id?: string };

export async function saveSetlist(db: CifraDB, input: SetlistInput): Promise<Setlist> {
  return db.transaction('rw', db.setlists, db.outbox, db.meta, async () => {
    const existing = input.id ? await db.setlists.get(input.id) : undefined;
    const base: Setlist = existing ?? {
      ...newSyncColumns(input.id),
      updatedByDevice: '',
      ownerId: await getCurrentUserId(db),
      name: 'Novo repertório',
      eventDate: null,
      notes: '',
    };
    const { id: _id, ...fields } = input;
    const row = await stamp(db, { ...base, ...fields });
    await db.setlists.put(row);
    await enqueue(db, 'setlists', 'upsert', row as unknown as SyncRow);
    return row;
  });
}

/** Exclui o repertório e seus itens. As músicas continuam na biblioteca. */
export async function deleteSetlist(db: CifraDB, id: string): Promise<void> {
  await db.transaction('rw', db.setlists, db.setlistItems, db.outbox, db.meta, async () => {
    const s = await db.setlists.get(id);
    if (!s || s.deleted) return;
    const row = await stamp(db, { ...s, deleted: true });
    await db.setlists.put(row);
    await enqueue(db, 'setlists', 'delete', row as unknown as SyncRow);
    const items = await db.setlistItems.where('setlistId').equals(id).toArray();
    for (const it of items.filter((i) => !i.deleted)) {
      const r = await stamp(db, { ...it, deleted: true });
      await db.setlistItems.put(r);
      await enqueue(db, 'setlistItems', 'delete', r as unknown as SyncRow);
    }
  });
}

export async function listSetlists(db: CifraDB): Promise<Setlist[]> {
  const rows = await db.setlists.filter((s) => !s.deleted).toArray();
  return rows.sort((a, b) => {
    // com data primeiro (mais recente no topo), depois por nome
    if (a.eventDate && b.eventDate && a.eventDate !== b.eventDate)
      return b.eventDate.localeCompare(a.eventDate);
    if (a.eventDate !== b.eventDate) return a.eventDate ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
  });
}

/** Itens do repertório em ordem. */
export async function listSetlistItems(db: CifraDB, setlistId: string): Promise<SetlistItem[]> {
  const rows = await db.setlistItems
    .where('[setlistId+position]')
    .between([setlistId, Dexie.minKey], [setlistId, Dexie.maxKey])
    .toArray();
  return rows.filter((i) => !i.deleted);
}

export type NewItem =
  | { kind: 'song'; songId: string; transpose?: number | null; note?: string }
  | { kind: 'moment'; label: string };

/**
 * Insere um item. Sem `after`, vai para o fim; com `after = null`, para o início;
 * com o id de um item, logo depois dele.
 */
export async function addSetlistItem(
  db: CifraDB,
  setlistId: string,
  item: NewItem,
  after?: string | null,
): Promise<SetlistItem> {
  return db.transaction('rw', db.setlistItems, db.outbox, db.meta, async () => {
    const items = await listSetlistItems(db, setlistId);
    let prev: string | null;
    let next: string | null;
    if (after === undefined) {
      prev = items.at(-1)?.position ?? null;
      next = null;
    } else if (after === null) {
      prev = null;
      next = items[0]?.position ?? null;
    } else {
      const idx = items.findIndex((i) => i.id === after);
      prev = items[idx]?.position ?? null;
      next = items[idx + 1]?.position ?? null;
    }
    const row = await stamp(db, {
      ...newSyncColumns(),
      updatedByDevice: '',
      setlistId,
      kind: item.kind,
      songId: item.kind === 'song' ? item.songId : null,
      label: item.kind === 'moment' ? item.label : null,
      position: generateKeyBetween(prev, next),
      transpose: item.kind === 'song' ? (item.transpose ?? null) : null,
      note: item.kind === 'song' ? (item.note ?? '') : '',
      addedBy: await getCurrentUserId(db),
    } satisfies SetlistItem);
    await db.setlistItems.put(row);
    await enqueue(db, 'setlistItems', 'upsert', row as unknown as SyncRow);
    return row;
  });
}

export async function updateSetlistItem(
  db: CifraDB,
  id: string,
  patch: Partial<Pick<SetlistItem, 'transpose' | 'note' | 'label'>>,
): Promise<void> {
  await db.transaction('rw', db.setlistItems, db.outbox, db.meta, async () => {
    const it = await db.setlistItems.get(id);
    if (!it || it.deleted) return;
    const row = await stamp(db, { ...it, ...patch });
    await db.setlistItems.put(row);
    await enqueue(db, 'setlistItems', 'upsert', row as unknown as SyncRow);
  });
}

/**
 * Move um item para a posição `toIndex` da lista atual. Gera UMA escrita (só o item movido),
 * então dois membros reordenando ao mesmo tempo não se atropelam.
 */
export async function moveSetlistItem(db: CifraDB, id: string, toIndex: number): Promise<void> {
  await db.transaction('rw', db.setlistItems, db.outbox, db.meta, async () => {
    const it = await db.setlistItems.get(id);
    if (!it || it.deleted) return;
    const others = (await listSetlistItems(db, it.setlistId)).filter((i) => i.id !== id);
    const clamped = Math.max(0, Math.min(toIndex, others.length));
    const prev = others[clamped - 1]?.position ?? null;
    const next = others[clamped]?.position ?? null;
    const row = await stamp(db, { ...it, position: generateKeyBetween(prev, next) });
    await db.setlistItems.put(row);
    await enqueue(db, 'setlistItems', 'upsert', row as unknown as SyncRow);
  });
}

export async function removeSetlistItem(db: CifraDB, id: string): Promise<void> {
  await db.transaction('rw', db.setlistItems, db.outbox, db.meta, async () => {
    const it = await db.setlistItems.get(id);
    if (!it || it.deleted) return;
    const row = await stamp(db, { ...it, deleted: true });
    await db.setlistItems.put(row);
    await enqueue(db, 'setlistItems', 'delete', row as unknown as SyncRow);
  });
}

/** Duplica um repertório com todos os itens (nova lista independente). */
export async function duplicateSetlist(db: CifraDB, id: string): Promise<Setlist | undefined> {
  const src = await db.setlists.get(id);
  if (!src || src.deleted) return undefined;
  const copy = await saveSetlist(db, {
    name: `${src.name} (cópia)`,
    eventDate: src.eventDate,
    notes: src.notes,
  });
  for (const it of await listSetlistItems(db, id)) {
    await addSetlistItem(
      db,
      copy.id,
      it.kind === 'song'
        ? { kind: 'song', songId: it.songId!, transpose: it.transpose, note: it.note }
        : { kind: 'moment', label: it.label ?? '' },
    );
  }
  return copy;
}

// ---------------------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------------------

/** Lê a configuração global e o override deste dispositivo (os dados ainda sem padrões). */
export async function getSettingsRows(
  db: CifraDB,
): Promise<{ global?: UserSettings; device?: UserSettings }> {
  // Só leitura: roda dentro de consultas reativas (liveQuery), que não podem gravar.
  // Todas as leituras começam juntas: depois de vários `await` encadeados o Dexie deixa de
  // observar as leituras seguintes, e a tela não via a configuração recém-salva.
  const [userRow, localRow, deviceRow, rows] = await Promise.all([
    db.meta.get('userId'),
    db.meta.get('localUserId'),
    db.meta.get('deviceId'),
    db.userSettings.toArray(),
  ]);
  const userId = (userRow?.value ?? localRow?.value) as string | undefined;
  const deviceId = deviceRow?.value as string | undefined;
  if (!userId) return {};
  const mine = rows.filter((r) => r.userId === userId && !r.deleted);
  return {
    global: mine.find((r) => r.deviceId === null),
    device: mine.find((r) => r.deviceId === deviceId),
  };
}

/**
 * Grava configurações globais (`scope: 'global'`) ou só deste dispositivo.
 * `data` pode ser uma função que recebe o que está salvo: leitura e gravação acontecem na
 * mesma transação, então duas alterações seguidas não se sobrescrevem.
 */
export async function saveSettings(
  db: CifraDB,
  data: Record<string, unknown> | ((current: Record<string, unknown>) => Record<string, unknown>),
  scope: 'global' | 'device',
): Promise<UserSettings> {
  return db.transaction('rw', db.userSettings, db.outbox, db.meta, async () => {
    const userId = await getCurrentUserId(db);
    const deviceId = scope === 'device' ? await getDeviceId(db) : null;
    const { global, device } = await getSettingsRows(db);
    const existing = scope === 'device' ? device : global;
    const row = await stamp(db, {
      ...(existing ?? { ...newSyncColumns(), updatedByDevice: '', userId, deviceId }),
      data: typeof data === 'function' ? data(existing?.data ?? {}) : data,
    } satisfies UserSettings);
    await db.userSettings.put(row);
    await enqueue(db, 'userSettings', 'upsert', row as unknown as SyncRow);
    return row;
  });
}

/** Quantas mutações aguardam envio (indicador de sync). */
export async function pendingCount(db: CifraDB): Promise<number> {
  return db.outbox.count();
}

// ---------------------------------------------------------------------------
// Grupos (bandas)
// ---------------------------------------------------------------------------

/** Cria o grupo e a participação do dono (papel owner). */
export async function createGroup(db: CifraDB, name: string): Promise<Group> {
  return db.transaction('rw', db.groups, db.groupMembers, db.outbox, db.meta, async () => {
    const userId = await getCurrentUserId(db);
    const group = await stamp(db, {
      ...newSyncColumns(),
      updatedByDevice: '',
      ownerId: userId,
      name: name.trim() || 'Minha banda',
    } satisfies Group);
    await db.groups.put(group);
    await enqueue(db, 'groups', 'upsert', group as unknown as SyncRow);
    const member = await stamp(db, {
      ...newSyncColumns(),
      updatedByDevice: '',
      groupId: group.id,
      userId,
      role: 'owner',
      status: 'active',
      homeTone: null,
    } satisfies GroupMember);
    await db.groupMembers.put(member);
    await enqueue(db, 'groupMembers', 'upsert', member as unknown as SyncRow);
    return group;
  });
}

export async function renameGroup(db: CifraDB, groupId: string, name: string): Promise<void> {
  await db.transaction('rw', db.groups, db.outbox, db.meta, async () => {
    const g = await db.groups.get(groupId);
    if (!g || g.deleted) return;
    const row = await stamp(db, { ...g, name: name.trim() || g.name });
    await db.groups.put(row);
    await enqueue(db, 'groups', 'upsert', row as unknown as SyncRow);
  });
}

/** Convida um usuário (fica pendente até ele aceitar). */
export async function inviteMember(
  db: CifraDB,
  groupId: string,
  profile: Profile,
  role: GroupRole = 'member',
): Promise<GroupMember> {
  return db.transaction('rw', db.groupMembers, db.profiles, db.outbox, db.meta, async () => {
    await db.profiles.put(profile);
    const existing = await db.groupMembers
      .where('[groupId+userId]')
      .equals([groupId, profile.id])
      .first();
    const row = await stamp(db, {
      ...(existing ?? { ...newSyncColumns(), updatedByDevice: '' }),
      groupId,
      userId: profile.id,
      role,
      status: existing && !existing.deleted ? existing.status : 'pending',
      deleted: false,
      homeTone: existing?.homeTone ?? null,
    } satisfies GroupMember);
    await db.groupMembers.put(row);
    await enqueue(db, 'groupMembers', 'upsert', row as unknown as SyncRow);
    return row;
  });
}

async function updateMember(
  db: CifraDB,
  memberId: string,
  patch: Partial<GroupMember>,
  op: Mutation['op'] = 'upsert',
) {
  await db.transaction('rw', db.groupMembers, db.outbox, db.meta, async () => {
    const m = await db.groupMembers.get(memberId);
    if (!m) return;
    const row = await stamp(db, { ...m, ...patch });
    await db.groupMembers.put(row);
    await enqueue(db, 'groupMembers', op, row as unknown as SyncRow);
  });
}

export const setMemberRole = (db: CifraDB, memberId: string, role: GroupRole) =>
  updateMember(db, memberId, { role });
export const removeMember = (db: CifraDB, memberId: string) =>
  updateMember(db, memberId, { deleted: true }, 'delete');
/** Mostra (ou deixa de mostrar, com null) o meu tom de casa a este grupo. */
export const setMemberHomeTone = (db: CifraDB, memberId: string, homeTone: number | null) =>
  updateMember(db, memberId, { homeTone });
export const acceptInvite = (db: CifraDB, memberId: string) =>
  updateMember(db, memberId, { status: 'active' });
/** Recusar um convite ou sair do grupo. */
export const leaveGroup = (db: CifraDB, memberId: string) =>
  updateMember(db, memberId, { deleted: true }, 'delete');

/** Compartilha um repertório meu com o grupo. `openEdit`: todos editam também as músicas dele. */
export async function shareSetlist(
  db: CifraDB,
  groupId: string,
  setlistId: string,
  openEdit = false,
): Promise<void> {
  await db.transaction('rw', db.groupSetlists, db.outbox, db.meta, async () => {
    const userId = await getCurrentUserId(db);
    const existing = await db.groupSetlists
      .where('groupId')
      .equals(groupId)
      .filter((g) => g.setlistId === setlistId)
      .first();
    const row = await stamp(db, {
      ...(existing ?? { ...newSyncColumns(), updatedByDevice: '' }),
      groupId,
      setlistId,
      addedBy: userId,
      openEdit,
      deleted: false,
    } satisfies GroupSetlist);
    await db.groupSetlists.put(row);
    await enqueue(db, 'groupSetlists', 'upsert', row as unknown as SyncRow);
  });
}

/** Abre (ou fecha) um repertório que eu compartilhei para todos do grupo editarem. */
export async function setSetlistOpen(
  db: CifraDB,
  groupSetlistId: string,
  openEdit: boolean,
): Promise<void> {
  await db.transaction('rw', db.groupSetlists, db.outbox, db.meta, async () => {
    const gs = await db.groupSetlists.get(groupSetlistId);
    if (!gs || gs.deleted || !!gs.openEdit === openEdit) return;
    const row = await stamp(db, { ...gs, openEdit });
    await db.groupSetlists.put(row);
    await enqueue(db, 'groupSetlists', 'upsert', row as unknown as SyncRow);
  });
}

export async function unshareSetlist(db: CifraDB, groupSetlistId: string): Promise<void> {
  await db.transaction('rw', db.groupSetlists, db.outbox, db.meta, async () => {
    const gs = await db.groupSetlists.get(groupSetlistId);
    if (!gs || gs.deleted) return;
    const row = await stamp(db, { ...gs, deleted: true });
    await db.groupSetlists.put(row);
    await enqueue(db, 'groupSetlists', 'delete', row as unknown as SyncRow);
  });
}

/** Copia uma música recebida de um grupo para a minha biblioteca (cópia editável). */
export async function copySongToLibrary(db: CifraDB, songId: string): Promise<Song | undefined> {
  const s = await getSong(db, songId);
  if (!s) return undefined;
  const {
    id: _id,
    ownerId: _o,
    version: _v,
    seq: _s,
    deleted: _d,
    updatedAt: _u,
    updatedByDevice: _b,
    ...fields
  } = s;
  const copy = await saveSong(db, fields);
  const sync = await getSongSync(db, songId);
  if (sync) {
    const { fileName, fileHash, points, bpm } = sync;
    await saveSongSync(db, { songId: copy.id, fileName, fileHash, points, bpm });
  }
  const { group, own } = await getSongRhythms(db, songId, await getCurrentUserId(db));
  const rhythm = own?.active ? own : group;
  if (rhythm) {
    const { styleId, styleName, mixId, mix, part, autoFill, extras } = rhythm;
    await saveSongRhythm(db, copy.id, 'group', {
      styleId,
      styleName,
      mixId,
      mix,
      part,
      autoFill,
      ...(extras ? { extras } : {}),
    });
  }
  return copy;
}
