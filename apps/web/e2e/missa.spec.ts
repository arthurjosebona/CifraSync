/**
 * Ensaio geral do dia de uso: monta o repertório de uma missa pela interface e toca do
 * começo ao fim com o pedal (PageDown/PageUp), como o músico faria no altar.
 */
import { expect, test } from '@playwright/test';

import {
  collectErrors,
  createSetlist,
  createSong,
  expectNoAppCrash,
  longSong,
  stageCounter,
} from './helpers';

const CANTOS = [
  { title: 'Entrada Vinde', content: longSong('Vinde todos', 10), key: 'D' },
  { title: 'Piedade', content: 'Em    C     D\nSenhor, tende piedade de nós', key: 'Em' },
  { title: 'Gloria a Deus', content: longSong('Glória', 16), key: 'G' },
  { title: 'Aclamacao', content: 'A    D    E\nAleluia, aleluia', key: 'A' },
  { title: 'Ofertorio', content: longSong('Sobe a nós', 6), key: 'F' },
  { title: 'Santo', content: 'G       C      D\nSanto, santo, santo', key: 'G' },
  { title: 'Comunhao', content: longSong('Provai e vede', 12), key: 'D' },
  { title: 'Final Maria', content: 'E     B     C#m\nMaria, mãe de Jesus', key: 'E' },
];

test.describe.configure({ mode: 'serial' });

test('missa completa: toca todos os cantos em ordem só com o pedal, sem erros', async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  // registra os pedidos de "tela sempre acesa" (Wake Lock) feitos pelo palco
  await page.addInitScript(() => {
    const w = window as unknown as { __wake: string[] };
    w.__wake = [];
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async () => {
          w.__wake.push('request');
          const sentinel = new EventTarget() as EventTarget & { release(): Promise<void> };
          sentinel.release = async () => {
            w.__wake.push('release');
          };
          return sentinel;
        },
      },
    });
  });

  for (const c of CANTOS) await createSong(page, c.title, c.content, c.key);
  await createSetlist(page, 'Missa de Domingo', [
    CANTOS[0]!.title,
    CANTOS[1]!.title,
    CANTOS[2]!.title,
    { moment: true },
    ...CANTOS.slice(3).map((c) => c.title),
  ]);

  // os dados ficam no aparelho: recarregar não perde nada
  await page.reload();
  await expect(page.getByRole('link', { name: CANTOS.at(-1)!.title })).toBeVisible();

  await page.getByRole('button', { name: 'Tocar' }).click();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('header').getByText(CANTOS[0]!.title)).toBeVisible();

  // avança com o pedal até o fim, anotando cada música que aparece
  const seen: string[] = [];
  for (let presses = 0; presses < 200; presses++) {
    const title = await Promise.any(
      CANTOS.map(async (c) => {
        await page.locator('header').getByText(c.title, { exact: true }).waitFor({ timeout: 2000 });
        return c.title;
      }),
    );
    if (seen.at(-1) !== title) seen.push(title);
    const { cur, total } = await stageCounter(page);
    if (title === CANTOS.at(-1)!.title && cur === total) break;
    await page.keyboard.press('PageDown');
  }
  expect(seen).toEqual(CANTOS.map((c) => c.title));
  await expectNoAppCrash(page);

  // o pedal de voltar retorna até o começo
  for (let i = 0; i < 200; i++) {
    if (await page.locator('header').getByText(CANTOS[0]!.title, { exact: true }).isVisible()) {
      const { cur } = await stageCounter(page);
      if (cur === 1) break;
    }
    await page.keyboard.press('PageUp');
  }
  await expect(page.locator('header').getByText(CANTOS[0]!.title)).toBeVisible();

  const wake = await page.evaluate(() => (window as unknown as { __wake: string[] }).__wake);
  expect(wake).toContain('request');

  // Esc sai do palco e solta a tela. No Safari (WebKit) o primeiro Esc só sai da tela cheia —
  // o navegador não repassa a tecla à página — e o segundo sai do palco.
  await page.keyboard.press('Escape');
  if (browserName === 'webkit') {
    await expect(page.locator('.stage')).toHaveCount(1);
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('.stage')).toHaveCount(0);
  const wakeAfter = await page.evaluate(() => (window as unknown as { __wake: string[] }).__wake);
  expect(wakeAfter).toContain('release');

  expect(errors).toEqual([]);
});

test('toques rápidos e repetidos (nervosismo no pedal) não quebram o palco', async ({ page }) => {
  test.slow(); // são 240 teclas seguidas; no WebKit passa de 30 s em máquinas mais lentas
  const errors = collectErrors(page);
  const a = 'Rapida A';
  const b = 'Rapida B';
  await createSong(page, a, longSong('A', 20));
  await createSong(page, b, longSong('B', 20));
  await createSetlist(page, 'Teste de pedal', [a, b, a]);
  await page.getByRole('button', { name: 'Tocar' }).click();
  await page.evaluate(() => document.fonts.ready);
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 40; i++) await page.keyboard.press('PageDown', { delay: 5 });
    for (let i = 0; i < 40; i++) await page.keyboard.press('PageUp', { delay: 5 });
  }
  // transposições em sequência também
  for (let i = 0; i < 30; i++) await page.keyboard.press(i % 2 ? '+' : '-');
  await page.keyboard.press('0');
  await expectNoAppCrash(page);
  const { cur, total } = await stageCounter(page);
  expect(cur).toBeGreaterThanOrEqual(1);
  expect(cur).toBeLessThanOrEqual(total);
  expect(errors).toEqual([]);
});

test.describe('celular deitado', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true });

  test('palco funciona em tela pequena: toque avança e volta, letra não é cortada', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    const id = await createSong(page, 'Celular', longSong('Celular', 12));
    await page.goto(`/palco/musica/${id}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const { total } = await stageCounter(page);
    expect(total).toBeGreaterThan(1);

    const area = page.locator('.stage .flex.h-full').last();
    const box = (await area.boundingBox())!;
    await area.tap({ position: { x: box.width * 0.9, y: box.height / 2 } });
    await expect(page.locator('header').getByText(/^2\/\d+$/)).toBeVisible();
    await page.waitForTimeout(400);
    await area.tap({ position: { x: box.width * 0.1, y: box.height / 2 } });
    await expect(page.locator('header').getByText(/^1\/\d+$/)).toBeVisible();

    // nenhuma linha passa da borda de baixo da área visível em nenhuma página
    for (let p = 0; p < total; p++) {
      const overflow = await page.evaluate(() => {
        const pages = [...document.querySelectorAll('.stage .flex.h-full > .song')];
        return pages.some((el) => el.scrollHeight > el.clientHeight + 2);
      });
      expect(overflow, `página ${p + 1}`).toBe(false);
      await page.keyboard.press('ArrowRight');
    }
    expect(errors).toEqual([]);
  });
});
