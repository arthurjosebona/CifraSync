import { expect, it } from 'vitest';

import { detectDevice, pickDownloads } from './downloads';

const asset = (name: string) => ({ name, size: 1, browser_download_url: `https://x/${name}` });

it('acha o instalador de cada sistema e prefere o APK definitivo ao de teste', () => {
  const d = pickDownloads({
    tag_name: 'v1.2.3',
    assets: [
      'cifrasync-1.2.3-teste.apk',
      'cifrasync-1.2.3.apk',
      'CifraSync_1.2.3_amd64.AppImage',
      'CifraSync_1.2.3_amd64.AppImage.sig',
      'CifraSync_1.2.3_x64-setup.exe',
      'latest.json',
    ].map(asset),
  });
  expect(d.version).toBe('1.2.3');
  expect(d.android?.url).toBe('https://x/cifrasync-1.2.3.apk');
  expect(d.appImage?.url).toBe('https://x/CifraSync_1.2.3_amd64.AppImage');
  expect(d.windows?.url).toBe('https://x/CifraSync_1.2.3_x64-setup.exe');
  expect(d.deb).toBeUndefined();
});

it('reconhece o aparelho', () => {
  expect(detectDevice('Mozilla/5.0 (Linux; Android 15) Chrome')).toBe('android');
  expect(detectDevice('Mozilla/5.0 (Windows NT 10.0; Win64)')).toBe('windows');
  expect(detectDevice('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux');
  expect(detectDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)')).toBe('ios');
});
