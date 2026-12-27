/**
 * Mutação recusada: a versão do servidor só volta para quem já a receberia pelo pull. Quem é de fora
 * recebe `row: null`, mesmo sabendo o id; o membro do grupo recebe a linha, senão o aparelho dele
 * apagaria o registro.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { appliedMutations } from './db/schema.js';
import { SYNC_TABLE_NAMES, type Row, type SyncTableName } from './sync/tables.js';
import { createTestApi, type TestApi } from './test-utils.js';

type User = { token: string; userId: string };
type Data = Record<string, unknown> & { id: string };

let api: TestApi;
let owner: User;
let member: User;
let guest: User;
let removed: User;
let stranger: User;
/** Um registro de cada tabela, todos do dono e no grupo (menos o treino e as configurações, que são só dele). */
let rows: Record<SyncTableName, Data>;
let personalRhythm: Data;
let personalMix: Data;
let privateSong: Data;

const id = () => crypto.randomUUID();
const base = () => ({
  id: id(),
  version: 0,
  deleted: false,
  updatedAt: new Date().toISOString(),
  updatedByDevice: 'd',
});

async function send(u: User, table: SyncTableName, data: Data, baseVersion = 0, mid = id()) {
  const r = await api.call('/sync/push', {
    token: u.token,
    body: {
      deviceId: 'd',
      mutations: [{ mid, table, op: 'upsert', rowId: data.id, baseVersion, data }],
    },
  });
  expect(r.status).toBe(200);
  return r.json.results[0] as { status: string; reason?: string; row: Row | null };
}

async function ok(u: User, table: SyncTableName, data: Data, baseVersion = 0) {
  const r = await send(u, table, data, baseVersion);
  expect(r.status, `${table}: ${r.reason}`).toBe('ok');
  return data;
}

/** O que muda no registro para o servidor recusar por falta de permissão, até de um membro. */
const forbidden = (table: SyncTableName): Data =>
  // o mix do grupo qualquer membro edita; tirá-lo do grupo, não
  table === 'rhythmMixes' ? { ...rows[table], groupId: null } : rows[table];

const invalid: Record<SyncTableName, Record<string, unknown>> = {
  songs: { title: '' },
  setlists: { name: '' },
  setlistItems: { kind: 'x' },
  groups: { name: '' },
  groupMembers: { role: 'x' },
  groupSetlists: { openEdit: 'x' },
  songSyncs: { points: 'x' },
  songRhythms: { scope: 'x' },
  rhythmMixes: { name: '' },
  trainings: { kind: 'x' },
  userSettings: { data: 'x' },
};

async function pulled(u: User, table: SyncTableName, rowId: string) {
  const r = await api.call('/sync/pull', { token: u.token });
  return ((r.json.changes[table] ?? []) as Row[]).some((x) => x.id === rowId);
}

beforeAll(async () => {
  api = await createTestApi();
  owner = await api.signUp('recdono');
  member = await api.signUp('recmembro');
  guest = await api.signUp('recconvidado');
  removed = await api.signUp('recremovido');
  stranger = await api.signUp('recestranho');

  const song = (title: string) => ({
    ...base(),
    ownerId: owner.userId,
    title,
    artist: '',
    key: 'G',
    capo: 0,
    transpose: 0,
    style: '',
    bpm: null,
    durationSec: null,
    scrollSpeed: null,
    content: 'G\nletra',
    chordPrefs: {},
    notes: '',
  });
  const groups = await ok(owner, 'groups', { ...base(), ownerId: owner.userId, name: 'Banda' });
  const participation = (u: User, role: string, status: string) => ({
    ...base(),
    groupId: groups.id,
    userId: u.userId,
    role,
    status,
  });
  const groupMembers = await ok(owner, 'groupMembers', participation(owner, 'owner', 'active'));
  for (const u of [member, removed]) {
    const invite = await ok(owner, 'groupMembers', participation(u, 'member', 'pending'));
    await ok(u, 'groupMembers', { ...invite, status: 'active' }, 1);
    if (u === removed)
      await ok(owner, 'groupMembers', { ...invite, status: 'active', deleted: true }, 2);
  }
  await ok(owner, 'groupMembers', participation(guest, 'member', 'pending'));

  const songs = await ok(owner, 'songs', song('Da banda'));
  privateSong = await ok(owner, 'songs', song('Só do dono'));
  const setlists = await ok(owner, 'setlists', {
    ...base(),
    ownerId: owner.userId,
    name: 'Show',
    eventDate: null,
    notes: '',
  });
  const setlistItems = await ok(owner, 'setlistItems', {
    ...base(),
    setlistId: setlists.id,
    kind: 'song',
    songId: songs.id,
    label: null,
    position: 'a0',
    transpose: null,
    note: '',
  });
  const groupSetlists = await ok(owner, 'groupSetlists', {
    ...base(),
    groupId: groups.id,
    setlistId: setlists.id,
    addedBy: owner.userId,
    openEdit: false,
  });
  const songSyncs = await ok(owner, 'songSyncs', {
    ...base(),
    id: songs.id,
    songId: songs.id,
    userId: owner.userId,
    fileName: 'base.mp3',
    fileHash: 'abc',
    points: [{ bar: 1, time: 1 }],
    bpm: 80,
  });
  const rhythm = (rowId: string, scope: string) => ({
    ...base(),
    id: rowId,
    songId: songs.id,
    userId: owner.userId,
    scope,
    active: true,
    styleId: 'abc',
    styleName: 'Guarânia',
    mixId: null,
    mix: {},
    part: 'A',
    autoFill: true,
  });
  const songRhythms = await ok(owner, 'songRhythms', rhythm(songs.id, 'group'));
  personalRhythm = await ok(owner, 'songRhythms', rhythm(id(), 'user'));
  const mix = (groupId: string | null) => ({
    ...base(),
    userId: owner.userId,
    groupId,
    styleId: 'abc',
    styleName: 'Guarânia',
    name: 'Só bateria',
    channels: {},
  });
  const rhythmMixes = await ok(owner, 'rhythmMixes', mix(groups.id));
  personalMix = await ok(owner, 'rhythmMixes', mix(null));
  const trainings = await ok(owner, 'trainings', {
    ...base(),
    userId: owner.userId,
    kind: 'sessao',
    data: {},
  });
  const userSettings = await ok(owner, 'userSettings', {
    ...base(),
    userId: owner.userId,
    deviceId: null,
    data: {},
  });
  rows = {
    songs,
    setlists,
    setlistItems,
    groups,
    groupMembers,
    groupSetlists,
    songSyncs,
    songRhythms,
    rhythmMixes,
    trainings,
    userSettings,
  };
}, 60_000);
afterAll(async () => {
  await api?.close();
});

describe.each(SYNC_TABLE_NAMES)('recusa em %s', (table) => {
  const attempts = () => [
    ['Sem permissão', forbidden(table)] as const,
    ['Dados inválidos', { ...rows[table], ...invalid[table] }] as const,
  ];

  it('quem é de fora ou foi removido do grupo recebe null, também no reenvio', async () => {
    for (const u of [stranger, removed]) {
      expect(await pulled(u, table, rows[table].id)).toBe(false);
      for (const [reason, data] of attempts()) {
        const mid = id();
        const r = await send(u, table, data, 1, mid);
        expect(r).toMatchObject({ status: 'rejected', row: null });
        expect(r.reason).toContain(reason);
        const [saved] = await api.db
          .select()
          .from(appliedMutations)
          .where(eq(appliedMutations.mid, mid));
        expect(saved!.result).toMatchObject({ status: 'rejected', row: null });
        expect((await send(u, table, data, 1, mid)).row).toBeNull();
      }
    }
  });

  it('membro e convidado recebem a linha exatamente quando o pull a entrega', async () => {
    for (const u of [member, guest]) {
      const visible = await pulled(u, table, rows[table].id);
      // o membro vê tudo do grupo; o treino e as configurações do dono, não. O convidado só vê o grupo
      expect(visible).toBe(
        u === member ? !['trainings', 'userSettings'].includes(table) : table === 'groups',
      );
      for (const [reason, data] of attempts()) {
        const r = await send(u, table, data, 1);
        expect(r.status).toBe('rejected');
        expect(r.reason).toContain(reason);
        if (visible) expect(r.row).toMatchObject({ id: rows[table].id, version: 1 });
        else expect(r.row).toBeNull();
      }
    }
  });

  it('o dono recebe a versão do servidor', async () => {
    const r = await send(owner, table, { ...rows[table], ...invalid[table] }, 1);
    expect(r).toMatchObject({ status: 'rejected', row: { id: rows[table].id, version: 1 } });
  });
});

describe('recusa: casos à parte', () => {
  it('o que é individual do dono não volta nem para o membro do grupo', async () => {
    for (const [table, data] of [
      ['songs', privateSong],
      ['songRhythms', personalRhythm],
      ['rhythmMixes', personalMix],
    ] as const) {
      const r = await send(member, table, data, 1);
      expect(r, table).toMatchObject({ status: 'rejected', row: null });
    }
  });

  it('o convidado recebe o próprio convite', async () => {
    const pull = await api.call('/sync/pull', { token: guest.token });
    const invite = pull.json.changes.groupMembers[0] as Data;
    const r = await send(guest, 'groupMembers', { ...invite, role: 'owner' }, 1);
    expect(r).toMatchObject({ status: 'rejected', row: { id: invite.id, status: 'pending' } });
  });

  it('reenvio de recusa guardada antes da correção não entrega a linha a quem é de fora', async () => {
    const result = (mid: string) => ({
      mid,
      status: 'rejected',
      reason: 'Sem permissão',
      row: { ...rows.songs, version: 1 },
    });
    const [a, b] = [id(), id()];
    await api.db.insert(appliedMutations).values([
      { mid: a, userId: stranger.userId, result: result(a) },
      { mid: b, userId: member.userId, result: result(b) },
    ]);
    expect((await send(stranger, 'songs', rows.songs, 1, a)).row).toBeNull();
    expect((await send(member, 'songs', rows.songs, 1, b)).row).toMatchObject({
      id: rows.songs.id,
    });
  });

  it('música excluída pelo dono: o membro recebe a exclusão', async () => {
    await ok(owner, 'songs', { ...rows.songs, deleted: true }, 1);
    expect(await pulled(member, 'songs', rows.songs.id)).toBe(true);
    const r = await send(member, 'songs', rows.songs, 1);
    expect(r).toMatchObject({ status: 'rejected', row: { deleted: true } });
    expect((await send(stranger, 'songs', rows.songs, 1)).row).toBeNull();
  });
});
