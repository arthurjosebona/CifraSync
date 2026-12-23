import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from '@playwright/test';

/** Nota contínua 60 cents acima de C5: sem afinação, o app ouve C#5. */
const FILE = join(tmpdir(), 'cifrasync-escuta.wav');
const RATE = 48_000;
const CYCLES = 5417; // número inteiro de ciclos em 10 s: a repetição do arquivo não estala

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

test('ouve o instrumento desafinado, afina e escreve a nota certa', async ({ page }) => {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Escuta');
  await page.getByRole('radio', { name: 'Partitura' }).click();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/editar$/);
  await page.getByRole('tab', { name: 'Gravar' }).click();
  await page.getByRole('button', { name: 'Ouvir instrumento' }).click();
  await expect(page.getByText(/Ouvindo C#5/)).toBeVisible();

  await page.getByRole('button', { name: 'Afinar com o instrumento' }).click();
  await page.getByLabel('Nota ouvida como C#5').selectOption('C5');
  await expect(page.getByText(/^\+(59|60|61) cents$/)).toBeVisible();
  await expect(page.getByText(/Ouvindo C5/)).toBeVisible();
  await page.getByRole('button', { name: 'Concluir afinação' }).click();
  await expect(page.getByText('1 nota de referência')).toBeVisible();

  await page.keyboard.press('Space');
  await expect(page.getByText('Gravando o compasso 2')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Space');
  await expect(page.getByText(/^Gravado /)).toBeVisible();
  await page.getByRole('tab', { name: 'JSON / IA' }).click();
  await expect(page.getByLabel('JSON da partitura')).toHaveValue(/"melodia":"C5\/1~?"/);

  // a afinação continua depois de recarregar
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+$/);
  await page.goto(`${page.url()}/editar`);
  await page.getByRole('tab', { name: 'Gravar' }).click();
  await page.getByRole('button', { name: 'Ouvir instrumento' }).click();
  await expect(page.getByText(/Ouvindo C5/)).toBeVisible();
});
