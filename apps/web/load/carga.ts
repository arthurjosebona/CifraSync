/**
 * Teste de carga: a equipe inteira sincronizando ao mesmo tempo, por HTTP de verdade.
 *
 *   pnpm --filter @cifrasync/web test:carga                 (servidor local + PGlite em memória)
 *   CARGA_URL=https://staging.exemplo.app pnpm ... test:carga (servidor já no ar — NUNCA produção)
 *
 * Cenário (multiplicado para estressar: o app real sincroniza a cada 15–60 s, aqui ~1 s):
 *   1. preparo   — líder cria grupo, repertório com 15 músicas e convida todos; todos aceitam
 *   2. chegada   — todos os aparelhos abrem o app juntos e baixam tudo (partida a frio)
 *   3. missa     — durante CARGA_SEGUNDOS, cada aparelho puxa mudanças a cada ~1 s; o líder
 *                  edita o repertório a cada 2 s; alguns músicos mudam configurações
 *   4. pico      — CARGA_PICO pedidos simultâneos de uma vez
 *   5. conferência — todo aparelho termina com o repertório idêntico ao do líder
 *
 * Variáveis: CARGA_MUSICOS (30, o máximo de um grupo), CARGA_APARELHOS (2 por músico),
 * CARGA_SEGUNDOS (20), CARGA_PICO (200), CARGA_P95_MS (1000: p95 dos pedidos durante a missa),
 * CARGA_PICO_MS (20000: tempo total do pico), DATABASE_URL (Postgres real em vez do PGlite).
 * Sai com código 1 se houver erro, divergência entre aparelhos ou limite estourado.
 *
 * Observação: o PGlite local atende uma consulta por vez, então o pico local mede o pior caso
 * (fila única). Na Vercel + Neon as funções rodam em paralelo.
 */
import { serve } from '@hono/node-server';

import { createApp } from '../server/app.js';
import { createAuth } from '../server/auth.js';
import { createDb, migrateDb } from '../server/db/client.js';
import { isProduction } from './producao.js';

const MUSICOS = Number(process.env.CARGA_MUSICOS ?? 30);
const APARELHOS = Number(process.env.CARGA_APARELHOS ?? 2);
const SEGUNDOS = Number(process.env.CARGA_SEGUNDOS ?? 20);
const PICO = Number(process.env.CARGA_PICO ?? 200);
const P95_MAX = Number(process.env.CARGA_P95_MS ?? 1000);
const PICO_MAX = Number(process.env.CARGA_PICO_MS ?? 20_000);
const REMOTE = process.env.CARGA_URL?.replace(/\/$/, '');

if (REMOTE && isProduction(REMOTE) && !process.env.CARGA_CONFIRMO_PRODUCAO) {
  console.error('Recusado: CARGA_URL aponta para produção. Use um ambiente de testes.');
  process.exit(2);
}

// ----------------------------------------------------------------------------- servidor
async function startLocal() {
  const handle = await createDb(process.env.DATABASE_URL ?? 'pglite:memory');
  if (handle.kind === 'pglite') await migrateDb(handle);
  const baseURL = 'http://localhost:5173';
  const auth = createAuth(handle.db, {
    secret: 'segredo-do-teste-de-carga-com-tamanho-ok-00',
    baseURL,
  });
  const app = createApp({ db: handle.db, auth, webOrigins: [baseURL] });
  const server = serve({ fetch: app.fetch, port: 0 });
  await new Promise((r) => server.once('listening', r));
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://127.0.0.1:${port}`,
    stop: async () => {
      server.close();
      await handle.close();
    },
  };
}

// ----------------------------------------------------------------------------- métricas
const samples = new Map<string, number[]>();
const errors: string[] = [];

async function call(
  base: string,
  name: string,
  path: string,
  init: { method?: string; body?: unknown; token?: string; ip?: string } = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- respostas livres no script
): Promise<{ status: number; json: any; headers: Headers }> {
  const t0 = performance.now();
  try {
    const res = await fetch(`${base}/api${path}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        // cada músico "vem" de um IP (no local); no remoto o proxy define o IP real
        ...(init.ip && !REMOTE ? { 'x-forwarded-for': init.ip } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    const status = res.status;
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (status >= 400) errors.push(`${name} ${status} ${text.slice(0, 120)}`);
    return { status, json, headers: res.headers };
  } catch (e) {
    errors.push(`${name} rede: ${String(e)}`);
    return { status: 0, json: null, headers: new Headers() };
  } finally {
    const list = samples.get(name) ?? [];
    list.push(performance.now() - t0);
    samples.set(name, list);
  }
}

function pct(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
}

// ----------------------------------------------------------------------------- dados
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const sync = (over: Record<string, unknown>): Record<string, unknown> => ({
  version: 0,
  deleted: false,
  updatedAt: now(),
  updatedByDevice: 'carga',
  ...over,
});
const mut = (table: string, row: Record<string, unknown>, baseVersion = 0) => ({
  mid: id(),
  table,
  op: 'upsert',
  rowId: row.id as string,
  baseVersion,
  data: row,
});

type User = { token: string; userId: string; username: string; ip: string };

async function signUp(base: string, username: string, ip: string): Promise<User> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await call(base, 'cadastro', '/auth/sign-up/email', {
      ip,
      body: {
        email: `${username}@carga.test`,
        password: 'senha-de-carga-123',
        name: username,
        username,
      },
    });
    if (r.status === 200)
      return {
        token: r.headers.get('set-auth-token') ?? r.json.token,
        userId: r.json.user.id,
        username,
        ip,
      };
    if (r.status === 429) {
      errors.pop(); // limite esperado no modo remoto: espera e tenta de novo
      await new Promise((res) =>
        setTimeout(res, Number(r.headers.get('retry-after') ?? 10) * 1000),
      );
      continue;
    }
    break;
  }
  throw new Error(`cadastro de ${username} falhou`);
}

// ----------------------------------------------------------------------------- roteiro
async function main() {
  const local = REMOTE ? null : await startLocal();
  const base = REMOTE ?? local!.url;
  const run = Date.now().toString(36);
  console.log(`Alvo: ${base} — ${MUSICOS} músicos × ${APARELHOS} aparelhos, ${SEGUNDOS}s de missa`);

  // 1. preparo
  const leader = await signUp(base, `lider${run}`, '10.0.0.1');
  const members: User[] = [];
  for (let i = 0; i < MUSICOS - 1; i++)
    members.push(
      await signUp(base, `musico${i}x${run}`, `10.0.${1 + Math.floor(i / 200)}.${(i % 200) + 2}`),
    );

  const groupId = id();
  const setlistId = id();
  const songs = Array.from({ length: 15 }, (_, i) =>
    sync({
      id: id(),
      ownerId: leader.userId,
      title: `Canto ${i + 1}`,
      artist: '',
      key: 'G',
      capo: 0,
      transpose: 0,
      style: '',
      bpm: null,
      durationSec: null,
      scrollSpeed: null,
      content: 'G       D       Em      C\nSenhor, tende piedade de nós\n'.repeat(30),
      chordPrefs: {},
      notes: '',
    }),
  );
  const items = songs.map((s, i) =>
    sync({
      id: id(),
      setlistId,
      kind: 'song',
      songId: s.id,
      label: null,
      position: `a${String.fromCharCode(48 + i)}`,
      transpose: null,
      note: '',
    }),
  );
  const memberRows = members.map((m) =>
    sync({ id: id(), groupId, userId: m.userId, role: 'member', status: 'pending' }),
  );
  const setup = await call(base, 'push', '/sync/push', {
    token: leader.token,
    body: {
      deviceId: 'lider',
      mutations: [
        mut('groups', sync({ id: groupId, ownerId: leader.userId, name: 'Ministério' })),
        mut(
          'groupMembers',
          sync({ id: id(), groupId, userId: leader.userId, role: 'owner', status: 'active' }),
        ),
        ...songs.map((s) => mut('songs', s)),
        mut(
          'setlists',
          sync({
            id: setlistId,
            ownerId: leader.userId,
            name: 'Missa',
            eventDate: null,
            notes: '',
          }),
        ),
        ...items.map((it) => mut('setlistItems', it)),
        ...memberRows.map((m) => mut('groupMembers', m)),
        mut('groupSetlists', sync({ id: id(), groupId, setlistId, addedBy: leader.userId })),
      ],
    },
  });
  const rejected = (setup.json?.results ?? []).filter((r: { status: string }) => r.status !== 'ok');
  if (rejected.length) throw new Error(`preparo recusado: ${JSON.stringify(rejected[0])}`);
  await Promise.all(
    members.map((m, i) =>
      call(base, 'push', '/sync/push', {
        token: m.token,
        body: {
          deviceId: `${m.username}-0`,
          mutations: [mut('groupMembers', { ...memberRows[i], status: 'active' }, 1)],
        },
      }),
    ),
  );

  // aparelhos: cada um com seus cursores
  const everyone = [leader, ...members];
  const devices = everyone.flatMap((u) =>
    Array.from({ length: APARELHOS }, (_, k) => ({
      user: u,
      name: `${u.username}-${k}`,
      cursors: {} as Record<string, number>,
    })),
  );
  const pullUntilDone = async (d: (typeof devices)[number], label: string) => {
    for (let page = 0; page < 50; page++) {
      const r = await call(
        base,
        label,
        `/sync/pull?cursors=${encodeURIComponent(JSON.stringify(d.cursors))}`,
        {
          token: d.user.token,
          ip: d.user.ip,
        },
      );
      if (r.status !== 200) return;
      d.cursors = { ...d.cursors, ...r.json.cursors };
      if (!r.json.hasMore) return;
    }
  };

  // 2. chegada: todos abrem o app ao mesmo tempo
  const t0 = performance.now();
  await Promise.all(devices.map((d) => pullUntilDone(d, 'pull (partida a frio)')));
  console.log(
    `Partida a frio de ${devices.length} aparelhos: ${Math.round(performance.now() - t0)} ms`,
  );

  // 3. missa
  const end = Date.now() + SEGUNDOS * 1000;
  let leaderVersion = 1;
  const leaderLoop = (async () => {
    let n = 0;
    while (Date.now() < end) {
      const item = items[n++ % items.length]!;
      const r = await call(base, 'push (líder edita)', '/sync/push', {
        token: leader.token,
        body: {
          deviceId: 'lider',
          mutations: [mut('setlistItems', { ...item, transpose: (n % 5) - 2 }, leaderVersion)],
        },
      });
      if (r.json?.results?.[0]?.row) item.version = r.json.results[0].row.version;
      leaderVersion = item.version as number;
      await new Promise((res) => setTimeout(res, 2000));
    }
  })();
  const deviceLoops = devices.map(async (d, i) => {
    await new Promise((res) => setTimeout(res, (i * 37) % 1000)); // espalha as partidas
    let k = 0;
    while (Date.now() < end) {
      await pullUntilDone(d, 'pull (durante a missa)');
      if (++k % 10 === 0 && i % 3 === 0) {
        await call(base, 'push (configurações)', '/sync/push', {
          token: d.user.token,
          ip: d.user.ip,
          body: {
            deviceId: d.name,
            mutations: [
              mut(
                'userSettings',
                sync({
                  id: id(),
                  userId: d.user.userId,
                  deviceId: d.name,
                  data: { fontSize: 20 + k },
                }),
              ),
            ],
          },
        });
      }
      await new Promise((res) => setTimeout(res, 800 + Math.random() * 400));
    }
  });
  await Promise.all([leaderLoop, ...deviceLoops]);

  // 4. pico
  const t1 = performance.now();
  await Promise.all(
    Array.from({ length: PICO }, (_, i) => {
      const d = devices[i % devices.length]!;
      return call(
        base,
        'pull (pico)',
        `/sync/pull?cursors=${encodeURIComponent(JSON.stringify(d.cursors))}`,
        {
          token: d.user.token,
          ip: d.user.ip,
        },
      );
    }),
  );
  const picoMs = performance.now() - t1;
  console.log(`Pico de ${PICO} pedidos simultâneos: ${Math.round(picoMs)} ms`);

  // 5. conferência: todo aparelho, baixando do zero, vê o mesmo repertório que o líder
  const snapshot = async (u: User) => {
    const r = await call(base, 'pull (conferência)', '/sync/pull', { token: u.token, ip: u.ip });
    const its = ((r.json?.changes?.setlistItems ?? []) as Record<string, unknown>[])
      .filter((x) => x.setlistId === setlistId && !x.deleted)
      .sort((a, b) => String(a.position).localeCompare(String(b.position)))
      .map((x) => `${x.songId}:${x.transpose}`);
    return its.join(',');
  };
  const reference = await snapshot(leader);
  const diverged: string[] = [];
  for (const m of members) if ((await snapshot(m)) !== reference) diverged.push(m.username);

  // relatório
  console.log('\nEndpoint                              n     p50     p95     p99     máx (ms)');
  let worstP95 = 0;
  for (const [name, xs] of samples) {
    const p95 = pct(xs, 95);
    if (name.includes('durante a missa') || name.includes('líder edita'))
      worstP95 = Math.max(worstP95, p95);
    console.log(
      `${name.padEnd(34)} ${String(xs.length).padStart(5)} ${pct(xs, 50).toFixed(0).padStart(7)} ${p95.toFixed(0).padStart(7)} ${pct(xs, 99).toFixed(0).padStart(7)} ${Math.max(
        ...xs,
      )
        .toFixed(0)
        .padStart(8)}`,
    );
  }
  const total = [...samples.values()].reduce((n, xs) => n + xs.length, 0);
  console.log(
    `\nTotal: ${total} requisições, ${errors.length} erros, p95 na missa ${worstP95.toFixed(0)} ms (limite ${P95_MAX}), pico ${Math.round(picoMs)} ms (limite ${PICO_MAX})`,
  );
  if (errors.length) console.log('Primeiros erros:\n  ' + errors.slice(0, 10).join('\n  '));
  if (diverged.length)
    console.log(`Aparelhos com repertório diferente do líder: ${diverged.join(', ')}`);

  await local?.stop();
  const ok =
    errors.length === 0 &&
    worstP95 <= P95_MAX &&
    picoMs <= PICO_MAX &&
    diverged.length === 0 &&
    reference.length > 0;
  console.log(ok ? '\nRESULTADO: APROVADO' : '\nRESULTADO: REPROVADO');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
