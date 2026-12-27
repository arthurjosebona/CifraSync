/** Exportar e importar os dados do treino pelo aparelho. */
import {
  getTrainingProfile,
  listTrainingRecords,
  listTrainingSessions,
  saveTrainingProfile,
  type CifraDB,
} from '@cifrasync/sync';

import { platform } from '../../platform';
import { db } from '../data';
import { exportTraining, readTraining, TrainingFileError, type TrainingData } from './data';
import { dayOf } from './days';
import { voiceOf } from './engine';

export async function saveTrainingFile(): Promise<void> {
  const text = exportTraining(
    await getTrainingProfile(db),
    await listTrainingRecords(db),
    await listTrainingSessions(db),
  );
  await platform().saveFile(
    `cifrasync-treino-${dayOf(new Date())}.json`,
    new Blob([text], { type: 'application/json' }),
  );
}

/** Junta ao que já existe. O que já está no aparelho não é trocado nem repetido. */
export async function mergeTraining(target: CifraDB, data: TrainingData): Promise<number> {
  let added = 0;
  await target.transaction(
    'rw',
    [target.trainingProfile, target.trainingRecords, target.trainingSessions],
    async () => {
      const records = new Set(await target.trainingRecords.toCollection().primaryKeys());
      const sessions = new Set(await target.trainingSessions.toCollection().primaryKeys());
      const newRecords = data.records.filter((r) => !records.has(r.id));
      const newSessions = data.sessions.filter((s) => !sessions.has(s.id));
      await target.trainingRecords.bulkPut(newRecords);
      await target.trainingSessions.bulkPut(newSessions);
      added = newRecords.length + newSessions.length;
      const mine = await target.trainingProfile.get('eu');
      const all = await listTrainingRecords(target);
      const home = all.filter((r) => r.kind === 'voz' && r.home !== undefined).at(-1);
      const complete = voiceOf(all) && all.some((r) => r.kind === 'inicial');
      await saveTrainingProfile(target, {
        ...data.profile,
        ...mine,
        // com medidas e teste no arquivo, não há por que medir de novo
        ...(complete ? { entry: 'informado' as const } : {}),
        home: mine?.home ?? data.profile?.home ?? (home?.kind === 'voz' ? home.home! : null),
      });
    },
  );
  return added;
}

/** Quantos registros entraram; null se a pessoa desistiu de escolher. */
export async function importTraining(): Promise<number | null> {
  const file = await platform().openFile(['.json']);
  if (!file) return null;
  if (file.size > 50 * 1024 * 1024) throw new TrainingFileError('O arquivo é grande demais.');
  await mergeTraining(db, readTraining(await file.text()));
  return 1;
}
