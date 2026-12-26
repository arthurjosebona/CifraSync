/**
 * Sem internet na igreja: depois do primeiro acesso, o app (PWA) abre, mostra a biblioteca e
 * toca no palco com a rede desligada — inclusive recarregando a página.
 *
 * Só no Chromium: o Playwright não controla service workers no WebKit.
 */
import { expect, test } from '@playwright/test';

import { collectErrors, createSetlist, createSong, expectNoAppCrash, longSong } from './helpers';

test.skip(({ browserName }) => browserName !== 'chromium', 'service worker só no Chromium');

test('abre, navega e toca com a rede desligada, mesmo recarregando', async ({ page, context }) => {
  test.setTimeout(90_000);
  const errors = collectErrors(page);

  await page.goto('/');
  // espera o service worker instalar e ativar (arquivos do app no cache). Com registerType
  // "prompt" ele só passa a controlar a página no próximo carregamento — como no uso real.
  await expect(page.getByText('Pronto para usar sem internet.')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);

  const id = await createSong(page, 'Sem Rede', longSong('Offline', 12));
  await createSong(page, 'Outra Sem Rede', 'D   A\nsegunda música');
  const setlistId = await createSetlist(page, 'Missa offline', ['Sem Rede', 'Outra Sem Rede']);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Sem Rede', exact: true })).toBeVisible();

  // rotas carregadas sob demanda também precisam estar no cache
  for (const path of ['/', '/repertorios', '/dicionario', '/configuracoes', `/musicas/${id}`]) {
    await page.goto(path);
    await expectNoAppCrash(page);
    await expect(page.locator('body')).not.toContainText('ERR_INTERNET_DISCONNECTED');
  }

  await page.goto(`/repertorios/${setlistId}`);
  await page.getByRole('button', { name: 'Tocar' }).click();
  await expect(page.locator('header').getByText('Sem Rede', { exact: true })).toBeVisible();
  for (let i = 0; i < 30; i++) await page.keyboard.press('PageDown');
  await expect(page.locator('header').getByText('Outra Sem Rede')).toBeVisible();

  // edição offline fica salva no aparelho
  await page.keyboard.press('Escape');
  await page.goto(`/musicas/${id}/editar`);
  await page.getByLabel('Título').fill('Sem Rede (editada)');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('heading', { name: 'Sem Rede (editada)' })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Sem Rede (editada)').first()).toBeVisible();

  await context.setOffline(false);
  expect(errors).toEqual([]);
});
