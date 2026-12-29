/**
 * Migration 0009: os itens de antes de o servidor guardar quem pôs a música no repertório voltam a
 * dizer isso, para o colega poder editá-la com "Todos editam" ligado.
 */
import { readFileSync } from 'node:fs';

import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';

import {
  groupMembers,
  groups,
  groupSetlists,
  setlistItems,
  setlists,
  songs,
  userSettings,
} from './db/schema.js';
import { createTestApi, type TestApi } from './test-utils.js';

const MIGRATION = readFileSync(
  new URL('../drizzle/0009_autoria_dos_itens_antigos.sql', import.meta.url),
  'utf8',
);
const BEFORE = '2026-12-23T18:00:00Z';
const AFTER = '2026-12-27T18:00:00Z';

type User = { token: string; userId: string };
let api: TestApi;
let me: User;
let friend: User;
const id = () => crypto.randomUUID();
const setlistId = id();

beforeAll(async () => {
  api = await createTestApi();
  me = await api.signUp('autoriaeu');
  friend = await api.signUp('autoriaamigo');
  const groupId = id();
  await api.db.insert(groups).values({ id: groupId, ownerId: me.userId, name: 'Banda' });
  await api.db.insert(groupMembers).values([
    { id: id(), groupId, userId: me.userId, role: 'owner', status: 'active' },
    { id: id(), groupId, userId: friend.userId, role: 'editor', status: 'active' },
  ]);
  await api.db.insert(setlists).values({ id: setlistId, ownerId: me.userId, name: 'Todas' });
  await api.db
    .insert(groupSetlists)
    .values({ id: id(), groupId, setlistId, addedBy: me.userId, openEdit: true });
}, 60_000);
afterAll(async () => {
  await api?.close();
});

async function song(owner: User, device: string, updatedAt = BEFORE) {
  const [row] = await api.db
    .insert(songs)
    .values({
      id: id(),
      ownerId: owner.userId,
      title: 'Milonga',
      updatedByDevice: device,
      updatedAt,
    })
    .returning();
  return row!;
}

async function item(songId: string, device: string, extra: { version?: number } = {}) {
  const [row] = await api.db
    .insert(setlistItems)
    .values({
      id: id(),
      setlistId,
      kind: 'song',
      songId,
      position: 'a0',
      updatedByDevice: device,
      ...extra,
    })
    .returning();
  return row!;
}

const migrate = () => api.db.execute(sql.raw(MIGRATION));
const addedBy = async (itemId: string) =>
  (await api.db.select().from(setlistItems).where(eq(setlistItems.id, itemId)))[0]!.addedBy;

async function edit(u: User, row: Awaited<ReturnType<typeof song>>) {
  const r = await api.call('/sync/push', {
    token: u.token,
    body: {
      deviceId: 'edicao',
      mutations: [
        {
          mid: id(),
          table: 'songs',
          op: 'upsert',
          rowId: row.id,
          baseVersion: row.version,
          data: { ...row, title: 'Milonga para as missões' },
        },
      ],
    },
  });
  return r.json.results[0].status as string;
}

it('música que o amigo pôs no meu repertório antes da 0007 passa a abrir para edição', async () => {
  const s = await song(friend, 'celular-do-amigo');
  const i = await item(s.id, 'celular-do-amigo');
  expect(await edit(me, s)).toBe('rejected');

  const pulled = await api.call('/sync/pull', { token: me.token });
  await migrate();
  expect(await addedBy(i.id)).toBe(friend.userId);
  // o aparelho que já tinha sincronizado recebe o item corrigido
  const cursors = encodeURIComponent(JSON.stringify(pulled.json.cursors));
  const next = await api.call(`/sync/pull?cursors=${cursors}`, {
    token: me.token,
  });
  expect(next.json.changes.setlistItems).toMatchObject([{ id: i.id, addedBy: friend.userId }]);
  expect(await edit(me, s)).toBe('ok');
});

it('fica como está o item que não prova ter sido posto pelo dono da música', async () => {
  // posto por mim
  await song(me, 'meu-pc');
  const byMe = await song(friend, 'pc-do-amigo');
  const byMeItem = await item(byMe.id, 'meu-pc');
  // aparelho usado pelas duas contas
  const both = await song(friend, 'tablet');
  await api.db
    .insert(userSettings)
    .values({ id: id(), userId: me.userId, updatedByDevice: 'tablet' });
  const bothItem = await item(both.id, 'tablet');
  // alterado depois: o aparelho guardado já não é o de quem criou
  const movedItem = await item(byMe.id, 'pc-do-amigo', { version: 2 });
  // música gravada depois da edição em grupo: pode ter sido por um colega
  const late = await song(friend, 'outro-pc-meu', AFTER);
  const lateItem = await item(late.id, 'outro-pc-meu');

  await migrate();
  for (const i of [byMeItem, bothItem, movedItem, lateItem]) expect(await addedBy(i.id)).toBeNull();
  expect(await edit(me, byMe)).toBe('rejected');
});
