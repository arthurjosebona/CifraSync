/** Instaladores da última versão, lidos da release pública no GitHub. */
export const RELEASES_PAGE = 'https://github.com/arthurjosebona/CifraSync/releases/latest';
const RELEASES_API = 'https://api.github.com/repos/arthurjosebona/CifraSync/releases/latest';

export interface Installer {
  url: string;
  size: number;
}

export interface Downloads {
  version: string;
  windows?: Installer;
  android?: Installer;
  appImage?: Installer;
  deb?: Installer;
}

export interface Release {
  tag_name: string;
  assets?: { name: string; size: number; browser_download_url: string }[];
}

export function pickDownloads(release: Release): Downloads {
  const find = (ext: string): Installer | undefined => {
    const matches = (release.assets ?? []).filter((a) => a.name.toLowerCase().endsWith(ext));
    // havendo dois, o definitivo vem antes do de teste
    const a = matches.find((m) => !/teste/i.test(m.name)) ?? matches[0];
    return a && { url: a.browser_download_url, size: a.size };
  };
  return {
    version: release.tag_name.replace(/^v/, ''),
    windows: find('.exe'),
    android: find('.apk'),
    appImage: find('.appimage'),
    deb: find('.deb'),
  };
}

export async function fetchDownloads(): Promise<Downloads> {
  const res = await fetch(RELEASES_API);
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  return pickDownloads((await res.json()) as Release);
}

export type Device = 'windows' | 'android' | 'linux' | 'ios' | 'other';

export function detectDevice(ua: string): Device {
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (/windows/i.test(ua)) return 'windows';
  if (/linux/i.test(ua) && !/cros/i.test(ua)) return 'linux';
  return 'other';
}
