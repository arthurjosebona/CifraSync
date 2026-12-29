/** Progresso da escuta: sai do histórico, por função pura, e aceita o da página de referência. */
import type { Day, ListeningDay, TrainingSession } from '@cifrasync/sync';

import type { EarModuleId } from './content';
import { daysBetween } from './days';
import { perceived } from './diagnose';
import {
  answerModule,
  EAR,
  isEarModule,
  newEarState,
  newModule,
  REGIONS,
  type EarState,
  type EarTest,
  type ModuleState,
  type Region,
} from './ear';
import { sides } from './progress';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v: unknown, max = 1e7) =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max ? v : 0;
const isDay = (v: unknown): v is Day =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

function readModule(id: EarModuleId, v: unknown): ModuleState {
  const m = EAR.modulos.find((x) => x.id === id)!;
  const start = newModule(id);
  if (!isObj(v) || !Number.isInteger(v.i) || !m.niveis[v.i as number]) return start;
  const i = v.i as number;
  const list = (x: unknown) => (Array.isArray(x) ? (x as unknown[]) : []);
  const n = count(v.n);
  return {
    i,
    melhor: Math.max(i, count(v.melhor, m.niveis.length - 1)),
    seguidas: count(v.seguidas, 1),
    dir: v.dir === 1 || v.dir === -1 ? v.dir : 0,
    viradas: list(v.viradas)
      .filter((x): x is number => m.niveis.some((l) => l.valor === x))
      .slice(-6),
    nv: count(v.nv),
    ult: list(v.ult)
      .filter((x): x is number => x === 0 || x === 1)
      .slice(-9),
    respostas: list(v.respostas)
      .filter((x): x is string => typeof x === 'string' && x.length < 20)
      .slice(-3),
    n,
    ok: Math.min(n, count(v.ok)),
  };
}

export interface EarPrefs {
  region: Region;
  timbre: 'varia' | 'piano' | 'flauta' | 'voz';
  /** De 10 a 100. */
  volume: number;
}
export const EAR_DEFAULTS: EarPrefs = { region: 'grave', timbre: 'varia', volume: 60 };
export function readEarPrefs(v: unknown): EarPrefs {
  const p = { ...EAR_DEFAULTS };
  if (!isObj(v)) return p;
  // na página de referência: reg, tim e vol
  const region = v.region ?? v.reg;
  const timbre = v.timbre ?? v.tim;
  const volume = v.volume ?? v.vol;
  if (typeof region === 'string' && Object.hasOwn(REGIONS, region)) p.region = region as Region;
  if (timbre === 'varia' || timbre === 'piano' || timbre === 'flauta' || timbre === 'voz')
    p.timbre = timbre;
  if (typeof volume === 'number' && volume >= 10 && volume <= 100) p.volume = volume;
  return p;
}

/** Lê o progresso de fora, campo a campo; null se não for um progresso. */
export function readEarState(raw: unknown): EarState | null {
  if (!isObj(raw) || raw.v !== 1 || !isObj(raw.mods)) return null;
  const out = newEarState();
  for (const { id } of EAR.modulos) out.mods[id] = readModule(id, raw.mods[id]);
  if (isObj(raw.dias))
    for (const [day, v] of Object.entries(raw.dias))
      if (isDay(day) && isObj(v)) {
        const n = count(v.n, 1e5);
        if (n) out.dias[day] = { n, ok: Math.min(n, count(v.ok)) };
      }
  if (Array.isArray(raw.testes))
    out.testes = (raw.testes as unknown[]).flatMap((t) =>
      isObj(t) && isDay(t.data) && typeof t.cents === 'number' && t.cents > 0 && t.cents <= 1200
        ? [{ data: t.data, cents: t.cents }]
        : [],
    );
  out.sessoes = count(raw.sessoes);
  return out;
}

/** O texto de “Levar o progresso”. */
export function readEarText(text: string): { state: EarState; prefs: EarPrefs | null } | null {
  try {
    const raw: unknown = JSON.parse(text);
    const state = readEarState(raw);
    return state && { state, prefs: isObj(raw) && isObj(raw.cfg) ? readEarPrefs(raw.cfg) : null };
  } catch {
    return null;
  }
}

/**
 * Estado atual, refeito do histórico inteiro. Progresso colado só troca o módulo em que ele tem mais
 * respostas que o daqui: colar duas vezes, ou colar um antigo, não estraga nada.
 */
export function earStateOf(days: readonly ListeningDay[]): EarState {
  const state = newEarState();
  const pasted: { dias: EarState['dias']; testes: EarTest[] } = { dias: {}, testes: [] };
  const testes: EarTest[] = [];
  const events = days
    .flatMap((d) => d.events.map((e) => ({ day: d.day, e })))
    .sort((a, b) => (a.e.at < b.e.at ? -1 : a.e.at > b.e.at ? 1 : 0));
  for (const { day, e } of events) {
    if (e.t === 'resposta') {
      // módulo de uma versão mais nova do app
      if (!isEarModule(e.m)) continue;
      state.mods[e.m] = answerModule(state.mods[e.m], e.m, e.ok, e.r);
      const d = (state.dias[day] ??= { n: 0, ok: 0 });
      d.n++;
      if (e.ok) d.ok++;
    } else if (e.t === 'teste') testes.push({ data: day, cents: e.cents });
    else if (e.t === 'sessao') state.sessoes++;
    else if (e.t === 'progresso') {
      const old = readEarState(e.estado);
      if (!old) continue;
      for (const { id } of EAR.modulos)
        if (old.mods[id].n > state.mods[id].n) state.mods[id] = old.mods[id];
      for (const [d, v] of Object.entries(old.dias))
        if (v.n > (pasted.dias[d]?.n ?? 0)) pasted.dias[d] = v;
      for (const t of old.testes)
        if (!pasted.testes.some((x) => x.data === t.data && x.cents === t.cents))
          pasted.testes.push(t);
      state.sessoes = Math.max(state.sessoes, old.sessoes);
    }
  }
  for (const [d, v] of Object.entries(pasted.dias)) {
    const here = state.dias[d];
    state.dias[d] = here ? { n: here.n + v.n, ok: here.ok + v.ok } : v;
  }
  state.testes = [...pasted.testes, ...testes].sort((a, b) =>
    a.data < b.data ? -1 : a.data > b.data ? 1 : 0,
  );
  return state;
}

export const earTestDue = (s: EarState, today: Day) => {
  const last = s.testes.at(-1);
  return !last || daysBetween(last.data, today) >= EAR.testeACadaDias;
};

// ---------------------------------------------------------------------------
// O que o canto mostrou
// ---------------------------------------------------------------------------

const BY_SIGNAL: Record<string, EarModuleId> = {
  alto: 'afinacao',
  baixo: 'afinacao',
  deslocado: 'afinacao',
  escorregou: 'inicio',
  'caiu-no-fim': 'segura',
  'subiu-no-fim': 'segura',
  'intervalo-largo': 'salto',
  'intervalo-estreito': 'salto',
  contorno: 'desenho',
  'foi-puxado': 'vozes',
};
const REASON: Partial<Record<EarModuleId, string>> = {
  afinacao: 'Cantando, seus erros vão quase todos para o mesmo lado.',
  inicio: 'Cantando, o começo da nota tem saído fora e depois acerta.',
  segura: 'Cantando, a nota longa tem saído do lugar.',
  salto: 'Cantando, os saltos têm saído largos ou curtos.',
  desenho: 'Cantando, o desenho se perde quando a melodia muda de direção.',
  errada: 'O que você julga da sua voz nem sempre bate com a medida.',
  vozes: 'Cantando a duas vozes, você tem ido para a outra.',
};

/** O módulo que combina com o erro mais comum no canto na última semana. */
export function suggestFromVoice(
  sessions: readonly TrainingSession[],
  today: Day,
): { id: EarModuleId; why: string } | null {
  const recent = sessions.filter((s) => daysBetween(s.day, today) <= 7);
  const n = new Map<EarModuleId, number>();
  const add = (id: EarModuleId | undefined) => id && n.set(id, (n.get(id) ?? 0) + 1);
  for (const a of recent.flatMap((s) => s.attempts)) {
    if (a.cause) add(BY_SIGNAL[a.cause]);
    if (a.tip) add(BY_SIGNAL[a.tip]);
    if (perceived(a) === false) add('errada');
  }
  const { above, below } = sides(recent);
  if (Math.max(above, below) < (2 / 3) * (above + below)) n.delete('afinacao');
  const [top] = [...n].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  return top && top[1] >= 3 ? { id: top[0], why: REASON[top[0]]! } : null;
}

export type EarHint = 'medir' | 'direcao' | 'desenho';

/** A linha de Hoje: uma por vez, some ao ser dispensada. */
export function earHint(
  days: readonly ListeningDay[],
  state: EarState,
  session: TrainingSession | undefined,
  today: Day,
): EarHint | null {
  const dismissed = (o: EarHint, since: Day) =>
    days.some((d) => d.day >= since && d.events.some((e) => e.t === 'dispensou' && e.o === o));
  const lost = session?.attempts.filter((a) => a.cause === 'contorno').length ?? 0;
  if (session && lost >= 3 && !dismissed('desenho', session.day)) return 'desenho';
  const test = state.testes.at(-1);
  if (test)
    return test.cents > EAR.sugerirAcimaDeCents && !dismissed('direcao', test.data)
      ? 'direcao'
      : null;
  // o convite para medir vale um dia só
  const invited = days.find((d) => d.events.some((e) => e.t === 'convite'))?.day;
  return (!invited || invited === today) && !dismissed('medir', '') ? 'medir' : null;
}
