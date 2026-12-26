#!/usr/bin/env node
/**
 * Roda a rotina completa de testes em sequência e mostra um resumo no fim.
 *
 *   pnpm test:tudo             tudo: formatação, lint, tipos, unitários/integração, build, e2e e carga
 *   pnpm test:tudo --rapido    sem e2e e sem carga (≈ 1 min) — bom antes de cada commit
 *   pnpm test:tudo --sem-e2e   pula só os testes no navegador
 *
 * Use antes de publicar uma versão e na véspera de usar o app num evento (ver docs/testes).
 */
import { spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const rapido = args.has('--rapido');

const etapas = [
  { nome: 'Formatação (prettier)', cmd: 'pnpm format:check' },
  { nome: 'Lint (eslint)', cmd: 'pnpm lint' },
  { nome: 'Tipos (tsc)', cmd: 'pnpm typecheck' },
  {
    nome: 'Unitários, propriedades, integração, segurança e simulação da missa (vitest)',
    cmd: 'pnpm test',
  },
  { nome: 'Build de produção', cmd: 'pnpm build' },
  {
    nome: 'Funcionais no navegador: palco, ensaio geral, offline (playwright)',
    cmd: 'pnpm test:e2e',
    pular: rapido || args.has('--sem-e2e'),
  },
  {
    nome: 'Carga: 30 músicos × 2 aparelhos sincronizando juntos',
    cmd: 'pnpm test:carga',
    pular: rapido || args.has('--sem-carga'),
  },
];

const resultados = [];
for (const e of etapas) {
  if (e.pular) {
    resultados.push({ ...e, status: 'pulado', ms: 0 });
    continue;
  }
  console.log(`\n\x1b[1m▶ ${e.nome}\x1b[0m  (${e.cmd})\n`);
  const t0 = Date.now();
  const r = spawnSync(e.cmd, { stdio: 'inherit', shell: true });
  resultados.push({ ...e, status: r.status === 0 ? 'ok' : 'FALHOU', ms: Date.now() - t0 });
}

console.log('\n\x1b[1mResumo\x1b[0m');
for (const r of resultados) {
  const icone = r.status === 'ok' ? '\x1b[32m✔' : r.status === 'pulado' ? '\x1b[90m–' : '\x1b[31m✘';
  const tempo = r.ms ? `${(r.ms / 1000).toFixed(0)} s` : '';
  console.log(`${icone} ${r.status.padEnd(7)}\x1b[0m ${r.nome} ${tempo}`);
}
const falhou = resultados.some((r) => r.status === 'FALHOU');
console.log(
  falhou
    ? '\n\x1b[31mHá falhas: não use esta versão no evento antes de corrigir.\x1b[0m'
    : '\n\x1b[32mTudo certo.\x1b[0m Faça também o checklist manual em docs/testes/checklist-dia-do-evento.md',
);
process.exit(falhou ? 1 : 0);
