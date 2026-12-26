/**
 * Resiliência do motor de sincronização com um servidor falso em memória.
 *
 * Cobre o que acontece no "dia do show": rede caindo no meio do envio, sessão expirada,
 * servidor fora do ar, várias abas/gatilhos disparando sync ao mesmo tempo e edições feitas
 * enquanto um envio está em andamento. Nada disso pode perder texto nem travar a fila.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CifraDB } from './db';
import {
  adoptLocalData,
  AuthError,
  clearAccountData,
  SyncEngine,
  type PullResponse,
  type PushResult,
  type Transport,
} from './engine';
import { uuidv7 } from './ids';
import { getSong, listSongs, pendingCount, saveSong } from './repo';

type Row = Record<string, unknown> & { id: string; version: number; seq: number };
type PushBody = Parameters<Transport['push']>[0];

/** Servidor mínimo: aceita tudo, numera seq, guarda por id e é idempotente por mid. */
function fakeServer() {
  let seq = 0;
  const rows = new Map<string, { table: string; row: Row }>();
  const applied = new Map<string, PushResult>();
  const pushes: PushBody[] = [];
  const pulls: Record<string, number>[] = [];

  const transport: Transport = {
    async push(body) {
      pushes.push(structuredClone(body));
      const results = body.mutations.map((m): PushResult => {
        const done = applied.get(m.mid);
        if (done) return done;
        const prev = rows.get(m.rowId)?.row;
        const row: Row = {
          ...(prev ?? {}),
          ...m.data,
          id: m.rowId,
          deleted: m.op === 'delete' ? true : Boolean(m.data.deleted),
          version: (prev?.version ?? 0) + 1,
          seq: ++seq,
        };
        rows.set(m.rowId, { table: m.table, row });
        const r: PushResult = { mid: m.mid, status: 'ok', row };
        applied.set(m.mid, r);
        return r;
      });
      return { results };
    },
    async pull(cursors) {
      pulls.push({ ...cursors });
      const since = cursors.me ?? 0;
      const changes: PullResponse['changes'] = {};
      let max = since;
      for (const { table, row } of rows.values()) {
        if (row.seq <= since) continue;
        (changes[table as keyof typeof changes] ??= []).push(row);
        max = Math.max(max, row.seq);
      }
      return { changes, profiles: [], cursors: { me: max }, hasMore: false, revokedScopes: [] };
    },
  };
  return { transport, rows, pushes, pulls, bumpSeq: () => ++seq };
}

/** Promessa controlada de fora: segura um envio "na rede" enquanto o teste age. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let db: CifraDB;
const USER = '0190c0de-0000-7000-8000-000000000001';

beforeEach(async () => {
  db = new CifraDB(`motor-${uuidv7()}`);
  await adoptLocalData(db, USER);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

describe('falhas de rede e de servidor', () => {
  it('queda de rede no envio: fica offline, fila intacta e reenvia depois', async () => {
    const server = fakeServer();
    let down = true;
    const engine = new SyncEngine(db, {
      push: (b) =>
        down ? Promise.reject(new TypeError('Failed to fetch')) : server.transport.push(b),
      pull: (c) => server.transport.pull(c),
    });
    const s = await saveSong(db, { title: 'Ave Maria', content: 'C\nAve Maria' });

    await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'offline', pending: 1 });
    const queued = await db.outbox.toArray();
    expect(queued).toHaveLength(1);
    expect(queued[0]!.inFlight).toBe(false); // não pode ficar preso como "em envio"

    down = false;
    await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'idle', pending: 0 });
    expect(server.rows.get(s.id)?.row.content).toBe('C\nAve Maria');
    expect((await db.songs.get(s.id))?.version).toBe(1);
  });

  it('queda de rede no recebimento: o envio já feito não se repete', async () => {
    const server = fakeServer();
    let pullDown = true;
    const engine = new SyncEngine(db, {
      push: (b) => server.transport.push(b),
      pull: (c) => (pullDown ? Promise.reject(new TypeError('Network')) : server.transport.pull(c)),
    });
    await saveSong(db, { title: 'Santo' });
    await engine.sync();
    expect(engine.getState().status).toBe('offline');
    expect(await pendingCount(db)).toBe(0);
    pullDown = false;
    await engine.sync();
    expect(server.pushes).toHaveLength(1);
    expect(engine.getState().status).toBe('idle');
  });

  it('servidor com erro (500): estado de erro com mensagem, fila preservada', async () => {
    const engine = new SyncEngine(db, {
      push: () => Promise.reject(new Error('Erro 500 do servidor')),
      pull: () => Promise.reject(new Error('não deveria chegar aqui')),
    });
    await saveSong(db, { title: 'Glória' });
    await engine.sync();
    expect(engine.getState()).toMatchObject({
      status: 'error',
      pending: 1,
      message: 'Erro 500 do servidor',
    });
    expect((await db.outbox.toArray())[0]!.inFlight).toBe(false);
  });

  it('sessão expirada: vira "signed-out" sem apagar nada do aparelho', async () => {
    const engine = new SyncEngine(db, {
      push: () => Promise.reject(new AuthError('Sessão expirada')),
      pull: () => Promise.reject(new AuthError('Sessão expirada')),
    });
    const s = await saveSong(db, { title: 'Cordeiro', content: 'G\nCordeiro de Deus' });
    await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'signed-out', pending: 1 });
    expect((await getSong(db, s.id))?.content).toBe('G\nCordeiro de Deus');
  });

  it('aparelho sem internet (navigator.onLine = false) nem tenta a rede', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const push = vi.fn();
    const pull = vi.fn();
    const engine = new SyncEngine(db, { push, pull });
    await saveSong(db, { title: 'Offline' });
    await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'offline', pending: 1 });
    expect(push).not.toHaveBeenCalled();
    expect(pull).not.toHaveBeenCalled();
  });

  it('dez quedas seguidas e depois volta: tudo chega uma vez só, na ordem', async () => {
    const server = fakeServer();
    let failures = 10;
    const engine = new SyncEngine(db, {
      push: (b) =>
        failures-- > 0 ? Promise.reject(new TypeError('flaky')) : server.transport.push(b),
      pull: (c) => server.transport.pull(c),
    });
    const titles = Array.from({ length: 25 }, (_, i) => `Canto ${String(i + 1).padStart(2, '0')}`);
    for (const t of titles) await saveSong(db, { title: t });
    for (let i = 0; i < 11; i++) await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'idle', pending: 0 });
    const sent = server.pushes.flatMap((p) => p.mutations.map((m) => m.data.title));
    expect(sent).toEqual(titles);
    expect(server.rows.size).toBe(25);
  });
});

describe('concorrência', () => {
  it('vários gatilhos ao mesmo tempo: nunca dois ciclos em paralelo', async () => {
    const server = fakeServer();
    let active = 0;
    let maxActive = 0;
    const gate = deferred();
    const engine = new SyncEngine(db, {
      async push(b) {
        active++;
        maxActive = Math.max(maxActive, active);
        await gate.promise;
        active--;
        return server.transport.push(b);
      },
      pull: (c) => server.transport.pull(c),
    });
    await saveSong(db, { title: 'Um' });
    const calls = Array.from({ length: 10 }, () => engine.sync());
    gate.resolve();
    await Promise.all(calls);
    expect(maxActive).toBe(1);
    // os 9 pedidos extras viram no máximo UM ciclo a mais
    expect(server.pulls.length).toBeLessThanOrEqual(2);
    expect(engine.getState().status).toBe('idle');
  });

  it('edição feita durante o envio não se perde e segue da versão do servidor', async () => {
    const server = fakeServer();
    const gate = deferred();
    let first = true;
    const engine = new SyncEngine(db, {
      async push(b) {
        if (first) {
          first = false;
          await gate.promise;
        }
        return server.transport.push(b);
      },
      pull: (c) => server.transport.pull(c),
    });
    const s = await saveSong(db, { title: 'Pai Nosso', content: 'D\nversão 1' });
    const running = engine.sync();
    // espera o lote ser marcado como "em envio"
    await vi.waitFor(async () => expect((await db.outbox.toArray())[0]?.inFlight).toBe(true));
    await saveSong(db, { id: s.id, content: 'D\nversão 2 (editada no ensaio)' });
    gate.resolve();
    await running;
    await engine.sync();

    expect((await getSong(db, s.id))?.content).toBe('D\nversão 2 (editada no ensaio)');
    expect(server.rows.get(s.id)?.row.content).toBe('D\nversão 2 (editada no ensaio)');
    const second = server.pushes[1]!.mutations[0]!;
    expect(second.baseVersion).toBe(1); // partiu da versão que o servidor devolveu
    expect(await pendingCount(db)).toBe(0);
  });

  it('recebimento não sobrescreve edição local ainda não enviada', async () => {
    const server = fakeServer();
    const engine = new SyncEngine(db, server.transport);
    const s = await saveSong(db, { title: 'Aleluia', content: 'A\noriginal' });
    await engine.sync();

    // outro aparelho mudou no servidor
    const row = server.rows.get(s.id)!.row;
    server.rows.set(s.id, {
      table: 'songs',
      row: { ...row, content: 'A\ndo outro aparelho', version: 2, seq: server.bumpSeq() },
    });
    // e aqui alguém editou offline, sem enviar ainda
    await saveSong(db, { id: s.id, content: 'A\nlocal' });
    const pendingBefore = (await db.outbox.toArray())[0]!;

    // só o pull (simula um pull que chega antes do push)
    await (engine as unknown as { pullAll(): Promise<void> }).pullAll();
    expect((await getSong(db, s.id))?.content).toBe('A\nlocal');
    const pendingAfter = (await db.outbox.toArray())[0]!;
    expect(pendingAfter.mid).toBe(pendingBefore.mid);
    // os dois mexeram na mesma linha: a edição segue partindo da versão antiga, para o servidor
    // perceber o conflito e guardar uma cópia em vez de apagar o texto do outro aparelho
    expect(pendingAfter.baseVersion).toBe(1);
  });
});

describe('respostas do servidor', () => {
  it('mutação rejeitada volta o registro para a versão do servidor', async () => {
    const s = await saveSong(db, { title: 'Original' });
    const serverRow = { ...(await db.songs.get(s.id))!, version: 3, seq: 9, title: 'Do servidor' };
    const engine = new SyncEngine(db, {
      push: async (b) => ({
        results: b.mutations.map((m) => ({
          mid: m.mid,
          status: 'rejected' as const,
          reason: 'Sem permissão',
          row: serverRow,
        })),
      }),
      pull: async () => ({
        changes: {},
        profiles: [],
        cursors: {},
        hasMore: false,
        revokedScopes: [],
      }),
    });
    await saveSong(db, { id: s.id, title: 'Tentativa' });
    await engine.sync();
    expect(await pendingCount(db)).toBe(0);
    expect((await getSong(db, s.id))?.title).toBe('Do servidor');
  });

  it('mutação rejeitada de registro novo remove a cópia local', async () => {
    const engine = new SyncEngine(db, {
      push: async (b) => ({
        results: b.mutations.map((m) => ({
          mid: m.mid,
          status: 'rejected' as const,
          reason: 'Dados inválidos',
          row: null,
        })),
      }),
      pull: async () => ({
        changes: {},
        profiles: [],
        cursors: {},
        hasMore: false,
        revokedScopes: [],
      }),
    });
    const s = await saveSong(db, { title: 'Inválida' });
    await engine.sync();
    expect(await db.songs.get(s.id)).toBeUndefined();
    expect(engine.getState().status).toBe('idle');
  });

  it('resultado ausente para uma mutação: ela continua na fila', async () => {
    const engine = new SyncEngine(db, {
      push: async () => ({ results: [] }),
      pull: async () => ({
        changes: {},
        profiles: [],
        cursors: {},
        hasMore: false,
        revokedScopes: [],
      }),
    });
    await saveSong(db, { title: 'Sem resposta' });
    // regressão: sem resultado o motor reenviava o mesmo lote para sempre (laço infinito)
    const outcome = await Promise.race([
      engine.sync().then(() => 'terminou'),
      new Promise((r) => setTimeout(() => r('travou'), 2000)),
    ]);
    expect(outcome).toBe('terminou');
    expect(engine.getState()).toMatchObject({ status: 'error', pending: 1 });
    // a mutação volta a poder receber edições novas (não fica presa "em envio")
    expect((await db.outbox.toArray())[0]!.inFlight).toBe(false);
  });

  it('recebimento paginado: segue pedindo enquanto hasMore e guarda os cursores', async () => {
    const pages = [1, 2, 3].map((p) => ({
      changes: {
        songs: [
          {
            id: uuidv7(),
            ownerId: USER,
            title: `Página ${p}`,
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
            notes: '',
            version: 1,
            seq: p * 100,
            deleted: false,
            updatedAt: new Date().toISOString(),
            updatedByDevice: 'x',
          },
        ],
      },
      profiles: [],
      cursors: { me: p * 100 },
      hasMore: p < 3,
      revokedScopes: [],
    }));
    const seen: Record<string, number>[] = [];
    const engine = new SyncEngine(db, {
      push: async () => ({ results: [] }),
      pull: async (c) => {
        seen.push(c);
        return pages[seen.length - 1]!;
      },
    });
    await engine.sync();
    expect(seen).toEqual([{}, { me: 100 }, { me: 200 }]);
    expect((await listSongs(db)).map((s) => s.title)).toEqual(['Página 1', 'Página 2', 'Página 3']);
    expect((await db.meta.get('cursors'))?.value).toEqual({ me: 300 });
  });
});

describe('troca de conta', () => {
  it('sair da conta limpa os dados mas mantém o id do aparelho', async () => {
    const before = (await db.meta.get('deviceId'))?.value;
    await saveSong(db, { title: 'Qualquer' });
    const deviceId = (await db.meta.get('deviceId'))!.value;
    expect(before === undefined || before === deviceId).toBe(true);
    await clearAccountData(db);
    expect(await db.songs.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
    expect((await db.meta.get('deviceId'))?.value).toBe(deviceId);
    expect(await db.meta.get('userId')).toBeUndefined();
  });
});
