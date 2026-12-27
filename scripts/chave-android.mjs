/**
 * Cria a chave que assina o APK e a cadastra no GitHub. Roda uma vez só: com a mesma chave em todas
 * as versões, o Android instala a nova por cima, sem apagar nada (ADR 0017).
 *
 *   pnpm chave:android
 *
 * A cópia fica na pasta pessoal, fora do repositório. `--so-gerar <pasta>` só cria os arquivos.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ALIAS = 'cifrasync';
const only = process.argv.indexOf('--so-gerar');
const dir = only > 0 ? process.argv[only + 1] : join(homedir(), 'CifraSync-chave-android');
const keystore = join(dir, 'cifrasync.p12');
const passwordFile = join(dir, 'senha.txt');

function openssl() {
  // no Windows, o openssl vem com o Git e costuma ficar fora do PATH
  const git = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
  const bundled = join(git, '..', '..', 'bin', 'openssl.exe');
  return existsSync(bundled) ? bundled : 'openssl';
}

function create() {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const password = randomBytes(24).toString('hex');
  const key = join(dir, 'chave.pem');
  const cert = join(dir, 'certificado.pem');
  const env = { ...process.env, CHAVE_SENHA: password, MSYS_NO_PATHCONV: '1' };
  const run = (...args) =>
    execFileSync(openssl(), args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
  // a chave em arquivo já sai cifrada com a senha
  run(
    ...['req', '-x509', '-newkey', 'rsa:4096', '-sha256', '-days', '18250'],
    ...['-subj', '/CN=CifraSync', '-passout', 'env:CHAVE_SENHA', '-keyout', key, '-out', cert],
  );
  run(
    ...['pkcs12', '-export', '-name', ALIAS, '-inkey', key, '-in', cert, '-out', keystore],
    ...['-passin', 'env:CHAVE_SENHA', '-passout', 'env:CHAVE_SENHA'],
  );
  writeFileSync(passwordFile, password, { mode: 0o600 });
}

const gh = (args, input) => execFileSync('gh', args, { input, encoding: 'utf8' });

if (only > 0) {
  create();
} else {
  if (gh(['secret', 'list']).includes('ANDROID_KEYSTORE_BASE64')) {
    console.log('A chave já está cadastrada no GitHub. Nada a fazer.');
    process.exit(0);
  }
  // uma tentativa anterior pode ter parado antes do GitHub: usa a mesma chave
  if (!existsSync(passwordFile)) create();
  const password = readFileSync(passwordFile, 'utf8');
  // o arquivo vai por último: é ele que marca que está tudo cadastrado
  for (const [name, value] of [
    ['ANDROID_KEYSTORE_PASSWORD', password],
    ['ANDROID_KEY_PASSWORD', password],
    ['ANDROID_KEY_ALIAS', ALIAS],
    ['ANDROID_KEYSTORE_BASE64', readFileSync(keystore).toString('base64')],
  ])
    gh(['secret', 'set', name], value);
  console.log(`Pronto: a chave está no GitHub.

Guarde uma cópia desta pasta em outro lugar (pendrive, Google Drive):
  ${dir}

Sem ela, quem já instalou o app precisaria desinstalar para receber versões novas.
Não mande esses arquivos para ninguém.`);
}
