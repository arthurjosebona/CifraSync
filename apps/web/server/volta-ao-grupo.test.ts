/**
 * Participação encerrada (saiu, recusou o convite ou foi removido): só um novo convite de quem
 * administra o grupo a reativa, e a pessoa ainda precisa aceitá-lo.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Row } from './sync/tables.js';
import { createTestApi, type TestApi } from './test-utils.js';

type User = { token: string; userId: string };
type Data = Record<string, unknown> & { id: string };

let api: TestApi;
let owner: User;
let member: User;
let group: Data;
let ownerSeat: Data;
/** Participação do membro, como está no servidor. */
let seat: Data & { version: number };

const id = () => crypto.randomUUID();
const base = () => ({
  id: id(),
  version: 0,
  deleted: false,
  updatedAt: new Date().toISOString(),
  updatedByDevice: 'd',
});

async function push(u: User, table: string, data: Data, baseVersion = 0) {
  const r = await api.call('/sync/push', {
    token: u.token,
    body: {
      deviceId: 'd',
      mutations: [
        {
          mid: id(),
          table,
          op: data.deleted ? 'delete' : 'upsert',
          rowId: data.id,
          baseVersion,
          data,
        },
      ],
    },
  });
  expect(r.status).toBe(200);
  return r.json.results[0] as { status: string; reason?: string; row: Row | null };
}

/** Muda a participação do membro; `u` é quem envia. */
async function change(u: User, patch: Record<string, unknown>) {
  const r = await push(u, 'groupMembers', { ...seat, ...patch }, seat.version);
  if (r.status === 'ok') seat = r.row as typeof seat;
  return r;
}

async function ok(u: User, patch: Record<string, unknown>) {
  const r = await change(u, patch);
  expect(r.status, r.reason).toBe('ok');
}

/** O membro recebe o conteúdo do grupo? (o escopo do grupo só vem para quem está ativo) */
async function isIn(u: User) {
  const r = await api.call('/sync/pull', { token: u.token });
  return `group:${group.id}` in r.json.cursors;
}

beforeAll(async () => {
  api = await createTestApi();
  owner = await api.signUp('vgdono');
  member = await api.signUp('vgmembro');
}, 60_000);
afterAll(async () => {
  await api?.close();
});

beforeEach(async () => {
  group = { ...base(), ownerId: owner.userId, name: 'Banda' };
  expect((await push(owner, 'groups', group)).status).toBe('ok');
  const participation = (u: User, role: string, status: string) => ({
    ...base(),
    groupId: group.id,
    userId: u.userId,
    role,
    status,
  });
  // o dono cria a própria participação
  ownerSeat = participation(owner, 'owner', 'active');
  expect((await push(owner, 'groupMembers', ownerSeat)).status).toBe('ok');
  seat = participation(member, 'member', 'pending');
  await ok(owner, { status: 'pending' });
  // um grupo por teste: apaga o anterior do limite de grupos por pessoa
  return async () => {
    await push(owner, 'groups', { ...group, deleted: true }, 1);
  };
});

describe('volta ao grupo sem convite', () => {
  it('membro removido não se reativa', async () => {
    await ok(member, { status: 'active' });
    await ok(owner, { deleted: true });
    for (const patch of [
      { deleted: false },
      { deleted: false, status: 'pending' },
      { deleted: false, homeTone: 2 },
    ]) {
      expect(await change(member, patch)).toMatchObject({ status: 'rejected', row: null });
    }
    expect(await isIn(member)).toBe(false);
  });

  it('nem com uma participação nova', async () => {
    await ok(member, { status: 'active' });
    await ok(owner, { deleted: true });
    const again = { ...seat, id: id(), deleted: false };
    expect((await push(member, 'groupMembers', again)).status).toBe('rejected');
    expect(await isIn(member)).toBe(false);
  });

  it('quem saiu não volta sozinho', async () => {
    await ok(member, { status: 'active' });
    await ok(member, { deleted: true });
    expect((await change(member, { deleted: false })).status).toBe('rejected');
    expect(await isIn(member)).toBe(false);
  });

  it('convite cancelado ou recusado não pode mais ser aceito', async () => {
    for (const u of [owner, member]) {
      await ok(u, { deleted: true });
      expect((await change(member, { deleted: false, status: 'active' })).status).toBe('rejected');
      expect(await isIn(member)).toBe(false);
      await ok(owner, { deleted: false, status: 'pending' });
    }
  });

  it('troca de papel atrasada do dono não traz de volta quem saiu', async () => {
    await ok(member, { status: 'active' });
    const stale = seat;
    await ok(member, { deleted: true });
    const r = await push(owner, 'groupMembers', { ...stale, role: 'editor' }, stale.version);
    // recebe a linha: o aparelho do dono passa a mostrar que a pessoa saiu
    expect(r).toMatchObject({ status: 'rejected', row: { deleted: true } });
    expect(await isIn(member)).toBe(false);
  });
});

describe('usos legítimos', () => {
  it('aceitar o convite, mostrar o tom de casa e sair', async () => {
    expect(await isIn(member)).toBe(false);
    await ok(member, { status: 'active' });
    expect(await isIn(member)).toBe(true);
    await ok(member, { homeTone: 2 });
    await ok(member, { deleted: true });
    expect(await isIn(member)).toBe(false);
    // o segundo aparelho, atrasado, também sai
    await ok(member, { deleted: true });
  });

  it('recusar o convite', async () => {
    await ok(member, { deleted: true });
    expect(await isIn(member)).toBe(false);
  });

  it.each([
    ['sair', () => member],
    ['ser removido', () => owner],
  ])('convidado de novo depois de %s: volta quando aceita', async (_, who) => {
    await ok(member, { status: 'active' });
    await ok(who(), { deleted: true });
    await ok(owner, { deleted: false, status: 'pending', role: 'editor' });
    expect(await isIn(member)).toBe(false);
    await ok(member, { status: 'active' });
    expect(await isIn(member)).toBe(true);
  });

  it('o dono edita a própria participação e o papel de quem está no grupo', async () => {
    await ok(member, { status: 'active' });
    await ok(owner, { role: 'editor' });
    expect((await push(owner, 'groupMembers', { ...ownerSeat, homeTone: 1 }, 1)).status).toBe('ok');
  });
});
