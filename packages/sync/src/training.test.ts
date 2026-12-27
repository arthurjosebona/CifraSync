import 'fake-indexeddb/auto';

import Dexie from 'dexie';
import { expect, it } from 'vitest';

import { CifraDB } from './db';
import {
  getTrainingProfile,
  listTrainingRecords,
  listTrainingSessions,
  markPain,
  saveTrainingSession,
  undoPain,
  type TrainingSession,
} from './training';
import { mergeTrainingData } from './training-merge';

it('o treino guardado só no aparelho passa para a tabela que sincroniza, já na fila', async () => {
  const name = 'treino-antigo';
  const old = new Dexie(name);
  old.version(7).stores({
    outbox: '++localSeq, mid, [table+rowId]',
    meta: 'key',
    trainingProfile: 'id',
    trainingSessions: 'id, day',
    trainingRecords: 'id, kind',
  });
  const userId = '018f0000-0000-7000-8000-000000000001';
  await old.table('meta').bulkPut([
    { key: 'userId', value: userId },
    { key: 'cursors', value: { me: 50 } },
  ]);
  await old.table('trainingProfile').put({ id: 'eu', home: -4 });
  await old.table('trainingSessions').put({ id: 's1', day: '2027-01-06', startedAt: 'a' });
  await old.table('trainingRecords').put({ id: 'medida-x', kind: 'voz', createdAt: 'a' });
  old.close();

  const db = new CifraDB(name);
  expect(await getTrainingProfile(db)).toMatchObject({ home: -4 });
  expect((await listTrainingSessions(db)).map((s) => s.id)).toEqual(['s1']);
  expect((await listTrainingRecords(db)).map((r) => r.id)).toEqual(['medida-x']);
  expect(await db.outbox.count()).toBe(3);
  expect(await db.trainings.get(userId)).toMatchObject({ kind: 'perfil', userId });
  expect((await db.meta.get('cursors'))!.value).toEqual({ me: 0 });
  expect(db.tables.map((t) => t.name)).not.toContain('trainingSessions');
});

const session = (extra: Partial<TrainingSession> = {}): TrainingSession => ({
  id: 's1',
  day: '2027-01-06',
  startedAt: '2027-01-06T10:00:00.000Z',
  content: '1',
  kind: 'completa',
  trackId: null,
  check: null,
  blocks: [],
  block: 2,
  bump: 0,
  technique: null,
  attempts: [],
  extras: [],
  ...extra,
});

it('dor marcada sem querer: desfazer reabre a sessão no mesmo bloco', async () => {
  const db = new CifraDB('treino-dor');
  await db.meta.put({ key: 'userId', value: '018f0000-0000-7000-8000-000000000002' });
  await saveTrainingSession(db, session());
  await markPain(db, 's1');
  expect((await listTrainingSessions(db))[0]).toMatchObject({
    painAt: expect.any(String),
    endedAt: expect.any(String),
  });
  await undoPain(db, 's1');
  const [s] = await listTrainingSessions(db);
  expect(s).toMatchObject({ block: 2, painUndoneAt: expect.any(String) });
  expect(s).not.toHaveProperty('painAt');
  expect(s).not.toHaveProperty('endedAt');
});

it('juntar aparelhos: a dor desfeita não volta, e uma dor nova vale', () => {
  const at = (h: number) => `2027-01-06T${h}:00:00.000Z`;
  const hurt = session({ painAt: at(11), endedAt: at(11) });
  const undone = session({ painUndoneAt: at(12) });
  const merge = (base: TrainingSession, mine: TrainingSession, theirs: TrainingSession) =>
    mergeTrainingData('sessao', base as never, mine as never, theirs as never);
  for (const out of [merge(hurt, undone, hurt), merge(hurt, hurt, undone)]) {
    expect(out).toMatchObject({ painUndoneAt: at(12) });
    expect(out).not.toHaveProperty('painAt');
    expect(out).not.toHaveProperty('endedAt');
  }
  const again = session({ painAt: at(13), endedAt: at(13) });
  expect(merge(hurt, again, undone)).toMatchObject({ painAt: at(13), endedAt: at(13) });
  expect(merge(session(), session(), hurt)).toMatchObject({ painAt: at(11) });
});
