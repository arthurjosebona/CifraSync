import { expect, test } from '@playwright/test';

const API = 'https://api.github.com/repos/arthurjosebona/CifraSync/releases/latest';

test('mostra os links diretos da última versão', async ({ page }) => {
  await page.route(API, (r) =>
    r.fulfill({
      json: {
        tag_name: 'v9.9.9',
        assets: [
          {
            name: 'app.apk',
            size: 6_000_000,
            browser_download_url: 'https://exemplo.test/app.apk',
          },
          {
            name: 'app.exe',
            size: 4_000_000,
            browser_download_url: 'https://exemplo.test/app.exe',
          },
        ],
      },
    }),
  );
  await page.goto('/baixar');
  await expect(page.getByText('versão 9.9.9')).toBeVisible();
  await expect(page.getByRole('link', { name: /Baixar para Android/ })).toHaveAttribute(
    'href',
    'https://exemplo.test/app.apk',
  );
  await expect(page.getByRole('link', { name: /Baixar para Windows/ })).toHaveAttribute(
    'href',
    'https://exemplo.test/app.exe',
  );
});

test('sem resposta do GitHub, avisa e oferece a lista de arquivos', async ({ page }) => {
  await page.route(API, (r) => r.fulfill({ status: 403, json: {} }));
  await page.goto('/baixar');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir a lista de arquivos' }).first()).toBeVisible();
});
