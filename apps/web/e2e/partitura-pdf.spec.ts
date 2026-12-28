import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Canção do sax',
  artist: 'Teste',
  key: 'C',
  time: '2/4',
  bpm: 90,
  parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'organ' }],
  measures: Array.from({ length: 90 }, (_, i) => ({
    ...(i % 4 ? {} : { chords: 'G7@1' }),
    notes: { melodia: 'E4+C5/8 E4+C5/8~ E4+A4/8 G4/8' },
  })),
};

async function importScore(page: Page) {
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'teste.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(SCORE)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
}

async function generate(page: Page) {
  const download = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Gerar PDF' }).click();
  const file = await download;
  await expect(page.getByRole('dialog')).toBeHidden();
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
}

test('gera o PDF da partitura para sax tenor', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await page.getByLabel('Escrever para').selectOption('sax-tenor');
  const { name, data } = await generate(page);
  expect(name).toBe('cancao-do-sax-sax-tenor.pdf');
  const text = data.toString('latin1');
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text).toContain('/Type /Pages /Count 2');
  // página em branco comprime para poucos KB
  expect(data.length).toBeGreaterThan(60_000);
});

test('na tela, a folha fica no tom do sax e a música continua no dela', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('.score-sheet').getByText('G7').first()).toBeVisible();
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Escrita para').selectOption('sax-tenor');
  await expect(page.locator('.score-sheet').getByText('A7').first()).toBeVisible();
  await expect(
    page.getByText(/Escrita para Sax tenor .*em D\. O som continua em C\./),
  ).toBeVisible();

  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.getByLabel('Escrever para')).toHaveValue('sax-tenor');
  expect((await generate(page)).name).toBe('cancao-do-sax-sax-tenor.pdf');
});

test('com notas juntas, faz uma pauta para cada sax', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const heads = page.locator('.score-sheet .vf-stavenote');
  await expect(heads).toHaveCount(360);
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Escrita para').selectOption('sax-tenor');
  await page.getByLabel('Notas juntas').selectOption('two');
  await expect(heads).toHaveCount(720);

  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(page.getByRole('dialog').getByLabel('Notas juntas')).toHaveValue('two');
  expect((await generate(page)).name).toBe('cancao-do-sax-sax-tenor-duas-pautas.pdf');
});
