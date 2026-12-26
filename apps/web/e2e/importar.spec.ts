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

const scoreFile = (i: number) => ({
  name: `musica-${i}.json`,
  mimeType: 'application/json',
  buffer: Buffer.from(
    JSON.stringify({
      format: 'cifrasync-score',
      version: 1,
      title: `Música ${String(i).padStart(3, '0')}`,
      artist: 'Banda',
      key: 'G',
      time: '4/4',
      bpm: 90,
      parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
      measures: Array.from({ length: 30 }, () => ({ notes: { melodia: 'G4/4 A4/4 B4/4 C5/4' } })),
    }),
  ),
});

test('150 partituras de uma vez, pela Nova música, entram sem pergunta', async ({ page }) => {
  test.slow(); // no WebKit de uma máquina modesta passa de 30 s
  await page.goto('/musicas/nova');
  const choose = async (files: ReturnType<typeof scoreFile>[], button: string) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: button }).click();
    const picker = await chooser;
    expect(picker.isMultiple()).toBe(true);
    await picker.setFiles(files);
  };
  await choose(
    Array.from({ length: 150 }, (_, i) => scoreFile(i)),
    'Abrir arquivos',
  );
  await expect(page.getByText('Pronto: 150 músicas.')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Ver músicas' }).click();
  await expect(page.getByText('Música 000')).toBeVisible();

  // de novo, com duas novas e um arquivo ruim: só entram as novas, e o ruim é avisado
  await page.goto('/importar');
  await choose(
    [
      ...[148, 149, 150, 151].map(scoreFile),
      { name: 'ruim.json', mimeType: 'application/json', buffer: Buffer.from('{') },
    ],
    'Escolher arquivos',
  );
  await expect(page.getByText('Pronto: 2 músicas.')).toBeVisible();
  await expect(page.getByText('2 já estavam na biblioteca')).toBeVisible();
  await expect(page.getByText(/^ruim\.json/)).toBeVisible();
});
