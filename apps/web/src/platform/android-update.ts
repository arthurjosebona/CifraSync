/**
 * Escolhe como o app do Android se atualiza (ADR 0017). Quase sempre basta trocar as telas, que o
 * app baixa sozinho; só pede um APK novo quando a parte nativa mudou.
 */

export interface GithubRelease {
  tag_name: string;
  assets?: { name: string; browser_download_url: string; digest?: string | null }[];
}

export type AndroidUpdate = {
  version: string;
  /** Telas novas para esta parte nativa. */
  screens?: { url: string; checksum: string };
  /** APK da versão. */
  apk?: string;
};

/** Compara versões semânticas simples (1.2.10 > 1.2.9). */
export function isNewer(latest: string, current: string): boolean {
  const parts = (v: string) => v.replace(/^v/, '').split('+')[0]!.split('.').map(Number);
  const a = parts(latest);
  const b = parts(current);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/**
 * `current`: versão das telas em uso. `apkVersion`: a do APK instalado, que termina com o código da
 * parte nativa ("1.0.0+ab12cd34").
 */
export function pickUpdate(
  release: GithubRelease,
  current: string,
  apkVersion: string,
): AndroidUpdate | null {
  if (!isNewer(release.tag_name, current)) return null;
  const version = release.tag_name.replace(/^v/, '');
  const native = apkVersion.split('+')[1];
  const assets = release.assets ?? [];
  const screens =
    native && assets.find((a) => a.name === `cifrasync-telas-${version}-${native}.zip`);
  const checksum = screens && /^sha256:([0-9a-f]{64})$/.exec(screens.digest ?? '')?.[1];
  const apk = assets.find((a) => a.name.endsWith('.apk'))?.browser_download_url;
  // a release aparece alguns minutos antes dos arquivos: ainda não há o que oferecer
  if (!checksum && !apk) return null;
  return {
    version,
    ...(screens && checksum ? { screens: { url: screens.browser_download_url, checksum } } : {}),
    ...(apk ? { apk } : {}),
  };
}
