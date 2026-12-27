import 'fake-indexeddb/auto';

import Dexie from 'dexie';
import { expect, it } from 'vitest';

import { CifraDB } from './db';
import { getTrainingProfile, listTrainingRecords, listTrainingSessions } from './training';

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
