/**
 * Dois aparelhos (dois bancos locais + motores de sync) contra a API real sobre PGlite.
 */
import 'fake-indexeddb/auto';

import {
  addListeningEvent,
  listListeningDays,
  acceptInvite,
  adoptLocalData,
  CifraDB,
  clearTraining,
  createGroup,
  deleteSong,
  getSong,
  getTrainingProfile,
  inviteMember,
  listSongs,
  listTrainingSessions,
  saveSong,
  saveTrainingProfile,
  saveTrainingSession,
  setMemberHomeTone,
  SyncEngine,
  updateTrainingSession,
  uuidv7,
  type TrainingAttempt,
  type TrainingSession,
  type Transport,
} from '@cifrasync/sync';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApi, type TestApi } from './test-utils.js';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
}, 60_000);
afterAll(async () => {
  await api?.close();
});

function transportFor(token: string): Transport {
  return {
    async push(body) {
      const r = await api.call('/sync/push', { token, body });
      if (r.status !== 200) throw new Error(`push ${r.status}`);
      return r.json;
    },
    async pull(cursors) {
      const r = await api.call(
        `/sync/pull?cursors=${encodeURIComponent(JSON.stringify(cursors))}`,
        {
          token,
        },
      );
      if (r.status !== 200) throw new Error(`pull ${r.status}`);
      return r.json;
    },
  };
}

async function device(token: string, userId: string) {
  const db = new CifraDB(`aparelho-${uuidv7()}`);
  await adoptLocalData(db, userId);
  return { db, engine: new SyncEngine(db, transportFor(token)) };
}

describe('sync entre aparelhos', () => {
  it('edição offline no aparelho A aparece no B depois de sincronizar', async () => {
    const { token, userId } = await api.signUp('aparelhos1');
    const a = await device(token, userId);
    const b = await device(token, userId);

    const s = await saveSong(a.db, { title: 'Feita no A', content: 'G\nla la' });
    expect(await a.db.outbox.count()).toBe(1);
    await a.engine.sync();
    expect(await a.db.outbox.count()).toBe(0);
    expect((await a.db.songs.get(s.id))?.version).toBe(1);

    await b.engine.sync();
    expect((await listSongs(b.db)).map((x) => x.title)).toEqual(['Feita no A']);
    expect(b.engine.getState().status).toBe('idle');
  });

  it('conflito de letra gera cópia nos dois aparelhos, sem perda', async () => {
    const { token, userId } = await api.signUp('aparelhos2');
    const a = await device(token, userId);
    const b = await device(token, userId);
    const s = await saveSong(a.db, { title: 'Disputada', content: 'G\noriginal' });
    await a.engine.sync();
    await b.engine.sync();

    // ambos editam offline a partir da mesma versão
    await saveSong(a.db, { id: s.id, content: 'G\nversão A' });
    await saveSong(b.db, { id: s.id, content: 'G\nversão B' });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();

    for (const d of [a, b]) {
      const songs = await listSongs(d.db);
      expect(songs.map((x) => x.content).sort()).toEqual(['G\nversão A', 'G\nversão B']);
      expect(songs.some((x) => x.title === 'Disputada (conflito)')).toBe(true);
    }
  });

  it('exclusão propaga para o outro aparelho', async () => {
    const { token, userId } = await api.signUp('aparelhos3');
    const a = await device(token, userId);
    const b = await device(token, userId);
    const s = await saveSong(a.db, { title: 'Some' });
    await a.engine.sync();
    await b.engine.sync();
    expect(await getSong(b.db, s.id)).toBeDefined();
    await deleteSong(b.db, s.id);
    await b.engine.sync();
    await a.engine.sync();
    expect(await getSong(a.db, s.id)).toBeUndefined();
  });

  it('dados criados antes do login passam para a conta', async () => {
    const db = new CifraDB(`aparelho-${uuidv7()}`);
    const s = await saveSong(db, { title: 'Sem conta ainda' });
    const { token, userId } = await api.signUp('aparelhos4');
    await adoptLocalData(db, userId);
    const engine = new SyncEngine(db, transportFor(token));
    await engine.sync();
    expect(engine.getState().status).toBe('idle');
    expect((await db.songs.get(s.id))?.ownerId).toBe(userId);
    const other = await device(token, userId);
    await other.engine.sync();
    expect((await listSongs(other.db)).map((x) => x.title)).toEqual(['Sem conta ainda']);
  });

  it('sem login, o motor não tenta sincronizar', async () => {
    const db = new CifraDB(`aparelho-${uuidv7()}`);
    const engine = new SyncEngine(db, transportFor('x'));
    await saveSong(db, { title: 'Local' });
    await engine.sync();
    expect(engine.getState()).toMatchObject({ status: 'signed-out', pending: 1 });
  });

  it('partituras sincronizam, mesmo quando não cabem num envio só', async () => {
    const { token, userId } = await api.signUp('partituras');
    const a = await device(token, userId);
    const b = await device(token, userId);
    // 9 × 290 mil caracteres passam do limite de um lote e de uma página
    const score = 'x'.repeat(290_000);
    for (let i = 0; i < 9; i++) await saveSong(a.db, { title: `Hino ${i}`, score });
    await a.engine.sync();
    expect(a.engine.getState()).toMatchObject({ status: 'idle', pending: 0 });
    await b.engine.sync();
    const songs = await listSongs(b.db);
    expect(songs).toHaveLength(9);
    expect(songs.every((s) => s.score === score)).toBe(true);
  });
});

describe('treino de canto', () => {
  const attempt = (id: string, at: string, judged: string | null = null): TrainingAttempt => ({
    id,
    at,
    block: 'novo',
    itemId: 'nota-limpa',
    shift: 0,
    bpm: 60,
    passed: true,
    right: 1,
    total: 1,
    notes: [],
    cause: null,
    tip: null,
    judged,
    revealed: false,
    voiceSeconds: 5,
  });
  const session = (id: string): TrainingSession => ({
    id,
    day: '2027-01-06',
    startedAt: '2027-01-06T12:00:00.000Z',
    content: '1',
    kind: 'curta',
    trackId: null,
    check: null,
    blocks: [],
    block: 0,
    bump: 0,
    technique: null,
    attempts: [],
    extras: [],
  });

  it('a mesma sessão nos dois aparelhos junta as tentativas, e a dor não some', async () => {
    const { token, userId } = await api.signUp('treino1');
    const a = await device(token, userId);
    const b = await device(token, userId);
    await saveTrainingSession(a.db, session('s1'));
    await a.engine.sync();
    await b.engine.sync();

    await updateTrainingSession(a.db, 's1', (s) => {
      s.attempts.push(attempt('t1', '1', 'certo'));
      s.painAt = '2027-01-06T12:10:00.000Z';
    });
    await updateTrainingSession(b.db, 's1', (s) => {
      s.attempts.push(attempt('t2', '2'));
      s.block = 3;
    });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    for (const d of [a, b]) {
      const [s] = await listTrainingSessions(d.db);
      expect(s!.attempts.map((t) => t.id)).toEqual(['t1', 't2']);
      expect(s).toMatchObject({ block: 3, painAt: '2027-01-06T12:10:00.000Z' });
      expect(await d.db.outbox.count()).toBe(0);
    }
  });

  it('escuta: respostas dos dois aparelhos se somam, inclusive as de antes de entrar', async () => {
    const { token, userId } = await api.signUp('escuta1');
    const said = { t: 'resposta', m: 'direcao', ok: true, r: 'sobe' } as const;
    const a = await device(token, userId);
    const localDb = new CifraDB(`aparelho-${uuidv7()}`);
    await addListeningEvent(localDb, '2027-01-06', said);
    await addListeningEvent(a.db, '2027-01-06', said);
    await a.engine.sync();
    await adoptLocalData(localDb, userId);
    const b = { db: localDb, engine: new SyncEngine(localDb, transportFor(token)) };
    await b.engine.sync();
    await a.engine.sync();
    // agora os dois mexem no mesmo registro, sem internet
    await addListeningEvent(a.db, '2027-01-06', said);
    await addListeningEvent(b.db, '2027-01-06', { t: 'teste', cents: 80 });
    for (const d of [a, b, a, b]) await d.engine.sync();
    for (const d of [a, b]) {
      const events = (await listListeningDays(d.db)).flatMap((x) => x.events);
      expect(events.map((e) => e.t).sort()).toEqual(['resposta', 'resposta', 'resposta', 'teste']);
      expect(await d.db.outbox.count()).toBe(0);
    }
    // não cria perfil de treino para quem só escuta
    expect(await getTrainingProfile(b.db)).toBeUndefined();

    // só a própria pessoa recebe
    const other = await api.signUp('escuta2');
    const c = await device(other.token, other.userId);
    await c.engine.sync();
    expect(await listListeningDays(c.db)).toEqual([]);
  });

  it('perfil: um por conta, junta campo a campo', async () => {
    const { token, userId } = await api.signUp('treino2');
    const a = await device(token, userId);
    // usou sem conta, com id local, e só depois entrou
    const localDb = new CifraDB(`aparelho-${uuidv7()}`);
    await saveTrainingProfile(localDb, { phrase: 'só aqui' });
    await saveTrainingProfile(a.db, { home: -4 });
    await a.engine.sync();
    await adoptLocalData(localDb, userId);
    const b = { db: localDb, engine: new SyncEngine(localDb, transportFor(token)) };
    await b.engine.sync();
    expect(await getTrainingProfile(b.db)).toMatchObject({ home: -4 });
    expect(await b.db.trainings.count()).toBe(1);

    await saveTrainingProfile(a.db, { home: -5 });
    await saveTrainingProfile(b.db, { warmup: 'labios' });
    await b.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    for (const d of [a, b])
      expect(await getTrainingProfile(d.db)).toMatchObject({ home: -5, warmup: 'labios' });
  });

  it('apagar limpa o outro aparelho e o servidor, mesmo com edição pendente', async () => {
    const { token, userId } = await api.signUp('treino3');
    const a = await device(token, userId);
    const b = await device(token, userId);
    await saveTrainingProfile(a.db, { phrase: 'segredo' });
    await saveTrainingSession(a.db, session('s1'));
    await a.engine.sync();
    await b.engine.sync();
    await updateTrainingSession(b.db, 's1', (s) => void s.extras.push('x'));
    await clearTraining(a.db);
    await a.engine.sync();
    await b.engine.sync();
    expect(await listTrainingSessions(b.db)).toEqual([]);
    expect(await getTrainingProfile(b.db)).toBeUndefined();
    const pull = await api.call('/sync/pull?cursors={}', { token });
    expect(pull.json.changes.trainings.map((t: { data: object }) => t.data)).toEqual([{}, {}]);
    // recomeçar depois de apagar
    await saveTrainingProfile(b.db, { phrase: 'nova' });
    await b.engine.sync();
    await a.engine.sync();
    expect(await getTrainingProfile(a.db)).toMatchObject({ phrase: 'nova' });
  });

  it('a apagada vence a edição que já tinha chegado ao servidor', async () => {
    const { token, userId } = await api.signUp('treino4');
    const a = await device(token, userId);
    const b = await device(token, userId);
    await saveTrainingSession(a.db, session('s1'));
    await a.engine.sync();
    await b.engine.sync();
    await updateTrainingSession(b.db, 's1', (s) => void s.extras.push('x'));
    await b.engine.sync();
    await clearTraining(a.db);
    await a.engine.sync();
    await b.engine.sync();
    expect(await listTrainingSessions(b.db)).toEqual([]);
  });

  it('ninguém lê nem grava o treino de outra pessoa', async () => {
    const one = await api.signUp('treino5');
    const two = await api.signUp('treino6');
    const a = await device(one.token, one.userId);
    await saveTrainingSession(a.db, session('s1'));
    const mine = (await a.db.trainings.toArray())[0]!;
    await a.engine.sync();
    const pull = await api.call('/sync/pull?cursors={}', { token: two.token });
    expect(pull.json.changes.trainings).toBeUndefined();
    for (const userId of [one.userId, two.userId]) {
      const r = await api.call('/sync/push', {
        token: two.token,
        body: {
          deviceId: 'x',
          mutations: [
            {
              mid: uuidv7(),
              table: 'trainings',
              op: 'upsert',
              rowId: mine.id,
              baseVersion: 1,
              data: { userId, kind: 'sessao', data: {} },
            },
          ],
        },
      });
      expect(r.json.results[0].status).toBe('rejected');
      // nem a recusa pode entregar o conteúdo
      expect(JSON.stringify(r.json)).not.toContain('startedAt');
    }
  });

  it('o grupo vê o tom de casa de quem mostrou, e só a pessoa muda o seu', async () => {
    const one = await api.signUp('treino7');
    const two = await api.signUp('treino8');
    const a = await device(one.token, one.userId);
    const b = await device(two.token, two.userId);
    const group = await createGroup(a.db, 'Dupla');
    const invite = await inviteMember(a.db, group.id, {
      id: two.userId,
      username: 'treino8',
      name: 'Dois',
    });
    await a.engine.sync();
    await b.engine.sync();
    await acceptInvite(b.db, invite.id);
    await setMemberHomeTone(b.db, invite.id, -5);
    await b.engine.sync();
    await a.engine.sync();
    expect((await a.db.groupMembers.get(invite.id))!.homeTone).toBe(-5);
    await setMemberHomeTone(a.db, invite.id, 3);
    await a.engine.sync();
    expect((await a.db.groupMembers.get(invite.id))!.homeTone).toBe(-5);
  });
});
