import { describe, expect, it } from 'vitest';

import { isProduction } from './producao.js';

describe('trava de produção do teste de carga', () => {
  it.each([
    'https://cifra-sync-blush.vercel.app',
    'https://CIFRA-SYNC-BLUSH.vercel.app/',
    'https://cifra-sync-git-main-equipe.vercel.app',
    'https://cifrasync.vercel.app',
  ])('recusa %s', (url) => {
    expect(isProduction(url)).toBe(true);
  });

  it.each([
    'https://cifra-sync-git-develop-equipe.vercel.app',
    'http://localhost:5173',
    'https://staging.exemplo.app',
  ])('aceita %s', (url) => {
    expect(isProduction(url)).toBe(false);
  });
});
