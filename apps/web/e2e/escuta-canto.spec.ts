import { expect, test, type Page } from '@playwright/test';

import { collectErrors } from './helpers';

/** Treino de escuta no celular pequeno. Nenhum teste daqui dá permissão de microfone. */
test.use({ viewport: { width: 360, height: 620 } });

test.beforeEach(async ({ page }) => {
  test.skip(
    await page.evaluate(() => typeof AudioContext === 'undefined'),
    'o WebKit do Playwright no Windows não tem som',
  );
  const notice = page.getByRole('status').filter({ hasText: 'Pronto para usar sem internet.' });
  await page.addLocatorHandler(notice, () =>
    notice.getByRole('button', { name: 'Fechar' }).click(),
  );
});

const options = (page: Page) => page.getByRole('group', { name: 'Resposta' }).getByRole('button');
const hidden = (page: Page) =>
  page.getByRole('img', { name: 'O desenho aparece depois da resposta' });
const drawing = (page: Page) => page.getByRole('img', { name: 'Desenho das notas' });
const open = (page: Page, name: string | RegExp) => page.getByRole('link', { name }).click();

test('responde sem microfone, só vê o desenho depois, e sair no meio não perde nada', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      (window as unknown as { mic: boolean }).mic = true;
      return Promise.reject(new Error('sem microfone'));
    };
  });
  await page.goto('/canto');
  await open(page, 'Treino de escuta');
  await open(page, /^Desenho de três notas/);

  await expect(options(page)).toHaveCount(4);
  await expect(hidden(page)).toBeVisible();
  await expect(drawing(page)).toHaveCount(0);
  // quatro opções e "Ouvir de novo" cabem em 360 × 620, com botões para o polegar
  const fits = async () => {
    for (const b of await page.getByRole('button').all()) {
      const box = (await b.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(620);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    expect(
      await page.evaluate(() => {
        const e = document.scrollingElement!;
        return e.scrollHeight <= innerHeight && e.scrollWidth <= innerWidth;
      }),
    ).toBe(true);
  };
  await fits();
  await page.getByRole('button', { name: 'Ouvir de novo' }).click();
  await expect(hidden(page)).toBeVisible();

  // três respostas; errando, espera a pessoa
  for (let i = 0; i < 3; i++) {
    await options(page).first().click();
    await expect(drawing(page)).toBeVisible();
    await expect(page.getByRole('status')).toContainText(/Certo\.|Era:/);
    await fits();
    await page.getByRole('button', { name: 'Próxima' }).click();
    await expect(hidden(page)).toBeVisible();
  }
  await page.goto('/canto/escuta');
  await expect(page.getByRole('img', { name: /Perguntas por dia.*, 3$/ })).toBeVisible();
  await expect(page.getByText('Você treinou em 1 dos últimos 14 dias.')).toBeVisible();
  expect(await page.evaluate(() => 'mic' in window)).toBe(false);
  expect(errors).toEqual([]);
});

test('a medida não diz se acertou e continua de onde parou', async ({ page }) => {
  await page.goto('/canto/escuta');
  await open(page, 'Medir meu ouvido');
  for (let i = 1; i <= 3; i++) {
    await expect(page.getByText(`Medida, pergunta ${i}`)).toBeVisible();
    await options(page).first().click();
    await expect(page.getByRole('status')).toBeEmpty();
    await expect(drawing(page)).toHaveCount(0);
  }
  await expect(page.getByText('Medida, pergunta 4')).toBeVisible();
  await page.getByRole('button', { name: 'Sair' }).click();
  await open(page, 'Continuar a medida');
  await expect(page.getByText('Medida, pergunta 4')).toBeVisible();
});

test('só ouvir: a resposta demora e aparece sem toque', async ({ page }) => {
  await page.goto('/canto/escuta');
  await open(page, /^Só ouvir/);
  await expect(page.getByRole('heading', { name: 'Responda em pensamento' })).toBeVisible();
  await expect(hidden(page)).toBeVisible();
  await expect(options(page)).toHaveCount(0);
  await expect(drawing(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('status')).toContainText(/Desceu|Subiu|desce|sobe/);
});

test('abre e treina sem internet', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'como em offline.spec.ts');
  await page.goto('/canto/escuta');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await open(page, /^Subiu ou desceu/);
  await options(page).first().click();
  await expect(drawing(page)).toBeVisible();
});

const LEVELS = { direcao: 13, afinacao: 6, segura: 6, junto: 0 };
const progress = (over: Partial<Record<keyof typeof LEVELS, number>> = LEVELS) =>
  JSON.stringify({
    v: 1,
    mods: Object.fromEntries(
      Object.entries(over).map(([k, i]) => [k, { i, melhor: i, n: 40, ok: 28 }]),
    ),
    dias: { '2026-12-01': { n: 40, ok: 28 } },
    testes: [{ data: '2026-12-01', cents: 140 }],
    sessoes: 2,
    cfg: { reg: 'grave', tim: 'piano', vol: 60 },
  });

async function paste(page: Page, text: string) {
  await page.getByLabel('Texto do progresso').fill(text);
  await page.getByRole('button', { name: 'Usar o que colei' }).click();
}

test('aceita o progresso da página de referência e recusa o resto', async ({ page }) => {
  await page.goto('/canto/escuta');
  await paste(page, '{"v":1}');
  await expect(page.getByText('não é um progresso válido')).toBeVisible();
  await paste(page, progress());
  await expect(page.getByText('Progresso somado')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Subiu ou desceu/ })).toContainText('12 cents');
  await expect(page.getByText('1,4 semitom')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Timbre')).toHaveValue('piano');
  await expect(page.getByRole('link', { name: /^Nota longa/ })).toContainText('25 cents');
});

/** Troca a saída de som por uma gravação em memória e mede a altura em dois pontos dela. */
test('som medido: a diferença bate com o nível, com até 2 cents de erro', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'a conta é a mesma; basta um motor');
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.AudioContext = function () {
      const ctx = new OfflineAudioContext(1, 48_000 * 4, 48_000);
      Object.defineProperty(ctx, 'state', { value: 'running' });
      ctx.suspend = () => Promise.resolve();
      w.recording = ctx;
      return ctx;
    };
    w.pitches = async (times: number[]) => {
      const x = (await (w.recording as OfflineAudioContext).startRendering()).getChannelData(0);
      return times.map((t) => {
        const from = Math.round(t * 48_000);
        const size = 4800;
        // período pela autocorrelação; depois, a fase da fundamental em dois instantes
        let lag = 0;
        let best = -Infinity;
        for (let l = 90; l < 600; l++) {
          let s = 0;
          for (let i = 0; i < size; i++) s += x[from + i]! * x[from + i + l]!;
          if (s > best * 1.02) [best, lag] = [s, l];
        }
        const f = 48_000 / lag;
        const phase = (at: number) => {
          let re = 0;
          let im = 0;
          for (let i = 0; i < size; i++) {
            const hann = 1 - Math.cos((2 * Math.PI * i) / size);
            const a = (2 * Math.PI * f * (at + i)) / 48_000;
            re += x[at + i]! * hann * Math.cos(a);
            im -= x[at + i]! * hann * Math.sin(a);
          }
          return Math.atan2(im, re);
        };
        const gap = 960;
        let turn = phase(from + gap) - phase(from);
        turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
        return 1200 * Math.log2(f + (turn * 48_000) / (2 * Math.PI * gap));
      });
    };
  });
  const cases = [
    { name: /^Subiu ou desceu/, cents: 12, at: [0.3, 1.15], up: 'Subiu', down: 'Desceu' },
    { name: /^Voz alta, baixa ou certa/, cents: 12, at: [0.4, 1.7], up: 'Alto', down: 'Baixo' },
    { name: /^Nota longa/, cents: 25, at: [0.3, 2.9], up: 'Subiu', down: 'Caiu' },
  ];
  await page.goto('/canto/escuta');
  await paste(page, progress());
  await expect(page.getByText('Progresso somado')).toBeVisible();
  for (const c of cases) {
    await page.goto('/canto/escuta');
    await open(page, c.name);
    await expect(options(page).first()).toBeEnabled();
    const [a, b] = await page.evaluate(
      (at) => (window as unknown as { pitches(t: number[]): Promise<number[]> }).pitches(at),
      c.at,
    );
    const got = b! - a!;
    await options(page).first().click();
    const good = await options(page).filter({ hasText: '✓' }).textContent();
    const asked = good!.includes(c.up) ? c.cents : good!.includes(c.down) ? -c.cents : 0;
    expect(Math.abs(got - asked), `${String(c.name)}: ${got} em vez de ${asked}`).toBeLessThan(2);
  }
});
