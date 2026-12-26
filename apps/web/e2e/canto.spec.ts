import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

/** Voz contínua ~20 cents acima de C5. */
const FILE = join(tmpdir(), 'cifrasync-canto.wav');
const RATE = 48_000;
const CYCLES = 5293; // número inteiro de ciclos em 10 s: a repetição do arquivo não estala

function writeTone() {
  const n = RATE * 10;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + n * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const p = (2 * Math.PI * CYCLES * i) / n;
    const s = 0.2 * (Math.sin(p) + 0.6 * Math.sin(2 * p) + 0.4 * Math.sin(3 * p));
    wav.writeInt16LE(Math.round(s * 32767), 44 + i * 2);
  }
  writeFileSync(FILE, wav);
}
writeTone();

test.skip(({ browserName }) => browserName !== 'chromium', 'só o Chromium simula microfone');
test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${FILE}`,
    ],
  },
});

/** Duas vozes em acorde: a de cima é a nota que o microfone "canta", menos no compasso 2. */
const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Dueto de teste',
  artist: '',
  key: 'C',
  time: '4/4',
  bpm: 240,
  parts: [{ id: 'voz', name: 'Voz', clef: 'treble', instrument: 'piano' }],
  measures: [
    { notes: { voz: 'E4+C5/2 E4+C5/2' } },
    { notes: { voz: 'C4+G4/1' } },
    { notes: { voz: 'E4+C5/1' } },
  ],
};

async function openSinging(page: Page) {
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'dueto.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(SCORE)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  const id = page.url().split('/').pop()!;
  await page.goto(`/partitura/${id}`);
  await page.getByRole('button', { name: 'Cantar' }).click();
  await page.waitForURL(/\/canto\//);
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name });

test('canta o trecho, avalia, repete os erros, ouve, exporta e importa como guia', async ({
  page,
}) => {
  await openSinging(page);
  await expect(page.getByLabel('Linha que vou cantar')).toHaveValue('voz|0|top');
  await expect(page.getByLabel('Outra voz')).toHaveValue('voz|0|bottom');

  await tab(page, 'Cantar').click();
  await page.getByRole('button', { name: 'Cantar', exact: true }).click();
  const result = page.getByRole('region', { name: 'Resultado' });
  await expect(result.getByText('75%')).toBeVisible({ timeout: 15_000 });
  await expect(result.getByText('3 de 4 notas afinadas')).toBeVisible();
  await expect(result.getByText(/Tendência de cantar alto \((19|20|21) cents\)/)).toBeVisible();
  await expect(result.getByText('Outra nota: 1')).toBeVisible();

  // só o compasso errado, começando sozinho
  await page.getByRole('button', { name: 'Repetir só os compassos com erro' }).click();
  await expect(page.getByText('Repetindo só compasso 2.')).toBeVisible();
  await expect(result.getByText('0 de 1 nota afinada')).toBeVisible({ timeout: 15_000 });

  await tab(page, 'Gravações').click();
  await expect(page.getByRole('heading', { name: 'Compassos 1 a 3' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Compasso 2' })).toBeVisible();
  await page.getByRole('button', { name: /75%/ }).click();
  await page.getByRole('button', { name: 'Ouvir', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Parar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ouvir', exact: true })).toBeVisible({
    timeout: 10_000,
  });

  const download = page.waitForEvent('download');
  await page
    .getByRole('listitem')
    .filter({ hasText: '75%' })
    .getByRole('button', { name: /^Exportar/ })
    .first()
    .click();
  const file = await download;
  expect(file.suggestedFilename()).toContain('Dueto de teste');
  const bytes = readFileSync(await file.path());

  // o parceiro importa: mesmo trecho, e a linha dele passa a ser a outra voz
  await tab(page, 'Preparar').click();
  await page.getByRole('button', { name: 'Aumentar 5 BPM' }).click();
  await tab(page, 'Gravações').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Importar gravação' }).click();
  await (await chooser).setFiles({ name: 'voz.wav', mimeType: 'audio/wav', buffer: bytes });
  await expect(page.getByText(/Gravação importada como guia/)).toBeVisible();
  await expect(page.getByLabel('Linha que vou cantar')).toHaveValue('voz|0|bottom');
  await expect(page.getByText('240 de 240 BPM')).toBeVisible();

  await page.getByRole('button', { name: 'Cantar o trecho' }).click();
  await expect(page.getByLabel('Voz guia')).toBeVisible();
  await page.getByLabel('Sem ver').check();
  await page.getByRole('button', { name: 'Cantar', exact: true }).click();
  await expect(result.getByText('Foi para a outra voz: 3')).toBeVisible({ timeout: 15_000 });

  // nada disso mexeu na partitura nem foi para a fila de sincronização
  const { queued, takes } = await page.evaluate(async () => {
    const open = indexedDB.open('cifrasync');
    const database = await new Promise<IDBDatabase>((ok) => {
      open.onsuccess = () => ok(open.result);
    });
    const all = (name: string) =>
      new Promise<unknown[]>((ok) => {
        const r = database.transaction(name).objectStore(name).getAll();
        r.onsuccess = () => ok(r.result as unknown[]);
      });
    return { queued: await all('outbox'), takes: (await all('vocalTakes')).length };
  });
  expect(takes).toBe(4);
  expect(queued).toHaveLength(1);

  await page.goto('/canto');
  await expect(page.getByText(/Gravações neste aparelho/)).toContainText('4');
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Apagar todas' }).click();
  await expect(page.getByText(/Gravações neste aparelho/)).toBeHidden();
});

test('acertar a nota: avança só quando fica afinada, e diz para onde ir', async ({ page }) => {
  await openSinging(page);
  await page.getByLabel('Nota mais grave confortável').selectOption({ label: 'C3' });
  await page.getByLabel('Nota mais aguda confortável').selectOption({ label: 'C4' });
  await page.getByRole('button', { name: /1 oitava abaixo/ }).click();
  await expect(page.getByText('Cabe na sua voz.')).toBeVisible();
  await page.getByLabel('Oitava das vozes').selectOption('0');

  await tab(page, 'Nota').click();
  await expect(page.getByText('Nota 1 de 4')).toBeVisible();
  await page.getByRole('button', { name: 'Começar' }).click();
  await expect(page.getByText('Afinado, segure')).toBeVisible();
  await expect(page.getByText('Nota 2 de 4')).toBeVisible({ timeout: 10_000 });
  // a terceira é G4: a voz continua em C5
  await expect(page.getByText('Nota 3 de 4')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Desça')).toBeVisible();
  await expect(page.getByText(/\+(519|520|521) cents/)).toBeVisible();

  await tab(page, 'Preparar').click();
  await page.getByLabel('Oitava das vozes').selectOption('-1');
  await tab(page, 'Nota').click();
  await page.getByRole('button', { name: 'Começar' }).click();
  await expect(page.getByText(/outra oitava: cante mais grave/)).toBeVisible();
});
