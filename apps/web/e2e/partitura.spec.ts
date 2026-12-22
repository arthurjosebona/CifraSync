import { expect, test, type Page } from '@playwright/test';

/** Dois compassos de 4/4 repetidos: 4 compassos tocados, 1 s cada a 240 BPM. */
const SCORE = {
  format: 'cifrasync-score',
  version: 1,
  title: 'Partitura de teste',
  artist: 'Teste',
  key: 'G',
  time: '4/4',
  bpm: 240,
  parts: [
    { id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' },
    { id: 'baixo', name: 'Baixo', clef: 'bass', instrument: 'piano' },
  ],
  measures: [
    {
      section: 'Estrofe',
      chords: 'G@1 D/F#@3',
      notes: { melodia: 'G4/4 A4/8 B4/8 3{C5/8 B4/8 A4/8} G4/4~', baixo: 'G2/2 F#2/2' },
      lyrics: { melodia: 'Can- tar é bom _ _ sim' },
    },
    { repeatEnd: true, notes: { melodia: 'G4/2 R/2', baixo: 'G2+D3/1' } },
  ],
};

/** Áudio WAV mudo, com a duração pedida. */
function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds, 128);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

async function importScore(page: Page, score: object = SCORE): Promise<string> {
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'teste.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(score)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  return page.url().split('/').pop()!;
}

const bar = (page: Page, n: string) => page.locator('footer').getByText(n);

test('importa, desenha e toca seguindo o BPM e a repetição', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(12);
  await expect(page.locator('.score-sheet').getByText('D/F#')).toBeVisible();
  await expect(bar(page, '1/4')).toBeVisible();

  // sem contagem: a 240 BPM os 4 compassos levam 4 s
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Contar um compasso antes de começar').uncheck();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  const started = Date.now();
  await expect(bar(page, '4/4')).toBeVisible({ timeout: 8000 });
  const elapsed = Date.now() - started;
  expect(elapsed).toBeGreaterThan(2300);
  expect(elapsed).toBeLessThan(4500);
  // no fim, volta ao começo e para
  await expect(page.getByRole('button', { name: 'Tocar', exact: true })).toBeVisible({
    timeout: 5000,
  });
  await expect(bar(page, '1/4')).toBeVisible();
});

test('sincroniza com o playback e guarda os pontos na música', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await page.getByRole('button', { name: 'Playback' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher áudio' }).click();
  await (
    await chooser
  ).setFiles({ name: 'base.wav', mimeType: 'audio/wav', buffer: silentWav(12) });
  await expect(page.getByText('Tocar com “base.wav”')).toBeVisible();

  await page.getByRole('button', { name: 'Sincronizar' }).click();
  await page.getByRole('button', { name: 'Tocar o áudio' }).click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Marcar compasso 1' }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Salvar (2)' }).click();

  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText('2 compassos marcados')).toBeVisible();
  // a introdução do áudio toca antes do compasso 1
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('footer').getByText(/Entra em [123] s/)).toBeVisible();
  await expect(bar(page, '2/4')).toBeVisible({ timeout: 8000 });

  // a sincronia e o áudio continuam lá depois de recarregar
  await page.reload();
  await page.getByRole('button', { name: 'Playback' }).click();
  await expect(page.getByText('2 compassos marcados')).toBeVisible();
});

test('cria uma partitura do zero pelo teclado e salva', async ({ page }) => {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Do zero');
  await page.getByLabel('Tom', { exact: true }).fill('G');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Criar partitura' }).click();
  await expect(page.locator('.score-sheet svg')).toBeVisible();

  for (const k of ['d', 'e', 'f', 'g', '3', 'a']) await page.keyboard.press(k);
  await page.getByRole('button', { name: 'C5', exact: true }).click();
  await page.getByRole('tab', { name: 'JSON / IA' }).click();
  const json = page.getByLabel('JSON da partitura');
  // em sol maior o fá digitado já entra sustenido, e o quinto tempo vai para outro compasso
  await expect(json).toHaveValue(/D5\/4 E5\/4 F#5\/4 G5\/4/);
  await expect(json).toHaveValue(/A5\/4 C5\/4/);
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(json).not.toHaveValue(/C5\/4/);

  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+$/);
  // 4 notas, 1 nota e 2 compassos em pausa
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(7);
  await expect(bar(page, '1/4')).toBeVisible();
});

test('no repertório, as setas trocam de música e não de compasso', async ({ page }) => {
  await importScore(page);
  await page.goto('/importar');
  await page
    .getByLabel('Texto com as músicas')
    .fill(
      '=== Cifra A\n\nG   D\nprimeira\n\n=== Cifra B\n\nC   G\núltima\n\n=== Repertório: Show\nCifra A\n[Intervalo]\nPartitura de teste | A\nCifra B',
    );
  await page.getByRole('button', { name: 'Conferir' }).click();
  await page.getByRole('button', { name: 'Importar tudo' }).click();
  await page.getByRole('button', { name: 'Ver repertórios' }).click();
  await page.getByText('Show', { exact: true }).click();

  const title = (name: string) => page.locator('header').getByText(name);
  await expect(title('Cifra A')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(title('Partitura de teste')).toBeVisible();
  await expect(page.locator('.score-sheet .vf-stavenote')).toHaveCount(12);
  await expect(page.locator('header').getByText('2/3')).toBeVisible();
  await expect(page.getByText('Intervalo')).toBeVisible();
  await expect(page.getByLabel('Tom', { exact: true })).toHaveValue('2');

  // mudar o tom não prende as setas no seletor
  await page.getByLabel('Tom', { exact: true }).selectOption('3');
  await page.keyboard.press('ArrowRight');
  await expect(title('Cifra B')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title('Partitura de teste')).toBeVisible();
  await expect(page.getByLabel('Tom', { exact: true })).toHaveValue('3');

  // tocando, a seta também passa para a música vizinha
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title('Cifra A')).toBeVisible();

  // abrir o editor e voltar continua na mesma música
  await page.keyboard.press('ArrowRight');
  await page.getByRole('button', { name: 'Editar partitura' }).click();
  await page.waitForURL(/\/editar$/);
  await page.goBack();
  await expect(page.locator('header').getByText('2/3')).toBeVisible();
});

test('fora do repertório, as setas andam pelos compassos', async ({ page }) => {
  await importScore(page);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(bar(page, '1/4')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(bar(page, '2/4')).toBeVisible();
});

test('música nova é cifra ou partitura', async ({ page }) => {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill('Só partitura');
  await page.getByRole('radio', { name: 'Partitura' }).click();
  await expect(page.locator('.cm-content')).toHaveCount(0);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+\/editar$/);
  await page.keyboard.press('d');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/partitura\/[0-9a-f-]+$/);
  await page.goto(page.url().replace('/partitura/', '/musicas/'));
  await expect(page.getByText('Esta música é uma partitura.')).toBeVisible();
  await expect(page.getByRole('button', { name: '.txt' })).toHaveCount(0);
});
