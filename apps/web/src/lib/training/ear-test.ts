/** Medida do ouvido parada no meio: continua no mesmo dia, neste aparelho. Sair da conta apaga. */
import type { CifraDB, Day } from '@cifrasync/sync';

import type { ModuleState } from './ear';

const KEY = 'escutaMedida';

export async function savedEarTest(db: CifraDB, today: Day): Promise<ModuleState | null> {
  const saved = (await db.meta.get(KEY))?.value as { day: Day; test: ModuleState } | undefined;
  return saved?.day === today ? saved.test : null;
}

export const saveEarTest = async (db: CifraDB, day: Day, test: ModuleState | null) =>
  void (await (test ? db.meta.put({ key: KEY, value: { day, test } }) : db.meta.delete(KEY)));
