import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { createSong } from './helpers';
import { writeStage2 } from './treino-dados';

/** Voz contínua em C5, como a de canto.spec.ts. */
const FILE = join(mkdtempSync(join(tmpdir(), 'cifrasync-treino-')), 'voz.wav');
const RATE = 48_000;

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
    const p = (2 * Math.PI * 5233 * i) / n;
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

// o aviso de uso sem internet aparece a qualquer momento e cobre os botões do rodapé
test.beforeEach(async ({ page }) => {
  const notice = page.getByRole('status').filter({ hasText: 'Pronto para usar sem internet.' });
  await page.addLocatorHandler(notice, () =>
    notice.getByRole('button', { name: 'Fechar' }).click(),
  );
});

/** Uma quarta-feira: dia de treino. */
const monday = (page: Page) => page.clock.setFixedTime(new Date('2027-01-06T12:00:00'));

async function inform(page: Page, right = '28') {
  await page.goto('/canto');
  await page.getByRole('region', { name: 'Treino de hoje' }).getByRole('link').click();
  await page.getByRole('button', { name: 'Já fiz o teste' }).click();
  await page.getByLabel('Nota mais grave').selectOption({ label: 'G2' });
  await page.getByLabel('Mais aguda, voz de peito').selectOption({ label: 'C#4' });
  await page.getByLabel('Tom de casa (nota 1)').selectOption({ label: 'C#3' });
  await page.getByLabel('Notas certas, de 44').fill(right);
  await page.getByRole('button', { name: 'Ver o treino de hoje' }).click();
}

async function checkup(page: Page, condition = 'Nada disso', effort = '1') {
  await page.getByLabel('Esforço para falar').fill(effort);
  await page.getByRole('button', { name: condition }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
}

test('já fez o teste: vê o treino, faz a sessão curta e continua de onde parou', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // o áudio precisa do relógio correndo: só o dia é escolhido
  await page.clock.install({ time: new Date('2027-01-06T12:00:00') });
  const youtube: string[] = [];
  page.on('request', (r) => {
    if (/youtube|google|ytimg/.test(r.url())) youtube.push(r.url());
  });
  await inform(page);
  const today = page.getByRole('region', { name: 'Treino de hoje' });
  await expect(today).toContainText('próximo passo da sua trilha');
  const before = await page.evaluate(() => localStorage.getItem('cifrasync:canto'));
  await today.getByRole('link', { name: 'Só tenho 10 minutos' }).click();
  await checkup(page);

  await expect(page.getByText('Aquecimento', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Voz aquecida' }).click();
  await expect(page.getByText(/^2 de 2/)).toBeVisible();

  // reabrir continua do mesmo bloco
  await page.goto('/canto');
  await expect(today).toContainText('Parou no bloco 2 de 2');
  await today.getByRole('link', { name: 'Continuar' }).click();

  await page.getByRole('button', { name: 'Cantar', exact: true }).click();
  // cantando: nada da própria altura na tela
  await expect(page.getByRole('status').filter({ hasText: /Ouça|Cante/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('img', { name: /Gráfico das notas/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Como saiu?' })).toBeVisible({ timeout: 40_000 });
  // o resultado só depois do julgamento
  await expect(page.getByRole('region', { name: 'Resultado' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Me perdi' }).click();
  await expect(page.getByRole('region', { name: 'Resultado' })).toBeVisible({ timeout: 8000 });

  // fechar no meio não perde a tentativa
  await page.reload();
  await page.getByRole('button', { name: 'Terminar o bloco' }).click();
  await expect(page.getByRole('heading', { name: 'Fim do bloco' })).toBeVisible();
  await page.getByRole('button', { name: 'Terminar' }).click();
  await expect(page.getByRole('heading', { name: 'Feito por hoje' })).toBeVisible();
  await expect(page.getByText('1 tentativa,')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Quero mais' })).toBeVisible();

  expect(await page.evaluate(() => localStorage.getItem('cifrasync:canto'))).toBe(before);
  expect(youtube).toEqual([]);
});

test('música mudando na biblioteca não para o exercício em curso', async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2027-01-06T12:00:00') });
  await inform(page);
  await page.getByRole('link', { name: 'Só tenho 10 minutos' }).click();
  await checkup(page);
  await page.getByRole('button', { name: 'Voz aquecida' }).click();
  const other = await context.newPage();
  await other.goto('/musicas/nova');
  await page.getByRole('button', { name: 'Cantar', exact: true }).click();
  const singing = page.getByRole('status').filter({ hasText: /^(Ouça|Cante)$/ });
  await expect(singing).toBeVisible({ timeout: 15_000 });
  // como faz a sincronização ao trazer uma música
  await createSong(other, 'Chegou agora', 'G D');
  await page.waitForTimeout(1500);
  await expect(singing).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Como saiu?' })).toBeVisible({ timeout: 40_000 });
});

test('começar do zero: guia as medidas, na ordem, com o microfone', async ({ page }) => {
  await monday(page);
  await page.goto('/canto/treino/comecar');
  await page.getByRole('button', { name: 'Não, começar do zero' }).click();
  await page.getByRole('button', { name: /Saúde da voz/ }).click();
  for (const group of await page.getByRole('group').all())
    await group.getByRole('button', { name: 'Não' }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: /Som e fone/ }).click();
  await page.getByLabel(/Estou com fone/).check();
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await expect(page.getByText('O app ouviu a sua voz.')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('nota')).toHaveText('C5');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('button', { name: /Extensão/ }).click();
  await page.getByRole('button', { name: 'Escolher na lista' }).click();
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await page.getByRole('button', { name: 'É esta: C5' }).click({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Pular' }).click();
  await page.getByLabel('Mais grave').selectOption({ label: 'G3' });
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByRole('button', { name: /Continuar: Quebra/ })).toBeVisible();
});

test('dor para tudo, e checagem ruim não abre caminho com voz', async ({ page }) => {
  await monday(page);
  await inform(page);
  await page.getByRole('link', { name: /Começar ·/ }).click();
  await checkup(page);
  // toque sem querer: cancelar só pausa, e depois de confirmar ainda dá para desfazer
  page.once('dialog', (d) => void d.dismiss());
  await page.getByRole('button', { name: 'Senti dor' }).click();
  await page.getByRole('button', { name: 'Voltar ao treino' }).click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Senti dor' }).click();
  await page.getByRole('button', { name: 'Foi sem querer, voltar ao treino' }).click();
  await expect(page.getByRole('button', { name: 'Senti dor' })).toBeVisible();
  await page.getByRole('button', { name: 'Senti dor' }).click();
  await expect(page.getByRole('heading', { name: 'Pare por hoje' })).toBeVisible();
  await page.goto('/canto');
  await expect(page.getByRole('heading', { name: 'Pare por hoje' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Começar|Continuar/ })).toHaveCount(0);
  await page.goto('/canto/treino/extra/mais-fraco');
  await expect(page).toHaveURL(/\/canto$/);
  await page.goto('/canto/treino/medidas/teste');
  await expect(page.getByText('Hoje a voz descansa')).toBeVisible();

  // no dia seguinte, a volta é só com canudo
  await page.clock.setFixedTime(new Date('2027-01-07T12:00:00'));
  await page.goto('/canto');
  await expect(page.getByRole('region', { name: 'Treino de hoje' })).toContainText('Só canudo');
});

test('técnicas: o vídeo só carrega depois do toque', async ({ page }) => {
  await page.route(/youtube-nocookie\.com/, (r) => r.fulfill({ body: 'vídeo' }));
  await page.goto('/canto/tecnicas');
  await page.getByRole('button', { name: /Começo da nota/ }).click();
  await expect(page.getByText('Escorregar de baixo.', { exact: false })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver aqui' }).first().click();
  await expect(page.locator('iframe')).toHaveAttribute(
    'src',
    /youtube-nocookie\.com\/embed\/[\w-]{11}/,
  );
});

test('visor: mostra a nota sem parar, congela e volta', async ({ page }) => {
  await page.goto('/canto/visor');
  await page.getByRole('button', { name: 'Ligar microfone' }).click();
  await expect(page.getByTestId('nota')).toHaveText('C5');
  await page.waitForTimeout(3000);
  await expect(page.getByTestId('nota')).toHaveText('C5');
  await page.getByRole('button', { name: 'Congelar' }).click();
  await page.getByRole('button', { name: 'Ouvir este trecho' }).click();
  await page.getByRole('button', { name: 'Voltar ao vivo' }).click();
  await page.getByRole('button', { name: 'Desligar microfone' }).click();
  await expect(page.getByRole('button', { name: 'Ligar microfone' })).toBeVisible();
});

test('lembrete: avisa na hora marcada, no dia de treino', async ({ page }) => {
  await page.addInitScript(() => {
    const shown: string[] = [];
    class Fake {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title: string) {
        shown.push(title);
      }
    }
    Object.assign(window, { Notification: Fake, shown });
  });
  await page.clock.install({ time: new Date('2027-01-06T18:58:00') });
  await inform(page);
  await expect(page.getByRole('link', { name: /Começar ·/ })).toBeVisible();
  await page.goto('/canto/treino/perfil');
  await page.getByRole('button', { name: 'Ligar lembrete' }).click();
  await expect(page.getByRole('button', { name: 'Ligado' })).toBeVisible();
  const shown = () => page.evaluate(() => (window as unknown as { shown: string[] }).shown);
  await page.clock.runFor(60_000);
  expect(await shown()).toEqual([]);
  await page.clock.runFor(70_000);
  expect(await shown()).toEqual(['Treino de canto']);
});

test('dá para treinar os sete dias, com um mínimo de três', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00')); // domingo
  await inform(page);
  await expect(page.getByText('Hoje é descanso')).toBeVisible();
  await page.getByRole('link', { name: 'Mudar os dias de treino' }).click();
  const day = (name: string) => page.getByRole('button', { name, exact: true });
  await day('Sáb').click();
  await day('Dom').click();
  await expect(day('Dom')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/canto');
  await expect(page.getByRole('link', { name: /Começar · (2|3)\d min/ })).toBeVisible();

  await page.goto('/canto/treino/perfil');
  for (const name of ['Seg', 'Ter', 'Qua', 'Qui']) await day(name).click();
  await expect(day('Sex')).toBeDisabled();
  await expect(day('Seg')).toBeEnabled();
});

/** Uma rodada inteira da escuta, até o resumo. */
async function listen(page: Page) {
  await page.goto('/canto/escuta');
  await page.getByRole('link', { name: /^Desenho de três notas/ }).click();
  const done = page.getByRole('link', { name: 'Concluir' });
  const option = page.getByRole('group', { name: 'Resposta' }).locator('button:enabled').first();
  await expect(async () => {
    if (await option.isVisible()) await option.click({ timeout: 500 });
    else if (await page.getByRole('button', { name: 'Próxima' }).isVisible())
      await page.getByRole('button', { name: 'Próxima' }).click({ timeout: 500 });
    await expect(done).toBeVisible({ timeout: 1 });
  }).toPass({ intervals: [50], timeout: 60_000 });
}

test('escuta: abre com dor e no descanso, sem a parte de cantar, e não conta como treino', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const hum = page.getByRole('heading', { name: 'Agora ligue o ouvido à voz' });
  await monday(page);
  await inform(page);
  const start = page.getByRole('link', { name: /Começar ·/ });
  const before = await start.textContent();
  await listen(page);
  await expect(hum).toBeVisible();
  await page.goto('/canto');
  await expect(start).toHaveText(before!);

  await start.click();
  await checkup(page);
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Senti dor' }).click();
  await expect(page.getByRole('heading', { name: 'Pare por hoje' })).toBeVisible();
  await listen(page);
  await expect(hum).toHaveCount(0);

  await page.clock.setFixedTime(new Date('2027-01-10T12:00:00')); // domingo
  await page.goto('/canto');
  await expect(page.getByText('Hoje é descanso')).toBeVisible();
  await listen(page);
  await expect(hum).toHaveCount(0);
});

/** Traz os dados pela tela de perfil, como faria a pessoa. */
async function bring(page: Page, open: string[]) {
  const path = join(mkdtempSync(join(tmpdir(), 'cifrasync-etapa2-')), 'treino.json');
  writeStage2(path, open);
  await page.goto('/canto/treino/perfil');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Importar' }).click(),
  ]);
  await chooser.setFiles(path);
  await expect(page.getByText('Dados importados.')).toBeVisible();
  await page.goto('/canto');
}

/** Passa pelos blocos sem cantar até aparecer o que se procura. */
async function skipTo(page: Page, target: Locator) {
  const pass = page
    .getByRole('button', {
      name: /^(Terminar o bloco|Próximo bloco|Terminar|Continuar|Mais ou menos)$/,
    })
    .first();
  await expect(async () => {
    if (await target.isVisible()) return;
    await pass.click({ timeout: 500 });
    await expect(target).toBeVisible({ timeout: 300 });
  }).toPass({ intervals: [100], timeout: 30_000 });
}

test('etapa 2: avisa que é provisória, conta os compassos do cânone e ajuda sem sair', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2027-01-06T12:00:00') });
  await bring(page, ['canone-curto-segundo']);
  const today = page.getByRole('region', { name: 'Treino de hoje' });
  await expect(today).toContainText('esta parte ainda está sendo ajustada');
  await today.getByRole('link', { name: /Começar ·/ }).click();
  await checkup(page);

  // a ajuda não conta como erro nem tira do bloco
  await page.getByRole('button', { name: 'Está difícil?' }).click();
  await page.getByRole('button', { name: 'Esforço' }).click();
  await page.getByRole('button', { name: 'A garganta aperta nas notas agudas' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Doeu?' })).toBeVisible();
  await page.getByRole('button', { name: 'Voltar ao treino' }).click();
  await page.getByRole('button', { name: 'Voz aquecida' }).click();

  const canon = page.getByText('Você entra depois.');
  await skipTo(page, canon);
  await page.getByRole('button', { name: 'Cantar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /Espere \d compassos?/ })).toBeVisible({
    // antes, o app toca o modelo
    timeout: 45_000,
  });
  await expect(page.getByRole('status').filter({ hasText: /^Cante$/ })).toBeVisible({
    timeout: 15_000,
  });
});

test('etapa 2: teste do dia pede a música sozinho, só com o acorde antes', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2027-01-06T12:00:00') });
  await bring(page, []);
  const today = page.getByRole('region', { name: 'Treino de hoje' });
  await expect(today).toContainText('Teste da etapa');
  await today.getByRole('link', { name: /Começar ·/ }).click();
  await checkup(page);
  await page.getByRole('button', { name: 'Voz aquecida' }).click();
  await expect(
    page.getByRole('heading', { name: 'Teste da etapa 2 · Música inteira' }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^(Começar|Cantar)/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ouça o tom…' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Cânone, você primeiro/ })).toBeVisible({
    timeout: 80_000,
  });
});

test('melodia surpresa: uma tentativa cada e a mesma ao reabrir', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2027-01-06T12:00:00') });
  await bring(page, ['canone-curto-segundo']);
  await page.getByRole('link', { name: 'Só tenho 10 minutos' }).click();
  await checkup(page);
  await page.getByRole('button', { name: 'Voz aquecida' }).click();
  await skipTo(page, page.getByRole('region', { name: 'Quero mais' }));

  const sheet = () => page.locator('.rounded-xl svg').first().innerHTML();
  await page.goto('/canto/treino/extra/melodia-surpresa');
  await expect(page.getByRole('heading', { name: 'Melodia 1 de 3' })).toBeVisible();
  await page.waitForTimeout(500);
  const first = await sheet();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Melodia 1 de 3' })).toBeVisible();
  await page.waitForTimeout(500);
  expect(await sheet()).toBe(first);
  await page.getByRole('button', { name: /^(Começar|Cantar)/ }).click();
  await page.getByRole('button', { name: 'Me perdi' }).click({ timeout: 40_000 });
  await expect(page.getByRole('button', { name: 'Próxima melodia' })).toBeVisible({
    timeout: 8000,
  });
  // reabrir não dá outra chance na mesma
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Melodia 2 de 3' })).toBeVisible();
  await page.goto('/canto/treino/progresso');
  await expect(page.getByText(/Em melodias novas, \d de 5 notas/)).toBeVisible();
});
