import { expect, test, type Page } from '@playwright/test';
import { BasicSoundBank } from 'spessasynth_core';

const SOUNDFONT = {
  name: 'Pacote de teste.sf2',
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(BasicSoundBank.getSampleSoundBankFile()),
};

const score = (sound?: object) => ({
  format: 'cifrasync-score',
  version: 1,
  title: 'Com sons',
  key: 'C',
  time: '4/4',
  bpm: 120,
  parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano', sound }],
  measures: Array.from({ length: 4 }, () => ({ notes: { melodia: 'C4/4 E4/4 G4/4 C5/4' } })),
});

/** Conta as notas feitas com o som do app e mede o volume que sai de verdade. */
async function listenOutput(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { appNotes: number; level: () => number };
    w.appNotes = 0;
    w.level = () => 0;
    // o WebKit do Playwright no Windows não tem Web Audio
    if (!('AudioContext' in window)) return;
    // só as notas usam onda própria; os cliques do metrônomo, não
    const setWave = OscillatorNode.prototype.setPeriodicWave;
    OscillatorNode.prototype.setPeriodicWave = function (this: OscillatorNode, wave) {
      w.appNotes++;
      setWave.call(this, wave);
    };
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode) {
        const meter = new AnalyserNode(this.context, { fftSize: 2048 });
        connect.call(this, meter);
        w.level = () => {
          const data = new Float32Array(2048);
          meter.getFloatTimeDomainData(data);
          return Math.max(...data.map(Math.abs));
        };
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
  });
}
/** Pula onde o navegador de teste não tem som. */
async function needsAudio(page: Page) {
  await page.goto('/');
  test.skip(!(await page.evaluate(() => 'AudioContext' in window)), 'navegador sem Web Audio');
}
const appNotes = (page: Page) =>
  page.evaluate(() => (window as unknown as { appNotes: number }).appNotes);
const level = (page: Page) =>
  page.evaluate(() => (window as unknown as { level: () => number }).level());

async function openScore(page: Page, data: object) {
  await page.goto('/importar');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Escolher arquivos' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'teste.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('.score-sheet .vf-stavenote').first()).toBeVisible();
}

async function addFile(page: Page, button = 'Adicionar arquivo') {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).first().click();
  await (await chooser).setFiles(SOUNDFONT);
}

test('importa um arquivo de sons, escolhe um e toca com ele', async ({ page }) => {
  await listenOutput(page);
  await needsAudio(page);
  await openScore(page, score());
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Contar um compasso antes de começar').uncheck();
  await page.getByRole('button', { name: 'Som de Melodia: Piano' }).click();
  const picker = page.getByRole('dialog', { name: 'Som de Melodia' });
  await addFile(page);
  await picker.getByLabel('Buscar som').fill('SÁW');
  await picker.getByRole('button', { name: 'Saw Wave' }).click();
  await expect(picker.getByRole('button', { name: 'Saw Wave' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // o toque já deixa ouvir uma amostra
  await expect.poll(() => level(page)).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Som de Melodia: Saw Wave' })).toBeVisible();

  // recarregar: a escolha e o arquivo continuam
  await page.reload();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect(page.locator('footer').getByText('2/4')).toBeVisible();
  expect(await level(page)).toBeGreaterThan(0.005);
  expect(await appNotes(page)).toBe(0);
  // voltar de compasso continua tocando; pausar cala
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  expect(await level(page)).toBeGreaterThan(0.005);
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect.poll(() => level(page), { timeout: 5000 }).toBeLessThan(0.001);
});

test('em outro aparelho, pede o arquivo e toca com o som do app enquanto isso', async ({
  page,
}) => {
  await listenOutput(page);
  await needsAudio(page);
  await openScore(
    page,
    score({ file: 'outra-versao', fileName: SOUNDFONT.name, preset: '0:0:0', name: 'Saw Wave' }),
  );
  const notice = page.getByText(`Esta partitura usa sons de “${SOUNDFONT.name}”`);
  await expect(notice).toBeVisible();
  await page.getByRole('button', { name: 'Tocar', exact: true }).click();
  await expect.poll(() => appNotes(page)).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pausar' }).click();
  await addFile(page);
  await expect(notice).toHaveCount(0);

  // o arquivo aparece em Ajustes; removido, a conta ainda lembra dele
  await page.goto('/configuracoes');
  await expect(page.getByText('1 som ·')).toBeVisible();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: `Remover ${SOUNDFONT.name}` }).press('Enter');
  await expect(page.getByText('Usado na sua conta, mas não está neste aparelho')).toBeVisible();
});

test('arquivo que não é SoundFont explica o problema', async ({ page }) => {
  await page.goto('/configuracoes');
  const chooser = page.waitForEvent('filechooser');
  // pelo teclado: a prévia do palco fica presa no topo e pode cobrir o botão
  await page.getByRole('button', { name: 'Adicionar arquivo de sons' }).press('Enter');
  await (
    await chooser
  ).setFiles({ name: 'x.sf2', mimeType: 'application/octet-stream', buffer: Buffer.alloc(99) });
  await expect(page.getByText('Este arquivo não é um SoundFont válido')).toBeVisible();
});
