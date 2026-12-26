import { expect, type Page } from '@playwright/test';

/** Cria uma música pelo editor (colando o texto) e devolve o id. */
export async function createSong(
  page: Page,
  title: string,
  content: string,
  key = 'G',
): Promise<string> {
  await page.goto('/musicas/nova');
  await page.getByLabel('Título').fill(title);
  await page.getByLabel('Tom', { exact: true }).fill(key);
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.insertText(content);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.waitForURL(/\/musicas\/[0-9a-f-]+$/);
  // espera a tela da música abrir: sair no meio do carregamento interrompe o import da rota
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  return page.url().split('/').pop()!;
}

/** Cria um repertório com as músicas (por título) e momentos ("+ Momento" vira "Intervalo"). */
export async function createSetlist(
  page: Page,
  name: string,
  entries: (string | { moment: true })[],
): Promise<string> {
  await page.goto('/repertorios');
  await page.getByRole('button', { name: 'Novo' }).click();
  await page.getByLabel('Nome (show, ensaio, evento)').fill(name);
  await page.getByRole('button', { name: 'Criar' }).click();
  await page.waitForURL(/\/repertorios\/[0-9a-f-]+$/);
  const search = page.getByPlaceholder('Buscar música na biblioteca');
  for (const e of entries) {
    if (typeof e === 'string') {
      await search.fill(e);
      await page
        .getByRole('button', { name: new RegExp(`^${e}`) })
        .first()
        .click();
      // só aparece na lista depois de salvo: recarregar antes disso perderia o item
      await expect(page.getByRole('link', { name: e, exact: true }).last()).toBeVisible();
    } else {
      await search.fill('');
      await page.getByRole('button', { name: '+ Momento' }).click();
    }
  }
  await search.fill('');
  return page.url().split('/').pop()!;
}

/** Cifra longa o bastante para ocupar várias páginas. */
export function longSong(prefix: string, verses = 14): string {
  const parts: string[] = [];
  for (let i = 1; i <= verses; i++) {
    parts.push('G          D/F#       Em', `${prefix} linha ${i} da canção de teste`);
    if (i % 4 === 0) parts.push('', '[Refrão]');
  }
  return parts.join('\n');
}

/** Junta erros de JavaScript e de console da página para conferir no fim do teste. */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) =>
    errors.push(`pageerror em ${new URL(page.url()).pathname}: ${e.message}`),
  );
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    // sem API no preview estático: falhas de rede da sincronização são esperadas
    if (/\/api\/|Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR/.test(text)) return;
    errors.push(`console em ${new URL(page.url()).pathname}: ${text}`);
  });
  return errors;
}

/**
 * Contador de páginas da música atual. No palco de um repertório o cabeçalho mostra dois
 * contadores (posição no repertório e página): o de página é o último.
 */
export async function stageCounter(page: Page) {
  const text = await page
    .locator('header')
    .getByText(/^\d+\/\d+$/)
    .last()
    .textContent();
  const [cur, total] = text!.split('/').map(Number);
  return { cur: cur!, total: total! };
}

export async function expectNoAppCrash(page: Page) {
  await expect(page.getByText('Unexpected Application Error')).toHaveCount(0);
}
