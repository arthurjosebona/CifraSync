import 'fake-indexeddb/auto';

import Dexie from 'dexie';
import { expect, it } from 'vitest';

import { CifraDB } from './db';

it('volta a uma versão anterior do app sem perder o banco', async () => {
  // telas novas que não abrem são desfeitas, mas podem já ter migrado o banco (ADR 0017)
  const current = new CifraDB('volta');
  await current.table('meta').put({ key: 'teste', value: 'fica' });
  const stores = Object.fromEntries(
    current.tables.map((t) => [
      t.name,
      [t.schema.primKey, ...t.schema.indexes].map((i) => i.src).join(','),
    ]),
  );
  const version = current.verno;
  current.close();

  const newer = new Dexie('volta');
  newer.version(version + 1).stores({ ...stores, tabelaNova: 'id' });
  await newer.open();
  newer.close();

  const back = new CifraDB('volta');
  expect(await back.table('meta').get('teste')).toMatchObject({ value: 'fica' });
  await back.table('meta').put({ key: 'depois', value: 1 });
  back.close();
});
