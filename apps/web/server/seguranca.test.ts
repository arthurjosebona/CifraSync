/**
 * Segurança e validação de entrada da API: o servidor é a última linha de defesa —
 * um app adulterado (ou alguém chamando a API direto) não pode ler nem estragar dados alheios.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createTestApi, type TestApi } from './test-utils.js';

let api: TestApi;
beforeAll(async () => {
  api = await createTestApi();
}, 60_000);
afterAll(async () => {
  await api?.close();
});

const id = () => crypto.randomUUID();
const base = () => ({
  version: 0,
  deleted: false,
  updatedAt: new Date().toISOString(),
  updatedByDevice: 'd',
});
const song = (ownerId: string, over: Record<string, unknown> = {}) => ({
  ...base(),
  id: id(),
  ownerId,
  title: 'Canção',
  artist: '',
  key: 'G',
  capo: 0,
  transpose: 0,
  style: '',
  bpm: null,
  durationSec: null,
  scrollSpeed: null,
  content: 'G\nla',
  chordPrefs: {},
  notes: '',
  ...over,
});
const mut = (table: string, row: Record<string, unknown>, baseVersion = 0, op = 'upsert') => ({
  mid: id(),
  table,
  op,
  rowId: row.id as string,
  baseVersion,
  data: row,
});

async function push(token: string, ...mutations: ReturnType<typeof mut>[]) {
  const r = await api.call('/sync/push', { token, body: { deviceId: 'd', mutations } });
  return r;
}

/** Requisição crua, para controlar cabeçalhos (origem, IP, corpo). */
function raw(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  return api.app.fetch(new Request(`http://localhost:5173/api${path}`, init));
}

describe('cabeçalhos e CORS', () => {
  it('origem desconhecida não recebe permissão de CORS', async () => {
    const res = await raw('/health', { headers: { origin: 'https://site-malicioso.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('origens do app (web, Tauri, Capacitor) recebem permissão com credenciais', async () => {
    for (const origin of ['http://localhost:5173', 'tauri://localhost', 'capacitor://localhost']) {
      const res = await raw('/health', { headers: { origin } });
      expect(res.headers.get('access-control-allow-origin')).toBe(origin);
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    }
  });

  it('respostas saem com cabeçalhos de segurança', async () => {
    const res = await raw('/health');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBeTruthy();
  });
});

describe('autenticação', () => {
  it('token inventado ou adulterado não entra', async () => {
    const { token } = await api.signUp('segtoken');
    for (const t of ['abc', `${token}x`, token.split('').reverse().join('')]) {
      expect((await api.call('/sync/pull', { token: t })).status).toBe(401);
    }
  });

  it('todas as rotas de dados exigem sessão', async () => {
    for (const [path, method] of [
      ['/sync/pull', 'GET'],
      ['/sync/push', 'POST'],
      ['/export', 'GET'],
      ['/users/search?q=abc', 'GET'],
      ['/account', 'DELETE'],
      ['/account/me', 'GET'],
      ['/admin/users', 'GET'],
    ] as const) {
      const res = await raw(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: method === 'POST' ? '{}' : undefined,
      });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('senha errada não entra', async () => {
    await api.signUp('segsenha');
    const r = await api.call('/auth/sign-in/username', {
      body: { username: 'segsenha', password: 'senha-errada-000' },
    });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.headers.get('set-auth-token')).toBeNull();
  });
});

describe('validação de entrada', () => {
  it('JSON quebrado, lote grande demais e corpo acima de 4 MB são recusados', async () => {
    const { token } = await api.signUp('segentrada');
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      origin: 'http://localhost:5173',
    };
    const broken = await raw('/sync/push', { method: 'POST', headers, body: '{"deviceId":' });
    expect(broken.status).toBe(400);

    const many = Array.from({ length: 201 }, () => mut('songs', song(id())));
    expect((await push(token, ...many)).status).toBe(400);

    const huge = await raw('/sync/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({ deviceId: 'd', mutations: [], pad: 'x'.repeat(4 * 1024 * 1024) }),
    });
    expect(huge.status).toBe(413);
  });

  it('cursores inválidos são recusados', async () => {
    const { token } = await api.signUp('segcursor');
    for (const c of ['nao-json', '{"me":-1}', '{"me":1.5}', '{"me":"1"}']) {
      const r = await api.call(`/sync/pull?cursors=${encodeURIComponent(c)}`, { token });
      expect(r.status, c).toBe(400);
    }
  });

  it('campos fora dos limites viram "rejected" sem gravar nada', async () => {
    const { token, userId } = await api.signUp('seglimite');
    const bad = [
      song(userId, { title: '' }),
      song(userId, { title: 'x'.repeat(201) }),
      song(userId, { content: 'x'.repeat(100_001) }),
      song(userId, { capo: 12 }),
      song(userId, { transpose: 99 }),
      song(userId, { bpm: 5 }),
      song(userId, { id: 'nao-e-uuid' }),
    ];
    const r = await push(token, ...bad.map((s) => mut('songs', s)));
    expect(r.status).toBe(200);
    expect(r.json.results.map((x: { status: string }) => x.status)).toEqual(
      bad.map(() => 'rejected'),
    );
    const pulled = await api.call('/sync/pull', { token });
    expect(pulled.json.changes.songs ?? []).toEqual([]);
  });

  it('o cliente não consegue forçar version nem seq', async () => {
    const { token, userId } = await api.signUp('segversao');
    const s = song(userId, { version: 999, seq: 999_999 });
    const r = await push(token, mut('songs', s));
    expect(r.json.results[0].row.version).toBe(1);
    expect(r.json.results[0].row.seq).not.toBe(999_999);
  });

  it('busca de usuário não aceita curingas para listar todo mundo', async () => {
    const { token } = await api.signUp('segbusca');
    await api.signUp('outrapessoa');
    for (const q of ['%%%', '___', '%_%', '\\\\\\']) {
      const r = await api.call(`/users/search?q=${encodeURIComponent(q)}`, { token });
      expect(r.json.users, q).toEqual([]);
    }
  });
});

describe('isolamento entre usuários', () => {
  it('não lê nem rouba a música de outro trocando o dono', async () => {
    const dono = await api.signUp('segdono');
    const intruso = await api.signUp('segintruso');
    const s = song(dono.userId, { title: 'Privada' });
    await push(dono.token, mut('songs', s));

    const pulled = await api.call('/sync/pull', { token: intruso.token });
    expect(pulled.json.changes.songs ?? []).toEqual([]);

    // tenta reescrever o registro dizendo que agora é dele
    const r = await push(intruso.token, mut('songs', { ...s, ownerId: intruso.userId }, 1));
    expect(r.json.results[0].status).toBe('rejected');
    // tenta apagar
    const d = await push(intruso.token, mut('songs', { ...s, deleted: true }, 1, 'delete'));
    expect(d.json.results[0].status).toBe('rejected');
    const exported = await api.call('/export', { token: dono.token });
    expect(exported.json.songs[0]).toMatchObject({ title: 'Privada', deleted: false });
  });

  it('não injeta item no repertório de outro', async () => {
    const dono = await api.signUp('segrep');
    const intruso = await api.signUp('segrepint');
    const setlist = {
      ...base(),
      id: id(),
      ownerId: dono.userId,
      name: 'Missa',
      eventDate: null,
      notes: '',
    };
    await push(dono.token, mut('setlists', setlist));
    const item = {
      ...base(),
      id: id(),
      setlistId: setlist.id,
      kind: 'moment',
      songId: null,
      label: 'Invasão',
      position: 'a0',
      transpose: null,
      note: '',
    };
    const r = await push(intruso.token, mut('setlistItems', item));
    expect(r.json.results[0].status).toBe('rejected');
  });

  it('membro comum não se promove, não toma o grupo e não aceita convite alheio', async () => {
    const dono = await api.signUp('seggrupo');
    const membro = await api.signUp('seggrupom');
    const outro = await api.signUp('seggrupoo');
    const group = { ...base(), id: id(), ownerId: dono.userId, name: 'Coral' };
    const ownerRow = {
      ...base(),
      id: id(),
      groupId: group.id,
      userId: dono.userId,
      role: 'owner',
      status: 'active',
    };
    const memberRow = {
      ...base(),
      id: id(),
      groupId: group.id,
      userId: membro.userId,
      role: 'member',
      status: 'pending',
    };
    const otherRow = {
      ...base(),
      id: id(),
      groupId: group.id,
      userId: outro.userId,
      role: 'member',
      status: 'pending',
    };
    await push(dono.token, mut('groups', group), mut('groupMembers', ownerRow));
    await push(dono.token, mut('groupMembers', memberRow), mut('groupMembers', otherRow));

    const attempts = [
      mut('groupMembers', { ...memberRow, role: 'editor', status: 'active' }, 1),
      mut('groupMembers', { ...memberRow, role: 'owner', status: 'active' }, 1),
      mut('groups', { ...group, ownerId: membro.userId }, 1),
      mut('groups', { ...group, name: 'Tomado' }, 1),
      mut('groupMembers', { ...otherRow, status: 'active' }, 1),
      mut('groupMembers', { ...ownerRow, deleted: true }, 1, 'delete'),
    ];
    for (const a of attempts) {
      const r = await push(membro.token, a);
      expect(r.json.results[0].status, JSON.stringify(a.data)).toBe('rejected');
    }
    // aceitar o próprio convite continua permitido
    const ok = await push(membro.token, mut('groupMembers', { ...memberRow, status: 'active' }, 1));
    expect(ok.json.results[0].status).toBe('ok');
  });
});

describe('limite de requisições', () => {
  const signIn = (ip: string) =>
    raw('/auth/sign-in/username', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:5173',
        'x-forwarded-for': ip,
      },
      body: JSON.stringify({ username: 'ninguem', password: 'qualquer-coisa' }),
    });

  it('tentativas de login em massa do mesmo IP são barradas (429)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 35; i++) statuses.push((await signIn('203.0.113.7')).status);
    expect(statuses.slice(0, 30).every((s) => s !== 429)).toBe(true);
    expect(statuses.slice(30).every((s) => s === 429)).toBe(true);
    // outro IP não é afetado
    expect((await signIn('203.0.113.8')).status).not.toBe(429);
  });

  it('ATENÇÃO: o limite é por IP — aparelhos no mesmo Wi-Fi dividem a cota de 30 logins/min', async () => {
    // Documenta o comportamento: numa igreja, todos saem pelo mesmo IP público. Se a equipe
    // inteira entrar na conta ao mesmo tempo, a partir do 31º pedido de /auth no minuto o
    // servidor responde 429. A sincronização (/sync) não tem esse limite.
    const ip = '198.51.100.20';
    for (let i = 0; i < 30; i++) await signIn(ip);
    expect((await signIn(ip)).status).toBe(429);
  });
});
