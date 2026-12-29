/**
 * Motor do treino: do conteúdo, do perfil e do histórico sai o treino do dia. Mesmas entradas,
 * mesmo treino. O estado de cada exercício é calculado do histórico, nunca guardado.
 */
import type {
  Day,
  InitialTest,
  StagePart,
  StageTest,
  TrainingAttempt,
  TrainingBlock,
  TrainingBlockId,
  TrainingProfile,
  TrainingRecord,
  TrainingSession,
  VoiceMeasure,
} from '@cifrasync/sync';

import {
  CONTENT,
  getItem,
  getTechnique,
  PARAMS,
  ALL_TRACKS,
  requiredOf,
  type Item,
  type TrackSession,
} from './content';
import { addDays, daysBetween, weekday } from './days';
import { opposite } from './duo';
import { healthGate, type Gate } from './health';
import { suggestHome, type Voice } from './tone';

export interface History {
  profile: TrainingProfile;
  records: readonly TrainingRecord[];
  /** Da mais antiga para a mais nova. */
  sessions: readonly TrainingSession[];
}
/** Itens cuja partitura está à mão (as da biblioteca podem faltar). */
export type Available = (item: Item) => boolean;

// ---------------------------------------------------------------------------
// Medidas
// ---------------------------------------------------------------------------

const inits = (records: readonly TrainingRecord[]) =>
  records.filter((r): r is InitialTest => r.kind === 'inicial');
const measures = (records: readonly TrainingRecord[]) =>
  records.filter((r): r is VoiceMeasure => r.kind === 'voz');

export interface KnownVoice extends Voice {
  head?: number;
  break?: number;
}

/** Medidas em vigor. Duas tomadas próximas: vale a mais cautelosa. */
export function voiceOf(records: readonly TrainingRecord[]): KnownVoice | null {
  const all = measures(records);
  const pick = (k: 'low' | 'chest' | 'head' | 'break', f: (...n: number[]) => number) => {
    const known = all.filter((m) => m[k] !== undefined);
    const near = known.filter((m) => daysBetween(m.day, known.at(-1)!.day) <= 30).slice(-2);
    return near.length ? f(...near.map((m) => m[k]!)) : undefined;
  };
  const low = pick('low', Math.max);
  const chest = pick('chest', Math.min);
  if (low === undefined || chest === undefined) return null;
  const head = pick('head', Math.min);
  const brk = pick('break', Math.min);
  return {
    low,
    chest,
    ...(head === undefined ? {} : { head }),
    ...(brk === undefined ? {} : { break: brk }),
  };
}

export const homeOf = (profile: TrainingProfile, voice: Voice | null) =>
  profile.home ?? (voice ? suggestHome(voice).shift : 0);

/** O que falta da etapa 0, no primeiro e no segundo dia. */
export type Step0 = 'saude' | 'som' | 'extensao' | 'quebra' | 'tom' | 'teste';
export function stage0(h: History): { ready: boolean; day: 1 | 2; missing: Step0[] } {
  const { profile, records } = h;
  if (profile.entry === 'informado')
    return { ready: !!voiceOf(records) && inits(records).length > 0, day: 1, missing: [] };
  const days = (test: (r: TrainingRecord) => boolean) =>
    new Set(records.filter((r) => r.origin === 'medido' && test(r)).map((r) => r.day)).size;
  const done: Record<Exclude<Step0, 'saude' | 'som'>, number> = {
    extensao: days((r) => r.kind === 'voz' && r.low !== undefined && r.chest !== undefined),
    quebra: days((r) => r.kind === 'voz' && r.break !== undefined),
    tom: days((r) => r.kind === 'voz' && r.home !== undefined),
    teste: days((r) => r.kind === 'inicial'),
  };
  const steps = Object.keys(done) as (keyof typeof done)[];
  const first: Step0[] = [
    ...(profile.screened ? [] : (['saude'] as const)),
    ...(profile.soundChecked ? [] : (['som'] as const)),
    ...steps.filter((s) => done[s] < 1),
  ];
  if (first.length) return { ready: false, day: 1, missing: first };
  const second = steps.filter((s) => done[s] < 2);
  return { ready: !second.length, day: 2, missing: second };
}

// ---------------------------------------------------------------------------
// Estado dos itens
// ---------------------------------------------------------------------------

export type ItemStatus = 'novo' | 'aprendendo' | 'firme' | 'retido';
export interface ItemState {
  status: ItemStatus;
  /** Já firmou alguma vez: vence a sessão da trilha mesmo que depois caia. */
  everFirm: boolean;
  firmDay: Day | null;
  retainedDay: Day | null;
  lastCold: Day | null;
  coldFails: number;
  tries: number;
  passes: number;
  /** Tom mais agudo em que passou. */
  bestShift: number | null;
}
const FRESH: ItemState = {
  status: 'novo',
  everFirm: false,
  firmDay: null,
  retainedDay: null,
  lastCold: null,
  coldFails: 0,
  tries: 0,
  passes: 0,
  bestShift: null,
};

/** Tentativa que conta como tal: microfone mudo não é erro. */
export const heard = (a: TrainingAttempt) => a.cause !== 'nao-cantada';
const counts = (a: TrainingAttempt) => heard(a) && !a.practice && a.block !== 'teste';

const { tentativas: WINDOW, acertos: HITS } = PARAMS.janela;
export const isFirm = (passes: readonly boolean[]) =>
  passes.slice(-WINDOW).filter(Boolean).length >= HITS;

export function itemStates(
  sessions: readonly TrainingSession[],
  /** Itens dados como sabidos na entrada: um acerto a frio basta para firmar. */
  review: readonly string[] = [],
): Map<string, ItemState> {
  const out = new Map<string, ItemState>();
  for (const s of sessions) {
    const window = new Map<string, boolean[]>();
    for (const a of s.attempts) {
      if (!counts(a)) continue;
      const st = { ...(out.get(a.itemId) ?? FRESH) };
      st.tries++;
      if (a.passed) {
        st.passes++;
        st.bestShift = Math.max(st.bestShift ?? -Infinity, a.shift);
      }
      if (st.status === 'novo') st.status = 'aprendendo';
      if (a.block === 'frio') {
        st.lastCold = s.day;
        if (!a.passed) {
          st.coldFails++;
          if (st.coldFails >= 2) st.status = 'aprendendo';
        } else {
          st.coldFails = 0;
          const known = !st.everFirm && review.includes(a.itemId);
          if (known || (st.firmDay && st.firmDay < s.day)) {
            st.status = 'retido';
            st.retainedDay ??= s.day;
          }
          if (known) {
            st.everFirm = true;
            st.firmDay = s.day;
          }
        }
      }
      const list = [...(window.get(a.itemId) ?? []), a.passed];
      window.set(a.itemId, list);
      if (isFirm(list) && st.status !== 'retido' && st.status !== 'firme') {
        st.status = 'firme';
        st.everFirm = true;
        st.firmDay = s.day;
        st.coldFails = 0;
      }
      out.set(a.itemId, st);
    }
  }
  return out;
}
export const stateOf = (states: Map<string, ItemState>, id: string) => states.get(id) ?? FRESH;

// ---------------------------------------------------------------------------
// Trilha
// ---------------------------------------------------------------------------

export interface Track {
  stage: Stage;
  sequence: TrackSession[];
  review: string[];
}

/** Etapas com trilha e teste. */
export type Stage = 1 | 2;
const passedDays = (records: readonly TrainingRecord[], stage: Stage) => {
  const out = new Map<number, Day>();
  for (const r of records)
    if (r.kind === 'etapa' && r.stage === stage && r.passed && !out.has(r.part))
      out.set(r.part, r.day);
  return out;
};
const passedStage = (records: readonly TrainingRecord[], stage: Stage) =>
  CONTENT.testes[stage - 1]!.dias.every((_, i) => passedDays(records, stage).has(i));
/** Etapa em que a pessoa treina. Depois da última com trilha, fica nela, em manutenção. */
export const stageOf = (records: readonly TrainingRecord[]): Stage =>
  passedStage(records, 1) ? 2 : 1;

/** Por onde a pessoa começa. Depois do início, um teste novo não muda a trilha. */
export function trackOf(h: Pick<History, 'records' | 'sessions'>): Track | null {
  const tests = inits(h.records);
  const began = h.sessions.find((s) => s.trackId)?.startedAt;
  const test =
    (began ? tests.filter((t) => t.createdAt <= began).at(-1) : undefined) ??
    (began ? tests[0] : tests.at(-1));
  if (!test) return null;
  const { reforco, padrao, etapa2 } = CONTENT.trilhas;
  const begun = (first: Track): Track =>
    stageOf(h.records) === 2 ? { ...first, stage: 2, sequence: etapa2 } : first;
  const right = (test.right * PARAMS.totalTesteInicial) / test.total;
  if (right < PARAMS.trilhaReforcoAbaixoDe)
    return begun({ stage: 1, sequence: [...reforco, ...padrao.slice(1)], review: [] });
  if (right < PARAMS.atalhoAPartirDe) return begun({ stage: 1, sequence: padrao, review: [] });
  return begun({ stage: 1, sequence: padrao.slice(1), review: padrao[0]!.novo });
}

export interface Position {
  /** Sessão da trilha a fazer; null = a trilha acabou. */
  current: TrackSession | null;
  /** Vezes que ela já foi feita. */
  repeats: number;
  /** Itens que a trilha deixou para trás sem firmar. */
  stuck: string[];
  /** Exigidos que faltam na biblioteca. */
  missing: Item[];
}

export function position(
  track: Track,
  sessions: readonly TrainingSession[],
  states: Map<string, ItemState>,
  available: Available,
): Position {
  const missing = requiredOf(track.stage).filter(
    (i) => !available(i) && !stateOf(states, i.id).everFirm,
  );
  const stuck: string[] = [];
  for (const ts of track.sequence) {
    const done = sessions.filter((s) => s.trackId === ts.id && s.attempts.some(heard));
    const open = ts.novo.filter((id) => {
      const item = getItem(id);
      return item && available(item) && !stateOf(states, id).everFirm;
    });
    const has = ts.novo.some((id) => available(getItem(id)!));
    // sem item novo (consolidação ou música que falta na biblioteca): vence ao ser feita
    if (has ? !open.length : done.some((s) => s.endedAt)) continue;
    if (done.length >= PARAMS.sessoesParadoParaSeguir && open.length) {
      stuck.push(...open);
      continue;
    }
    return { current: ts, repeats: done.length, stuck, missing };
  }
  return { current: null, repeats: 0, stuck, missing };
}

// ---------------------------------------------------------------------------
// Teste da etapa
// ---------------------------------------------------------------------------

const PARTS: Record<Stage, StagePart[]> = {
  1: ['melodia', 'mover', 'segurar'],
  2: ['musica', 'canone'],
};
/** Treino da parte que falhou antes de refazer. */
const FOCUS: Record<StagePart, string[]> = {
  melodia: ['cinco-ziguezague', 'cinco-volta', 'saltos-descendo', 'saltos-subindo'],
  mover: ['pedal-14-mover', 'pedal-15-mover', 'pedal-16-mover'],
  segurar: ['pedal-14-segurar', 'pedal-15-segurar', 'pedal-16-segurar'],
  musica: ['noite-nu', 'noite-letra', 'seis-descida', 'nasal-a', 'nasal-b'],
  canone: ['canone-curto-primeiro', 'canone-curto-segundo', 'noite-primeiro', 'noite-segundo'],
};

export interface StageStatus {
  stage: Stage;
  passed: boolean;
  /** Todos os itens exigidos firmaram. */
  unlocked: boolean;
  /** Qual partitura vem agora. */
  part: number;
  retest: boolean;
  /** Pode ser feito hoje. */
  open: boolean;
  /** Dia em que reabre depois de uma falha. */
  opensOn: Day | null;
  failed: StagePart[];
}

export function stageStatus(
  records: readonly TrainingRecord[],
  states: Map<string, ItemState>,
  today: Day,
  stage: Stage = stageOf(records),
): StageStatus {
  const tests = records.filter((r): r is StageTest => r.kind === 'etapa' && r.stage === stage);
  const passes = passedDays(records, stage);
  const total = CONTENT.testes[stage - 1]!.dias.length;
  const part = Array.from({ length: total }, (_, i) => i).find((i) => !passes.has(i)) ?? total;
  const passed = part === total;
  const unlocked = passed || requiredOf(stage).every((i) => stateOf(states, i.id).everFirm);
  const last = tests.at(-1);
  const failed = last && !last.passed ? last.failed : [];
  const opensOn = last && !last.passed ? addDays(last.day, 7) : null;
  // dois testes no mesmo dia não valem como dois dias
  const sameDay = last?.day === today;
  return {
    stage,
    passed,
    unlocked,
    part,
    retest: tests.some((t) => t.part === part),
    open: unlocked && !passed && !sameDay && (!opensOn || opensOn <= today),
    opensOn: opensOn && opensOn > today ? opensOn : null,
    failed: failed.length ? failed : last && !last.passed ? PARTS[stage] : [],
  };
}

// ---------------------------------------------------------------------------
// Escolhas
// ---------------------------------------------------------------------------

/** Sorteio com a data como semente: reabrir o app não muda o treino. */
export function seeded(text: string): () => number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Extra com melodias que a pessoa nunca ouviu. Não é item: não firma nem entra na mistura. */
export const SURPRISE = 'melodia-surpresa';

/** Notas certas em melodias novas e nos itens da mesma época; null sem melodias novas. */
export function surpriseScore(sessions: readonly TrainingSession[]) {
  const sum = (list: readonly TrainingAttempt[]) => ({
    right: list.reduce((n, a) => n + a.right, 0),
    of: list.reduce((n, a) => n + a.total, 0),
  });
  const heardNotes = sessions.flatMap((s) => s.attempts.filter((a) => heard(a) && a.notes.length));
  const fresh = heardNotes.filter((a) => a.itemId === SURPRISE).slice(-9);
  if (!fresh.length) return null;
  const known = heardNotes.filter(
    (a) => a.itemId !== SURPRISE && a.firmBars === undefined && a.at >= fresh[0]!.at,
  );
  return { fresh: sum(fresh), known: sum(known) };
}
const memorized = (sessions: readonly TrainingSession[], today: Day) => {
  const s = surpriseScore(sessions.filter((x) => daysBetween(x.day, today) <= 28));
  if (!s || s.fresh.of < 15 || s.known.of < 15) return false;
  return s.known.right / s.known.of - s.fresh.right / s.fresh.of >= 0.25;
};

/** Itens cantados nas últimas duas semanas, do pior para o melhor. */
export function weakest(sessions: readonly TrainingSession[], today: Day, days = 14): string[] {
  const rate = new Map<string, { n: number; ok: number }>();
  for (const s of sessions) {
    if (daysBetween(s.day, today) > days) continue;
    for (const a of s.attempts) {
      if (!heard(a) || a.block === 'teste' || !a.notes.length || !getItem(a.itemId)) continue;
      const r = rate.get(a.itemId) ?? { n: 0, ok: 0 };
      rate.set(a.itemId, { n: r.n + 1, ok: r.ok + (a.passed ? 1 : 0) });
    }
  }
  return [...rate]
    .sort(([a, x], [b, y]) => x.ok / x.n - y.ok / y.n || (a < b ? -1 : 1))
    .map(([id]) => id);
}

/** Causa ou dica mais comum na última semana. */
export function commonSignal(sessions: readonly TrainingSession[], today: Day): string | null {
  const n = new Map<string, number>();
  for (const s of sessions)
    if (daysBetween(s.day, today) <= 7)
      for (const a of s.attempts)
        for (const x of [a.cause, a.tip])
          if (x && x !== 'nao-cantada') n.set(x, (n.get(x) ?? 0) + 1);
  return [...n].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]?.[0] ?? null;
}

/** O mesmo problema em três dias de duas semanas: a técnica dele vem na próxima vez. */
function askedTechnique(
  troubles: TrainingProfile['troubles'],
  sessions: readonly TrainingSession[],
  today: Day,
  stage: number,
): string | null {
  const days = new Map<string, Day[]>();
  for (const t of troubles ?? [])
    if (daysBetween(t.day, today) <= 14 && !days.get(t.id)?.includes(t.day))
      days.set(t.id, [...(days.get(t.id) ?? []), t.day]);
  for (const [id, list] of days) {
    const technique = CONTENT.problemas
      .find((p) => p.id === id)
      ?.tecnicas.find((t) => (getTechnique(t)?.etapa ?? 9) <= stage);
    const third = list.sort()[2];
    if (technique && third && !sessions.some((s) => s.technique === technique && s.day >= third))
      return technique;
  }
  return null;
}

/** Mais de uma técnica para o mesmo erro: uma por semana, na ordem. */
function rotate(ids: readonly string[], sessions: readonly TrainingSession[], today: Day): string {
  const used = sessions.filter((s) => s.technique && ids.includes(s.technique));
  const last = used.at(-1);
  if (!last || daysBetween(last.day, today) > 21) return ids[0]!;
  const since = used.findLastIndex((s) => s.technique !== last.technique) + 1;
  const at = ids.indexOf(last.technique!);
  return ids[daysBetween(used[since]!.day, today) >= 7 ? (at + 1) % ids.length : at]!;
}

/** A técnica da trilha; se a sessão se arrasta, a que o erro pede ou a menos vista. */
export function pickTechnique(
  planned: string | null,
  repeats: number,
  sessions: readonly TrainingSession[],
  today: Day,
  stage: number = 1,
  troubles?: TrainingProfile['troubles'],
): string {
  const asked = askedTechnique(troubles, sessions, today, stage);
  if (asked) return asked;
  if (planned && repeats < 3) return planned;
  const signal = commonSignal(sessions, today);
  const open = CONTENT.tecnicas.filter((t) => t.etapa <= stage);
  const bySignal = open.filter((t) => signal && t.sinais.includes(signal)).map((t) => t.id);
  if (bySignal.length) return rotate(bySignal, sessions, today);
  const seen = (id: string) => sessions.findLast((s) => s.technique === id)?.day ?? '';
  return open.reduce((a, b) => (seen(b.id) < seen(a.id) ? b : a)).id;
}

const minutes = (id: TrainingBlockId) => CONTENT.blocos.find((b) => b.id === id)?.minutos ?? 5;
/** Região média, para dia leve: graus 1 a 3. */
const GENTLE = ['nota-limpa-facil', 'par-3-1', 'tres-1-3-2'];

export interface DayPlan {
  kind: TrainingSession['kind'];
  trackId: string | null;
  blocks: TrainingBlock[];
  technique: string | null;
  bump: number;
  /** "Par 3-1 e Par 2-4" */
  focus: string;
  why: string;
}

export const itemNames = (ids: readonly string[]) => {
  const names = ids.map((id) => getItem(id)?.nome ?? id);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : (names[0] ?? '');
};

const gapBefore = (sessions: readonly TrainingSession[], today: Day) => {
  const last = sessions.findLast((s) => s.attempts.length);
  return last ? daysBetween(last.day, today) : 0;
};

export const measureDue = (h: History, today: Day): boolean => {
  const last = inits(h.records).at(-1);
  if (!last) return true;
  return (
    daysBetween(last.day, today) >= PARAMS.intervaloEntreMedidasDias ||
    gapBefore(h.sessions, today) >= 21
  );
};

/** Treino do dia. `h.sessions` só com dias anteriores: a sessão de hoje já tem o seu plano salvo. */
export function planDay(
  h: History,
  today: Day,
  gate: Gate,
  available: Available,
  short = false,
): DayPlan {
  const track = trackOf(h);
  const states = itemStates(h.sessions, track?.review);
  const warm: TrainingBlock = { id: 'aquecimento', minutes: minutes('aquecimento'), items: [] };
  const usable = (id: string) => {
    const item = getItem(id);
    return !!item && available(item);
  };
  const rest = {
    trackId: null,
    technique: null,
    bump: 0,
  };
  if (gate.load === 'nenhuma')
    return { ...rest, kind: 'nenhuma', blocks: [], focus: 'Descanso da voz', why: gate.why ?? '' };
  if (gate.load === 'canudo')
    return {
      ...rest,
      kind: 'leve',
      blocks: [{ ...warm, minutes: 8 }],
      focus: 'Só canudo',
      why: gate.why ?? '',
    };
  if (gate.load === 'leve') {
    const sing = gate.step === 2 ? 10 : 5;
    return {
      ...rest,
      kind: 'leve',
      blocks: [
        { ...warm, minutes: 5 },
        { id: 'misturar', minutes: sing, items: GENTLE.filter(usable) },
      ],
      focus: 'Treino leve',
      why: gate.why ?? '',
    };
  }

  const pos = track && position(track, h.sessions, states, available);
  const cold = coldItem(states, today, track?.review ?? [], usable, h.profile.homeSince);
  const gap = gapBefore(h.sessions, today);
  const back = gap >= 7;
  const lastPedal = () =>
    CONTENT.itens.filter((i) => i.papel && usable(i.id) && stateOf(states, i.id).tries).at(-1)?.id;
  if (short || back) {
    const contra = (pos?.current?.contra ?? [lastPedal() ?? 'tonica-bordao']).filter(usable);
    const blocks: TrainingBlock[] = CONTENT.sessaoCurta.flatMap((b): TrainingBlock[] => {
      const items = b.id === 'frio' ? (cold ? [cold] : []) : b.id === 'contra' ? contra : [];
      return b.id === 'frio' && !cold ? [] : [{ id: b.id, minutes: b.minutos, items }];
    });
    // três semanas parada: mede de novo antes de seguir
    if (gap >= 21) blocks.splice(1, 0, { id: 'medida', minutes: 3, items: [] });
    return {
      ...rest,
      kind: 'curta',
      trackId: pos?.current?.id ?? null,
      blocks,
      focus: back ? 'Volta curta' : 'Treino de 10 minutos',
      why: back
        ? `Você ficou ${gap} dias sem treinar. Hoje é só retomar.`
        : 'O essencial: aquecer, conferir um item antigo e cantar contra a outra voz.',
    };
  }

  const stage = stageStatus(h.records, states, today);
  const ts = pos?.current ?? null;
  const repeats = pos?.repeats ?? 0;
  const rnd = seeded(`${today}|${ts?.id ?? 'fim'}`);
  const done = h.sessions.filter((s) => s.kind === 'completa').length;
  const tail = track?.sequence.slice(-4) ?? [];
  const model = ts ?? tail[done % Math.max(1, tail.length)] ?? CONTENT.trilhas.padrao[0]!;

  let novo: string[];
  let why: string;
  let bump = 0;
  const weak = weakest(h.sessions, today);
  const byWeak = (ids: string[]) =>
    ids.sort((a, b) => {
      const [x, y] = [weak.indexOf(a), weak.indexOf(b)];
      return (x < 0 ? 99 : x) - (y < 0 ? 99 : y);
    });
  if (ts) {
    novo = ts.novo.filter((id) => usable(id) && !stateOf(states, id).everFirm);
    why = !novo.length
      ? 'Dia de firmar o que você já aprendeu.'
      : repeats
        ? 'Ainda não firmou: hoje de novo, com outra mistura.'
        : 'É o próximo passo da sua trilha.';
  } else if (stage.passed) {
    novo = [];
    bump = [1, -1, 2, -2][done % 4]!;
    why = 'Etapa 2 vencida. Manutenção enquanto a etapa 3 fica pronta.';
  } else if (stage.failed.length && stage.opensOn) {
    novo = byWeak(stage.failed.flatMap((p) => FOCUS[p]).filter(usable));
    why = 'Uma semana só com a parte do teste que faltou.';
  } else {
    novo = byWeak(
      requiredOf(stage.stage)
        .filter((i) => usable(i.id) && !stateOf(states, i.id).everFirm)
        .map((i) => i.id),
    );
    if (novo.length) bump = [0, 1, -1, 2, -2][done % 5]!;
    why = novo.length
      ? 'A trilha acabou; faltam estes para liberar o teste.'
      : 'Revisão antes do teste.';
  }
  novo = novo.slice(0, PARAMS.novosPorSessao);

  const blocks: TrainingBlock[] = [warm];
  const test = stage.open;
  const measure = !test && measureDue(h, today);
  if (test) {
    blocks.push({ id: 'teste', minutes: 8, items: [] });
    why = 'Todos os exercícios estão firmes: hoje é dia de teste.';
  } else if (measure) blocks.push({ id: 'medida', minutes: 3, items: [] });
  if (test || measure) novo = [];
  blocks.push({ id: 'tecnica', minutes: minutes('tecnica'), items: [] });
  if (cold) blocks.push({ id: 'frio', minutes: minutes('frio'), items: [cold] });
  // quem acerta o conhecido e se perde no novo decorou: menos repetição, mais mistura
  const shiftMinutes = novo.length && memorized(h.sessions, today) ? 3 : 0;
  if (novo.length) {
    const first = ts?.preparar && usable(ts.preparar) ? [ts.preparar] : [];
    blocks.push({
      id: 'novo',
      minutes: minutes('novo') - shiftMinutes,
      items: [...first, ...novo],
    });
    blocks.push({ id: 'pausa', minutes: minutes('pausa'), items: [] });
  }

  // ---- misturar
  const fallen = [...states]
    .filter(([, s]) => s.everFirm && s.status === 'aprendendo')
    .map(([id]) => id);
  const known = [...states]
    .filter(([, s]) => s.status === 'firme' || s.status === 'retido')
    .map(([id]) => id);
  const mix: string[] = [];
  const take = (id: string | undefined) => {
    if (id && usable(id) && !mix.includes(id)) mix.push(id);
  };
  for (const id of model.misturar) {
    if (id === 'maisFraco')
      take(weak.find((w) => usable(w) && !mix.includes(w) && !novo.includes(w)));
    else if (id === 'sorteio') {
      const left = known.filter((k) => usable(k) && !mix.includes(k));
      take(left[Math.floor(rnd() * left.length)]);
    } else take(id);
  }
  for (const id of [...(pos?.stuck ?? []), ...fallen]) take(id);
  // com um item só não há o que alternar
  for (const id of [...novo, 'nota-limpa', 'par-3-1']) if (mix.length < 2) take(id);
  const turn = mix.length ? repeats % mix.length : 0;
  blocks.push({
    id: 'misturar',
    minutes: minutes('misturar') + shiftMinutes,
    items: [...mix.slice(turn), ...mix.slice(0, turn)],
  });
  // em manutenção, um dia de cânone e um de pedal
  const pedals = done % 2 ? [`pedal-14-segurar`, `pedal-16-mover`] : model.contra;
  const contra = (!ts && stage.passed ? pedals : model.contra).filter(usable);
  blocks.push({
    id: 'contra',
    minutes: minutes('contra'),
    items: contra.length ? contra : ['tonica-bordao'],
  });
  blocks.push({ id: 'fechar', minutes: minutes('fechar'), items: [] });

  return {
    kind: 'completa',
    trackId: ts?.id ?? null,
    blocks,
    technique: pickTechnique(
      ts?.tecnica ?? null,
      repeats,
      h.sessions,
      today,
      stage.stage,
      h.profile.troubles,
    ),
    bump,
    focus: test
      ? `Teste da etapa ${stage.stage}`
      : measure
        ? 'Medida de quinze dias'
        : novo.length
          ? itemNames(novo)
          : ts?.consolidacao || !ts
            ? 'Revisão'
            : itemNames(contra),
    why,
  };
}

/** Reteste a frio: o item firme há mais tempo sem ser conferido. */
function coldItem(
  states: Map<string, ItemState>,
  today: Day,
  review: readonly string[],
  usable: (id: string) => boolean,
  homeSince: Day = '',
): string | null {
  const pending = review.find((id) => usable(id) && !stateOf(states, id).everFirm);
  if (pending) return pending;
  const since = (s: ItemState) => s.lastCold ?? s.firmDay ?? '';
  const list = [...states]
    .filter(([id, s]) => usable(id) && s.firmDay && s.firmDay < today && s.status !== 'aprendendo')
    .sort(
      ([a, x], [b, y]) =>
        // tom de casa novo: primeiro o que só foi cantado no antigo
        Number(since(x) >= homeSince) - Number(since(y) >= homeSince) ||
        // o que ainda não passou a frio vem antes do que já foi retido
        Number(x.status === 'retido') - Number(y.status === 'retido') ||
        (since(x) < since(y) ? -1 : since(x) > since(y) ? 1 : a < b ? -1 : 1),
    );
  return list[0]?.[0] ?? null;
}

// ---------------------------------------------------------------------------
// Durante a sessão
// ---------------------------------------------------------------------------

/** Próximo exercício do bloco; null = o bloco acabou. O tempo é cuidado por quem chama. */
export function nextItem(
  block: TrainingBlock,
  attempts: readonly TrainingAttempt[],
): string | null {
  const inBlock = attempts.filter((a) => a.block === block.id && heard(a));
  const { items } = block;
  if (!items.length) return null;
  if (block.id === 'frio') return inBlock.length ? null : items[0]!;
  if (block.id === 'novo')
    return (
      items.find((id) => {
        const tries = attempts.filter((a) => a.itemId === id);
        // letra falada só prepara: uma vez basta
        if (getItem(id)?.avaliar === false) return !tries.length;
        return !isFirm(tries.filter(counts).map((a) => a.passed));
      }) ?? null
    );
  // alterna; os pedais, quando há um só, repetem
  const last = inBlock.at(-1)?.itemId;
  const at = last === undefined ? 0 : items.indexOf(last) + 1;
  return items[at % items.length]!;
}

/** Erros seguidos no item, na sessão, para oferecer a versão fácil. */
export function failsInARow(attempts: readonly TrainingAttempt[], itemId: string): number {
  const list = attempts.filter((a) => a.itemId === itemId && heard(a));
  const last = list.findLastIndex((a) => a.passed);
  return list.length - 1 - last;
}

/** Mostrar o resultado desta tentativa? `before`: todas as anteriores, da mais antiga à mais nova. */
export function shouldReveal(
  block: TrainingBlockId,
  itemId: string,
  passed: boolean,
  before: readonly TrainingAttempt[],
): boolean {
  if (block === 'frio' || block === 'teste' || block === 'medida') return false;
  const same = before.filter((a) => a.itemId === itemId && heard(a) && a.block !== 'frio');
  if (same.length < 2) return true;
  if (!passed && failsInARow(before, itemId) + 1 >= PARAMS.errosSeguidosParaFacilitar) return true;
  return !same.at(-1)!.revealed;
}

// ---------------------------------------------------------------------------
// Hoje
// ---------------------------------------------------------------------------

export const trained = (s: TrainingSession) =>
  s.attempts.length > 0 || (!!s.endedAt && s.kind !== 'nenhuma');

/** Vale a agenda da pessoa: todo dia escolhido é de treino completo, até os sete da semana. */
export function dayType(h: Pick<History, 'profile'>, today: Day): 'treino' | 'descanso' {
  return h.profile.days.includes(weekday(today)) ? 'treino' : 'descanso';
}

export const voiceMinutes = (s: TrainingSession | undefined) =>
  (s?.attempts.reduce((n, a) => n + a.voiceSeconds, 0) ?? 0) / 60;

export interface ExtraOffer {
  id: string;
  items: string[];
  shift: number;
}

/** Exercício já visto, com treino do dia feito e voz sobrando. */
export function canPractice(
  id: string,
  sessions: readonly TrainingSession[],
  today: TrainingSession | undefined,
  available: Available,
): boolean {
  const item = getItem(id);
  return (
    !!item &&
    !!today?.endedAt &&
    !voiceBlocked(today) &&
    today.kind !== 'leve' &&
    available(item) &&
    voiceMinutes(today) + PRACTICE.voz <= PARAMS.minutosVozMaximoComExtra &&
    sessions.some((s) => s.attempts.some((a) => a.itemId === id))
  );
}
/** "Praticar agora", da ficha de técnica. */
export const PRACTICE = { id: 'praticar', nome: 'Praticar agora', minutos: 4, voz: 3 };

/** Um minuto de som leve, para quem cantou hoje e ainda não desaqueceu. */
export const canCoolDown = (s: TrainingSession | undefined) =>
  !!s?.endedAt && !voiceBlocked(s) && voiceMinutes(s) > 0 && !s.extras.includes('desaquecer');

/** De um a três extras: ponto fraco, papel trocado, música; sem voz quando o dia pede. */
export function offerExtras(
  h: History,
  session: TrainingSession | undefined,
  today: Day,
  available: Available,
): { offers: ExtraOffer[]; why: string | null } {
  const all = [...h.sessions.filter((s) => s.day < today), ...(session ? [session] : [])];
  const states = itemStates(all, trackOf(h)?.review);
  const used = voiceMinutes(session);
  const silent =
    !!session?.painAt || session?.kind === 'nenhuma' || session?.kind === 'leve' || !session;
  const limit = PARAMS.minutosVozMaximoComExtra;
  const usable = (id: string) => {
    const item = getItem(id);
    return !!item && available(item);
  };
  const offers: ExtraOffer[] = [];
  const fits = (id: string) => used + CONTENT.extras.find((e) => e.id === id)!.voz <= limit;
  const add = (id: string, items: string[] = [], shift = 0) => {
    if (offers.length < 3 && !session?.extras.includes(id)) offers.push({ id, items, shift });
  };
  if (!silent) {
    const weak = weakest(all, today, 7).filter(usable).slice(0, 2);
    if (weak.length && fits('mais-fraco')) add('mais-fraco', weak);
    const pedal = CONTENT.itens.findLast(
      (i) => i.papel && stateOf(states, i.id).everFirm && usable(i.id),
    );
    // novidade dia sim, dia não: sem isso ela ficaria sempre atrás dos outros
    const surprise = () => {
      if (stateOf(states, 'cinco-descida').everFirm && fits(SURPRISE)) add(SURPRISE);
    };
    const early = seeded(`${today}|surpresa`)() < 0.5;
    if (early) surprise();
    const swapped = pedal && opposite(pedal);
    if (swapped && usable(swapped.id) && fits('outra-voz')) add('outra-voz', [swapped.id]);
    const song = getItem('sanfoninha-c')!;
    if (stateOf(states, 'sanfoninha-ab').everFirm && available(song) && fits('musica'))
      add('musica', [song.id]);
    if (!early) surprise();
    const firm = CONTENT.itens.find(
      (i) => stateOf(states, i.id).status === 'retido' && usable(i.id),
    );
    if (firm && fits('outro-tom')) add('outro-tom', [firm.id], seeded(today)() < 0.5 ? 1 : -1);
    const spoken = [
      ['noite-nu', 'noite-falada'],
      ['spassacamin-nu', 'spassacamin-falado'],
    ].find(([sung, said]) => stateOf(states, sung!).tries && usable(said!));
    if (spoken && fits('letra')) add('letra', [spoken[1]!]);
  }
  const why = silent
    ? session && session.kind !== 'nenhuma' && !session.painAt
      ? 'Dia leve: só atividades sem voz.'
      : session
        ? 'A voz descansa hoje: só atividades sem voz.'
        : null
    : used >= limit - 1
      ? 'Você já usou a voz o bastante por hoje: só atividades sem voz.'
      : null;
  add('ouvido');
  add('imaginar');
  add('tecnica-video');
  if (pastTake(h.sessions, today)) add('ouvir-ontem');
  return { offers, why };
}

/** Tentativa curta e guardada de outro dia, para a pessoa julgar de ouvido. */
export function pastTake(sessions: readonly TrainingSession[], today: Day): TrainingAttempt | null {
  for (const s of [...sessions].reverse()) {
    if (s.day >= today) continue;
    const drop = new Set(takesToDrop(sessions));
    const a = s.attempts.findLast(
      (x) => x.takeId && !drop.has(x.takeId) && x.notes.length > 0 && x.notes.length <= 8,
    );
    if (a) return a;
  }
  return null;
}

/** Avisos de quem está parado num item ou nas medidas. */
export function advice(h: History, today: Day): 'condicoes' | 'aula' | null {
  const tests = inits(h.records).filter((t) => t.origin === 'medido');
  const { medidasSemMelhoraParaAviso: n, diasSemMelhoraParaAviso: days } = PARAMS;
  const recent = tests.filter((t) => daysBetween(t.day, today) <= days);
  if (recent.length > n) {
    const score = (t: InitialTest) => t.right / t.total;
    const [first, ...rest] = recent.slice(-n - 1);
    if (rest.every((t) => score(t) <= score(first!))) return 'aula';
  }
  const last = h.sessions.findLast((s) => s.trackId);
  if (!last) return null;
  const same = h.sessions.filter((s) => s.trackId === last.trackId && s.kind === 'completa');
  const states = itemStates(h.sessions, trackOf(h)?.review);
  const ts = ALL_TRACKS.find((t) => t.id === last.trackId);
  const open = ts?.novo.some((id) => !stateOf(states, id).everFirm);
  const tested = h.records.findLast((r) => r.kind === 'condicoes');
  if (
    open &&
    same.length >= PARAMS.sessoesParadoParaTriagem &&
    (!tested || tested.day < same[0]!.day)
  )
    return 'condicoes';
  return null;
}

/** Dor ou voz ruim hoje: nada do treino pede para cantar, nem medidas, nem extras. */
export const voiceBlocked = (today: TrainingSession | undefined) =>
  !!today && (!!today.painAt || today.kind === 'nenhuma');

/** Checagem de um dia comum, para prever o treino antes da resposta da pessoa. */
export const USUAL_CHECK = {
  effort: 0,
  discomfort: 0,
  high: 0,
  condition: 'normal',
} as const;

/** No fim da escuta, dá para propor três notas baixinho? Nunca em dia de dor ou de descanso. */
export function mayHum(
  t: { history: History | null; session: TrainingSession | undefined },
  today: Day,
): boolean {
  if (voiceBlocked(t.session)) return false;
  if (!t.history) return true;
  if (dayType(t.history, today) === 'descanso') return false;
  if (voiceMinutes(t.session) >= PARAMS.minutosVozMaximoComExtra) return false;
  const check = t.session?.check ?? USUAL_CHECK;
  const { load } = healthGate(check, t.history.sessions, today, t.history.profile);
  return load === 'completa' || load === 'leve';
}

// ---------------------------------------------------------------------------
// Gravações que valem guardar
// ---------------------------------------------------------------------------

/** Áudio pesa: ficam a primeira, a melhor e a última de cada item. O resultado de todas fica. */
export function takesToDrop(sessions: readonly TrainingSession[]): string[] {
  const byItem = new Map<string, TrainingAttempt[]>();
  for (const s of sessions)
    for (const a of s.attempts)
      if (a.takeId && a.block !== 'teste')
        byItem.set(a.itemId, [...(byItem.get(a.itemId) ?? []), a]);
  return [...byItem.values()].flatMap((list) => {
    const score = (a: TrainingAttempt) => a.right / Math.max(1, a.total) + (a.passed ? 1 : 0);
    const best = list.reduce((a, b) => (score(b) >= score(a) ? b : a));
    const keep = new Set([list[0]!.id, best.id, list.at(-1)!.id]);
    return list.filter((a) => !keep.has(a.id)).map((a) => a.takeId!);
  });
}

export const techniqueName = (id: string | null) => (id ? (getTechnique(id)?.nome ?? null) : null);
