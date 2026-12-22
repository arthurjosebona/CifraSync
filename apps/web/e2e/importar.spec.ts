import { expect, test } from '@playwright/test';

test('importa várias músicas e um repertório de uma vez', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Importar' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles([
    {
      name: 'lote.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        '=== Canção Um\nTom: G\n\nG    D\nLetra um\n\n=== Repertório: Sábado\n1. Canção Um | A\n2. Canção Dois\n',
      ),
    },
    {
      name: 'Canção Dois.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Am   F\nLetra dois\n'),
    },
  ]);
  await expect(page.getByText('Vão entrar 2 músicas e 1 repertório.')).toBeVisible();
  await page.getByRole('button', { name: 'Importar tudo' }).click();
  await expect(page.getByText('Pronto: 2 músicas e 1 repertório.')).toBeVisible();
  await page.getByRole('button', { name: 'Ver repertórios' }).click();
  await page.getByText('Sábado').first().waitFor();
  await page.goto('/');
  await expect(page.getByText('Canção Um')).toBeVisible();
  await expect(page.getByText('Canção Dois')).toBeVisible();
});

test('texto colado com uma música só abre a música', async ({ page }) => {
  await page.goto('/importar');
  await page.getByLabel('Texto com as músicas').fill('=== Colada\nTom: D\n\nD   A\nLetra colada');
  await page.getByRole('button', { name: 'Conferir' }).click();
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Colada' })).toBeVisible();
});
