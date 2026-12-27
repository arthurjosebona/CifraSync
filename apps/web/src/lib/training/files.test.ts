import 'fake-indexeddb/auto';

import {
  CifraDB,
  clearAccountData,
  clearTraining,
  getTrainingProfile,
  listTrainingRecords,
  listTrainingSessions,
  saveTrainingProfile,
  saveTrainingSession,
  saveVocalTake,
  updateTrainingSession,
  type TrainingSession,
  type VocalTake,
} from '@cifrasync/sync';
import { expect, it, vi } from 'vitest';

vi.mock('../data', () => ({ db: null }));

const { mergeTraining } = await import('./files');
const { exportTraining, readTraining } = await import('./data');

const text = JSON.stringify({
  formato: 'cifrasync-treino-dados',
  versao: 1,
  medidas: [{ data: '2026-01-10', transposicao: -4, graveClara: 45, agudaPeito: 63 }],
  testesIniciais: [{ data: '2026-01-10', total: 44, certas: 25, transposicao: -4 }],
});
const session: TrainingSession = {
  id: 's1',
  day: '2026-01-11',
  startedAt: '2026-01-11T10:00:00.000Z',
  content: '1',
  kind: 'curta',
  trackId: 'padrao-1',
  check: null,
  blocks: [],
  block: 0,
  bump: 0,
  technique: null,
  extras: [],
  attempts: [],
};
const take = (id: string, songId: string) => ({ id, songId }) as VocalTake;

it('importa, não duplica, exporta para outro aparelho e apaga só o treino', async () => {
  const db = new CifraDB('treino-a');
  expect(await mergeTraining(db, readTraining(text))).toBe(2);
  expect(await mergeTraining(db, readTraining(text))).toBe(0);
  expect(await getTrainingProfile(db)).toMatchObject({ entry: 'informado', home: -4 });

  await saveTrainingSession(db, session);
  await Promise.all([
    updateTrainingSession(db, 's1', (s) => void s.extras.push('a')),
    updateTrainingSession(db, 's1', (s) => void s.extras.push('b')),
  ]);
  expect((await listTrainingSessions(db))[0]!.extras).toEqual(['a', 'b']);
  await saveTrainingProfile(db, { home: -5 });

  const other = new CifraDB('treino-b');
  const file = exportTraining(
    await getTrainingProfile(db),
    await listTrainingRecords(db),
    await listTrainingSessions(db),
  );
  await mergeTraining(other, readTraining(file));
  expect(await listTrainingSessions(other)).toEqual(await listTrainingSessions(db));
  expect(await listTrainingRecords(other)).toEqual(await listTrainingRecords(db));
  expect((await getTrainingProfile(other))!.home).toBe(-5);

  await saveVocalTake(db, take('t1', 'treino:10-nota-limpa'), { data: new ArrayBuffer(2) });
  await saveVocalTake(db, take('t2', 'musica'), { data: new ArrayBuffer(2) });
  await clearTraining(db);
  expect(await getTrainingProfile(db)).toBeUndefined();
  expect(await db.trainingSessions.count()).toBe(0);
  expect((await db.vocalTakes.toArray()).map((t) => t.id)).toEqual(['t2']);

  // sair da conta não deixa nada para a próxima
  await clearAccountData(other);
  expect(await other.trainingProfile.count()).toBe(0);
  expect(await other.trainingRecords.count()).toBe(0);
  expect(await other.trainingSessions.count()).toBe(0);
});
