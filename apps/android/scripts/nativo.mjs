/**
 * Imprime o código da parte nativa do app: muda quando muda o projeto Android, a configuração do
 * Capacitor ou a versão de um plugin. O app só troca as próprias telas por outras feitas para a
 * mesma parte nativa; se ela mudou, é preciso um APK novo (ADR 0017).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const read = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

// do git, e não do disco: o build cria arquivos, e o Windows troca as quebras de linha
const files = execFileSync('git', ['ls-files', '-s', '--', 'android', 'capacitor.config.ts'], {
  cwd: root,
  encoding: 'utf8',
});
const plugins = Object.keys(read('package.json').dependencies)
  .sort()
  .map((name) => `${name}@${read(`node_modules/${name}/package.json`).version}`);

const hash = createHash('sha256').update([files, ...plugins].join('\n'));
console.log(hash.digest('hex').slice(0, 8));
