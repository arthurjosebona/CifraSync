/**
 * Pôr uma música num repertório a entrega a todo o grupo. Por isso só vale para quem já a recebe:
 * saber o id da música de outra pessoa não pode bastar para ler a letra dela.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Row, SyncTableName } from './sync/tables.js';
import { createTestApi, type TestApi } from './test-utils.js';

type User = { token: string; userId: string };
type Data = Record<string, unknown> & { id: string };
type Change = { table: SyncTableName; data: Data; baseVersion?: number };
type Result = { status: string; reason?: string; row: Row | null };

let api: TestApi;
let owner: User;
let member: User;
let stranger: User;
/** Grupo do dono, com o membro. Tem um repertório fechado e um aberto, com uma música em cada. */
let band: Data;
let closed: Data;
let open: Data;
let closedSong: Data;
let openSong: Data;
let closedItem: Data;
/** Só do dono: não está em repertório nenhum. */
let secret: Data;

const id = () => crypto.randomUUID();
const base = () => ({
  id: id(),
  version: 0,
  deleted: false,
  updatedAt: new Date().toISOString(),
  updatedByDevice: 'd',
});

const song = (u: User, title = 'Música'): Data => ({
  ...base(),
  ownerId: u.userId,
  title,
  artist: '',
  key: 'G',
  capo: 0,
  transpose: 0,
  style: '',
  bpm: null,
  durationSec: null,
  scrollSpeed: null,
  content: `G\nletra de ${title}`,
  chordPrefs: {},
  notes: '',
});
const setlist = (u: User): Data => ({
  ...base(),
  ownerId: u.userId,
  name: 'Show',
  eventDate: null,
  notes: '',
});
const item = (setlistId: string, songId: string | null, extra = {}): Data => ({
  ...base(),
  setlistId,
  kind: 'song',
  songId,
  label: null,
  position: 'a0',
  transpose: null,
  note: '',
  ...extra,
});
const group = (u: User): Data => ({ ...base(), ownerId: u.userId, name: 'Banda' });
const participation = (g: Data, u: User, role: string, status = 'active'): Data => ({
  ...base(),
  groupId: g.id,
  userId: u.userId,
  role,
  status,
});
const share = (g: Data, s: Data, u: User, openEdit = false): Data => ({
  ...base(),
  groupId: g.id,
  setlistId: s.id,
  addedBy: u.userId,
  openEdit,
});

async function push(u: User, ...changes: Change[]): Promise<Result[]> {
  const r = await api.call('/sync/push', {
    token: u.token,
    body: {
      deviceId: 'd',
      mutations: changes.map(({ table, data, baseVersion = 0 }) => ({
        mid: id(),
        table,
        op: data.deleted ? 'delete' : 'upsert',
        rowId: data.id,
        baseVersion,
        data,
      })),
    },
  });
  expect(r.status).toBe(200);
  return r.json.results;
}

async function ok(u: User, ...changes: Change[]) {
  for (const r of await push(u, ...changes)) expect(r.status, r.reason).toBe('ok');
}

async function pulledSongs(u: User): Promise<string[]> {
  const r = await api.call('/sync/pull', { token: u.token });
  return ((r.json.changes.songs ?? []) as Row[]).map((s) => s.id);
}

/** Repertório da própria pessoa num grupo dela: o que ela puser aqui, o pull entrega. */
async function ownShared(u: User) {
  const g = group(u);
  const s = setlist(u);
  await ok(
    u,
    { table: 'groups', data: g },
    { table: 'groupMembers', data: participation(g, u, 'owner') },
    { table: 'setlists', data: s },
    { table: 'groupSetlists', data: share(g, s, u) },
  );
  return s;
}

beforeAll(async () => {
  api = await createTestApi();
  owner = await api.signUp('madono');
  member = await api.signUp('mamembro');
  stranger = await api.signUp('maestranho');

  band = group(owner);
  closed = setlist(owner);
  open = setlist(owner);
  closedSong = song(owner, 'Do repertório fechado');
  openSong = song(owner, 'Do repertório aberto');
  secret = song(owner, 'Só do dono');
  closedItem = item(closed.id, closedSong.id);
  const invite = participation(band, member, 'member', 'pending');
  await ok(
    owner,
    { table: 'groups', data: band },
    { table: 'groupMembers', data: participation(band, owner, 'owner') },
    { table: 'groupMembers', data: invite },
    ...[closedSong, openSong, secret].map((data) => ({ table: 'songs' as const, data })),
    { table: 'setlists', data: closed },
    { table: 'setlists', data: open },
    { table: 'setlistItems', data: closedItem },
    { table: 'setlistItems', data: item(open.id, openSong.id) },
    { table: 'groupSetlists', data: share(band, closed, owner) },
    { table: 'groupSetlists', data: share(band, open, owner, true) },
  );
  await ok(member, {
    table: 'groupMembers',
    data: { ...invite, status: 'active' },
    baseVersion: 1,
  });
}, 60_000);
afterAll(async () => {
  await api?.close();
});

describe('música alheia num repertório próprio', () => {
  it('item incluído depois de compartilhar: recusado, e a letra não chega', async () => {
    const mine = await ownShared(stranger);
    const [r] = await push(stranger, { table: 'setlistItems', data: item(mine.id, secret.id) });
    expect(r).toMatchObject({ status: 'rejected', reason: 'Sem permissão', row: null });
    expect(await pulledSongs(stranger)).not.toContain(secret.id);
  });

  it('item incluído antes de compartilhar: também', async () => {
    const g = group(stranger);
    const mine = setlist(stranger);
    await ok(
      stranger,
      { table: 'groups', data: g },
      { table: 'groupMembers', data: participation(g, stranger, 'owner') },
      { table: 'setlists', data: mine },
    );
    const [r] = await push(stranger, { table: 'setlistItems', data: item(mine.id, secret.id) });
    expect(r!.status).toBe('rejected');
    await ok(stranger, { table: 'groupSetlists', data: share(g, mine, stranger) });
    expect(await pulledSongs(stranger)).not.toContain(secret.id);
  });

  it('tudo no mesmo lote: também', async () => {
    const g = group(stranger);
    const mine = setlist(stranger);
    const results = await push(
      stranger,
      { table: 'groups', data: g },
      { table: 'groupMembers', data: participation(g, stranger, 'owner') },
      { table: 'setlists', data: mine },
      { table: 'groupSetlists', data: share(g, mine, stranger) },
      { table: 'setlistItems', data: item(mine.id, secret.id) },
    );
    expect(results.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'rejected']);
    expect(await pulledSongs(stranger)).not.toContain(secret.id);
  });

  it('trocar a música de um item que já existe: recusado, e o item fica como estava', async () => {
    const mine = await ownShared(stranger);
    const own = song(stranger);
    const it = item(mine.id, own.id);
    const moment = item(mine.id, null, { kind: 'moment', label: 'Intervalo' });
    await ok(
      stranger,
      { table: 'songs', data: own },
      { table: 'setlistItems', data: it },
      { table: 'setlistItems', data: moment },
    );
    for (const data of [it, moment]) {
      const [r] = await push(stranger, {
        table: 'setlistItems',
        data: { ...data, songId: secret.id },
        baseVersion: 1,
      });
      expect(r).toMatchObject({ status: 'rejected', row: { songId: data.songId, version: 1 } });
    }
    expect(await pulledSongs(stranger)).not.toContain(secret.id);
  });

  it('criar ou trocar o item já excluído e depois recuperá-lo não contorna a regra', async () => {
    const mine = await ownShared(stranger);
    const own = song(stranger);
    const created = item(mine.id, secret.id);
    const swapped = item(mine.id, own.id);
    await ok(
      stranger,
      { table: 'songs', data: own },
      { table: 'setlistItems', data: swapped },
      { table: 'setlistItems', data: { ...created, deleted: true } },
      {
        table: 'setlistItems',
        data: { ...swapped, songId: secret.id, deleted: true },
        baseVersion: 1,
      },
    );
    for (const [data, baseVersion] of [
      [created, 1],
      [{ ...swapped, songId: secret.id }, 2],
    ] as const) {
      const [r] = await push(stranger, { table: 'setlistItems', data, baseVersion });
      expect(r!.status).toBe('rejected');
    }
    expect(await pulledSongs(stranger)).not.toContain(secret.id);
  });

  it('um "momento" com música, ou um id que não existe, também é recusado', async () => {
    const mine = await ownShared(stranger);
    for (const data of [
      item(mine.id, secret.id, { kind: 'moment', label: 'Intervalo' }),
      item(mine.id, id()),
    ])
      expect((await push(stranger, { table: 'setlistItems', data }))[0]!.status).toBe('rejected');
  });

  it('nem o membro do grupo alcança a música que o dono não compartilhou', async () => {
    const mine = await ownShared(member);
    for (const setlistId of [mine.id, open.id]) {
      const [r] = await push(member, { table: 'setlistItems', data: item(setlistId, secret.id) });
      expect(r!.status).toBe('rejected');
    }
    expect(await pulledSongs(member)).not.toContain(secret.id);
  });

  it('sincronia e ritmo de música alheia são recusados', async () => {
    const rhythm = (rowId: string, scope: string): Data => ({
      ...base(),
      id: rowId,
      songId: secret.id,
      userId: stranger.userId,
      scope,
      active: true,
      styleId: 'abc',
      styleName: 'Guarânia',
      mixId: null,
      mix: {},
      part: 'A',
      autoFill: true,
    });
    const sync: Data = {
      ...base(),
      id: secret.id,
      songId: secret.id,
      userId: stranger.userId,
      fileName: 'base.mp3',
      fileHash: 'abc',
      points: [{ bar: 1, time: 1 }],
      bpm: 80,
    };
    const results = await push(
      stranger,
      { table: 'songSyncs', data: sync },
      { table: 'songRhythms', data: rhythm(secret.id, 'group') },
      { table: 'songRhythms', data: rhythm(id(), 'user') },
    );
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  });
});

describe('usos legítimos', () => {
  it('música própria, criada no mesmo lote do item', async () => {
    const mine = setlist(member);
    const own = song(member);
    await ok(
      member,
      { table: 'songs', data: own },
      { table: 'setlists', data: mine },
      { table: 'setlistItems', data: item(mine.id, own.id) },
    );
  });

  it('música própria já excluída: o item não se perde', async () => {
    const mine = setlist(member);
    const own = song(member);
    await ok(
      member,
      { table: 'songs', data: { ...own, deleted: true } },
      { table: 'setlists', data: mine },
      { table: 'setlistItems', data: item(mine.id, own.id) },
    );
  });

  it('música recebida num grupo entra no repertório próprio, mesmo de papel só leitura', async () => {
    const mine = setlist(member);
    await ok(
      member,
      { table: 'setlists', data: mine },
      { table: 'setlistItems', data: item(mine.id, closedSong.id) },
      { table: 'setlistItems', data: item(mine.id, openSong.id) },
    );
  });

  it('repertório aberto: o membro põe a própria música e troca a de um item', async () => {
    const own = song(member, 'Do membro');
    const it = item(open.id, own.id, { position: 'a1' });
    await ok(
      member,
      { table: 'songs', data: own },
      { table: 'setlistItems', data: it },
      { table: 'setlistItems', data: { ...it, songId: closedSong.id }, baseVersion: 1 },
      { table: 'setlistItems', data: { ...it, songId: own.id }, baseVersion: 2 },
    );
    // e o dono, que agora a recebe, também a usa em outra lista
    await ok(owner, { table: 'setlistItems', data: item(closed.id, own.id, { position: 'a1' }) });
  });

  it('tirar a música do grupo e pô-la de novo no mesmo lote', async () => {
    const own = song(owner, 'Vai e volta');
    const it = item(open.id, own.id, { position: 'a2' });
    await ok(owner, { table: 'songs', data: own }, { table: 'setlistItems', data: it });
    await ok(
      member,
      { table: 'setlistItems', data: { ...it, deleted: true }, baseVersion: 1 },
      { table: 'setlistItems', data: item(open.id, own.id, { position: 'a3' }) },
    );
  });

  it('item sem música, e a edição dele', async () => {
    const mine = setlist(member);
    const moment = item(mine.id, null, { kind: 'moment', label: 'Intervalo' });
    await ok(
      member,
      { table: 'setlists', data: mine },
      { table: 'setlistItems', data: moment },
      { table: 'setlistItems', data: { ...moment, label: 'Oração' }, baseVersion: 1 },
    );
  });

  it('quem perdeu o acesso ainda edita e exclui o item que já tinha, mas não o recupera', async () => {
    const guest = await api.signUp('maconvidado');
    const seat = participation(band, guest, 'member', 'pending');
    await ok(owner, { table: 'groupMembers', data: seat });
    await ok(guest, { table: 'groupMembers', data: { ...seat, status: 'active' }, baseVersion: 1 });
    const mine = setlist(guest);
    const it = item(mine.id, closedSong.id);
    await ok(guest, { table: 'setlists', data: mine }, { table: 'setlistItems', data: it });
    await ok(guest, { table: 'groupMembers', data: { ...seat, deleted: true }, baseVersion: 2 });

    const edited = { ...it, position: 'a5', transpose: 2, note: 'mais lento' };
    await ok(guest, { table: 'setlistItems', data: edited, baseVersion: 1 });
    await ok(guest, { table: 'setlistItems', data: { ...edited, deleted: true }, baseVersion: 2 });
    const [r] = await push(guest, { table: 'setlistItems', data: edited, baseVersion: 3 });
    expect(r).toMatchObject({ status: 'rejected', row: { deleted: true } });
  });

  it('item de uma música que não existe mais continua editável', async () => {
    const other = await api.signUp('mavaiembora');
    const seat = participation(band, other, 'member', 'pending');
    await ok(owner, { table: 'groupMembers', data: seat });
    await ok(other, { table: 'groupMembers', data: { ...seat, status: 'active' }, baseVersion: 1 });
    const theirs = song(other);
    const it = item(open.id, theirs.id, { position: 'a9' });
    await ok(other, { table: 'songs', data: theirs }, { table: 'setlistItems', data: it });
    const gone = await api.call('/account', { method: 'DELETE', token: other.token });
    expect(gone.status).toBe(200);
    await ok(owner, { table: 'setlistItems', data: { ...it, note: 'pular' }, baseVersion: 1 });
  });
});
