import { describe, expect, it } from 'vitest';

import { isNewer, pickUpdate, type GithubRelease } from './android-update';

const sha = 'a'.repeat(64);
const zip = {
  name: 'cifrasync-telas-1.1.0-ab12cd34.zip',
  browser_download_url: 'https://x/telas.zip',
  digest: `sha256:${sha}`,
};
const apk = { name: 'cifrasync-1.1.0.apk', browser_download_url: 'https://x/app.apk' };
const release = (...assets: GithubRelease['assets'] & object): GithubRelease => ({
  tag_name: 'v1.1.0',
  assets,
});

describe('atualização do app Android', () => {
  it('compara versões por número e ignora o código da parte nativa', () => {
    expect(isNewer('v1.2.10', '1.2.9')).toBe(true);
    expect(isNewer('v1.0.0', '1.0.0+ab12cd34')).toBe(false);
    expect(isNewer('v0.18.0', '1.0.0')).toBe(false);
  });

  it('mesma parte nativa: só as telas', () => {
    expect(pickUpdate(release(apk, zip), '1.0.0', '1.0.0+ab12cd34')).toEqual({
      version: '1.1.0',
      screens: { url: 'https://x/telas.zip', checksum: sha },
      apk: 'https://x/app.apk',
    });
  });

  it('parte nativa diferente, ou APK de antes disto: o APK', () => {
    for (const installed of ['1.0.0+ffffffff', '0.18.0'])
      expect(pickUpdate(release(apk, zip), '0.18.0', installed)).toEqual({
        version: '1.1.0',
        apk: 'https://x/app.apk',
      });
  });

  it('telas sem como conferir não são baixadas', () => {
    for (const digest of [undefined, null, 'md5:abc'])
      expect(
        pickUpdate(release({ ...zip, digest }, apk), '1.0.0', '1.0.0+ab12cd34'),
      ).not.toHaveProperty('screens');
  });

  it('conta a versão das telas em uso, e não a do APK', () => {
    expect(pickUpdate(release(apk, zip), '1.1.0', '1.0.0+ab12cd34')).toBeNull();
  });

  it('release ainda sem arquivos: espera', () => {
    expect(pickUpdate(release(), '1.0.0', '1.0.0+ab12cd34')).toBeNull();
  });
});
