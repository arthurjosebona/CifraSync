/* global indexedDB -- usado dentro da página */
/**
 * Atualiza o app instalado num emulador e confere que os dados do aparelho continuam lá.
 * Rode antes: bash apps/web/e2e-android/preparar.sh
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { _android } from '@playwright/test';

const PKG = 'com.cifrasync.app';
const ORIGIN = 'http://127.0.0.1:8099';
const dir = join(import.meta.dirname, '../test-results/android');
const native = readFileSync(join(dir, 'nativo.txt'), 'utf8').trim();
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** O que o "GitHub" do teste publica agora. */
let release = { tag_name: 'v9.0.1', assets: [] };
const publish = (version, assets) => (release = { tag_name: `v${version}`, assets });
const screens = (version) => ({
  name: `cifrasync-telas-${version}-${native}.zip`,
  browser_download_url: `${ORIGIN}/telas-${version}.zip`,
  digest: `sha256:${createHash('sha256')
    .update(readFileSync(join(dir, `telas-${version}.zip`)))
    .digest('hex')}`,
});
const downloads = [];
const server = createServer((req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  if (req.url === '/latest.json') return res.end(JSON.stringify(release));
  downloads.push(req.url);
  res.end(readFileSync(join(dir, req.url.slice(1))));
}).listen(8099, '127.0.0.1');

if (adb('shell', 'pm', 'list', 'packages', PKG).includes(PKG)) adb('uninstall', PKG);
adb('install', join(dir, '9.0.1.apk'));
adb('reverse', 'tcp:8099', 'tcp:8099');
const [device] = await _android.devices();
device.setDefaultTimeout(60_000);

const stop = () => adb('shell', 'am', 'force-stop', PKG);
async function open() {
  stop();
  // a janela fechada ainda aparece na lista por um instante, e seria usada no lugar da nova
  const limit = Date.now() + 30_000;
  while (device.webViews().some((w) => w.pkg() === PKG)) {
    assert(Date.now() < limit, 'o app não fechou');
    await sleep(250);
  }
  adb('shell', 'am', 'start', '-n', `${PKG}/.MainActivity`);
  return page();
}
const page = async () => (await device.webView({ pkg: PKG })).page();

/** Versão em uso, lida em Ajustes, como a pessoa veria. */
async function version(p) {
  await p.getByRole('link', { name: 'Ajustes' }).first().click();
  const text = await p.getByText(/^CifraSync \d+\.\d+\.\d+ · Android/).textContent();
  return /\d+\.\d+\.\d+/.exec(text)[0];
}

const saveData = (p) =>
  p.evaluate(async () => {
    localStorage.setItem('teste', 'fica');
    const db = await new Promise((ok, fail) => {
      const r = indexedDB.open('cifrasync');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key: 'gravacaoDoTeste', value: new Blob(['áudio']) });
    await new Promise((ok, fail) => {
      tx.oncomplete = ok;
      tx.onerror = () => fail(tx.error);
    });
    db.close();
  });
const readData = (p) =>
  p.evaluate(async () => {
    const db = await new Promise((ok, fail) => {
      const r = indexedDB.open('cifrasync');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => fail(r.error);
    });
    const row = await new Promise((ok) => {
      const r = db.transaction('meta').objectStore('meta').get('gravacaoDoTeste');
      r.onsuccess = () => ok(r.result);
    });
    db.close();
    return [localStorage.getItem('teste'), await row?.value.text()];
  });

async function check(step, p, expected) {
  assert.equal(await version(p), expected, step);
  assert.deepEqual(await readData(p), ['fica', 'áudio'], `${step}: dados`);
  console.log(`ok  ${step}`);
}

try {
  let p = await open();
  await p.getByRole('link', { name: 'Ajustes' }).first().waitFor();
  await saveData(p);
  await check('APK instalado', p, '9.0.1');
  // o Chromium leva 5 s para passar as preferências ao disco; fechar à força antes disso as perde
  await sleep(7000);
  await check('reaberto, ainda sem atualizar', await open(), '9.0.1');

  publish('9.0.2', [screens('9.0.2')]);
  p = await open();
  await p.getByText('Versão 9.0.2 pronta').waitFor();
  await p.getByRole('button', { name: 'Usar agora' }).click();
  await sleep(4000);
  await check('telas novas na hora', await page(), '9.0.2');

  await sleep(18_000); // passa do prazo em que telas quebradas seriam desfeitas
  await check('telas novas continuam', await open(), '9.0.2');

  publish('9.0.3', [screens('9.0.3')]);
  p = await open();
  await p.getByText('Versão 9.0.3 pronta').waitFor();
  await open(); // abre as quebradas
  await sleep(20_000);
  await check('telas quebradas: volta para as do APK', await page(), '9.0.1');
  const tries = downloads.filter((d) => d.includes('9.0.3')).length;
  p = await open();
  await sleep(12_000);
  await check('e não insiste nelas', p, '9.0.1');
  assert.equal(downloads.filter((d) => d.includes('9.0.3')).length, tries);

  publish('9.2.0', [
    { ...screens('9.0.2'), name: 'cifrasync-telas-9.2.0-00000000.zip' },
    { name: 'cifrasync-9.2.0.apk', browser_download_url: `${ORIGIN}/9.1.0.apk` },
  ]);
  p = await open();
  await p.getByText('Versão 9.2.0 disponível').waitFor();
  await p.getByRole('button', { name: 'Baixar' }).waitFor();
  console.log('ok  parte nativa mudou: oferece o APK');

  adb('install', '-r', join(dir, '9.1.0.apk'));
  await check('APK novo por cima', await open(), '9.1.0');
} catch (e) {
  execFileSync('bash', [
    '-c',
    `adb exec-out screencap -p > "${dir}/tela.png"; adb logcat -d > "${dir}/logcat.txt"`,
  ]);
  throw e;
} finally {
  server.close();
  await device.close();
}
