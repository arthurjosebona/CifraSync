/** Exportar e importar os dados do treino pelo aparelho. */
import {
  getTrainingProfile,
  listListeningDays,
  listTrainingRecords,
  listTrainingSessions,
  mergeListeningDay,
  saveTrainingProfile,
  saveTrainingRecord,
  saveTrainingSession,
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
    await listListeningDays(db),
  );
  await platform().saveFile(
    `cifrasync-treino-${dayOf(new Date())}.json`,
    new Blob([text], { type: 'application/json' }),
  );
}

/** Junta ao que já existe. O que já está no aparelho não é trocado nem repetido. */
export async function mergeTraining(target: CifraDB, data: TrainingData): Promise<number> {
  let added = 0;
  await target.transaction('rw', [target.trainings, target.outbox, target.meta], async () => {
    const records = new Set((await listTrainingRecords(target)).map((r) => r.id));
    const sessions = new Set((await listTrainingSessions(target)).map((s) => s.id));
    for (const r of data.records)
      if (!records.has(r.id)) {
        records.add(r.id);
        await saveTrainingRecord(target, r);
        added++;
      }
    for (const s of data.sessions)
      if (!sessions.has(s.id)) {
        sessions.add(s.id);
        await saveTrainingSession(target, s);
        added++;
      }
    for (const d of data.listening) if (await mergeListeningDay(target, d)) added++;
    const mine = await getTrainingProfile(target);
    // arquivo só de escuta não abre um treino de canto
    if (!mine && !data.profile && !data.records.length && !data.sessions.length) return;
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
  });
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
