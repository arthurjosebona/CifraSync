import type {
  Day,
  InitialTest,
  StageTest,
  TrainingAttempt,
  TrainingCheck,
  TrainingRecord,
  TrainingSession,
} from '@cifrasync/sync';
import { describe, expect, it } from 'vitest';

import { CONTENT, getItem, getTechnique, REQUIRED, requiredOf } from './content';
import { addDays, daysBetween, weekday } from './days';
import {
  advice,
  dayType,
  heard,
  isFirm,
  itemStates,
  mayHum,
  nextItem,
  offerExtras,
  pickTechnique,
  canPractice,
  canCoolDown,
  surpriseScore,
  SURPRISE,
  planDay,
  position,
  shouldReveal,
  stage0,
  stageStatus,
  stateOf,
  takesToDrop,
  trackOf,
  trained,
  type DayPlan,
  type History,
} from './engine';
import { aboveUsual, canSkipCheck, healthGate, hoarseFor, recoveryStep } from './health';

const START = '2027-01-04'; // segunda-feira
const all = () => true;
const embedded = (i: { partitura: string }) =>
  CONTENT.partituras[i.partitura]!.origem === 'embutida';
const OK: TrainingCheck = { effort: 1, discomfort: 1, high: 1, condition: 'normal' };

const initial = (
  right: number,
  day = addDays(START, -1),
  origin: 'medido' | 'informado' = 'informado',
): InitialTest => ({
  id: `i-${day}-${right}`,
  day,
  createdAt: `${day}T09:00:00Z`,
  origin,
  kind: 'inicial',
  shift: -6,
  right,
  total: 44,
});
const history = (
  right = 28,
  sessions: TrainingSession[] = [],
  records: TrainingRecord[] = [],
): History => ({
  profile: {
    id: 'eu',
    entry: 'informado',
    home: -6,
    days: [1, 2, 3, 4, 5],
    phrase: '',
    warmup: 'canudo',
    hiddenVideos: [],
    links: [],
    createdAt: START,
  },
  records: [
    {
      id: 'v',
      day: addDays(START, -1),
      createdAt: `${START}T08:00:00Z`,
      origin: 'informado',
      kind: 'voz',
      low: 43,
      chest: 61,
    },
    initial(right),
    ...records,
  ],
  sessions,
});
const attempt = (
  itemId: string,
  passed: boolean,
  extra: Partial<TrainingAttempt> = {},
): TrainingAttempt => ({
  id: Math.random().toString(36),
  at: '',
  block: 'novo',
  itemId,
  shift: -6,
  bpm: 60,
  passed,
  right: passed ? 1 : 0,
  total: 1,
  notes: [{ midi: 50, verdict: passed ? 'afinada' : 'alta', cents: passed ? 0 : 90 }],
  cause: passed ? null : 'alto',
  tip: null,
  judged: 'certo',
  revealed: true,
  voiceSeconds: 3,
  ...extra,
});
const session = (day: Day, extra: Partial<TrainingSession> = {}): TrainingSession => ({
  id: day,
  day,
  startedAt: `${day}T10:00:00Z`,
  endedAt: `${day}T10:30:00Z`,
  content: '',
  kind: 'completa',
  trackId: null,
  check: OK,
  blocks: [],
  block: 0,
  bump: 0,
  technique: null,
  attempts: [],
  extras: [],
  ...extra,
});

/** Percorre a sessão como a tela percorre: cada bloco com um número razoável de tentativas. */
function train(
  day: Day,
  plan: DayPlan,
  sings: (id: string, n: number) => boolean,
  check = OK,
): TrainingSession {
  const s = session(day, { ...plan, check, blocks: plan.blocks });
  let n = 0;
  for (const block of plan.blocks) {
    let last = '';
    for (let i = 0; i < 12; i++) {
      const id = nextItem(block, s.attempts);
      if (!id) break;
      if (block.id === 'misturar' && block.items.length > 1)
        expect(id, `${day} repetiu no misturar`).not.toBe(last);
      last = id;
      s.attempts.push(attempt(id, sings(id, n++), { block: block.id }));
    }
  }
  return s;
}

/** Vive N dias; devolve o histórico e os planos. */
function live(
  days: number,
  right: number,
  sings: (id: string, n: number) => boolean,
  opts: {
    skip?: (i: number) => boolean;
    pain?: (i: number) => boolean;
    available?: typeof embedded;
    test?: boolean;
  } = {},
) {
  const h = {
    ...history(right),
    sessions: [] as TrainingSession[],
    records: [...history(right).records],
  };
  const plans: (DayPlan & { day: Day })[] = [];
  const available = opts.available ?? all;
  for (let i = 0; i < days; i++) {
    const day = addDays(START, i);
    if (opts.skip?.(i) || dayType(h, day) !== 'treino') continue;
    const gate = healthGate(OK, h.sessions, day);
    const plan = planDay(h, day, gate, available);
    plans.push({ ...plan, day });
    const s = train(day, plan, sings);
    if (opts.pain?.(i)) s.painAt = `${day}T10:10:00Z`;
    h.sessions.push(s);
    if (plan.blocks.some((b) => b.id === 'medida')) h.records.push(initial(right, day, 'medido'));
    if (plan.blocks.some((b) => b.id === 'teste')) {
      const st = stageStatus(h.records, itemStates(h.sessions), day);
      const passed = opts.test ?? true;
      h.records.push({
        id: `t${day}`,
        day,
        createdAt: `${day}T11:00:00Z`,
        origin: 'medido',
        kind: 'etapa',
        stage: st.stage,
        part: st.part,
        retest: st.retest,
        shift: -6,
        results: {} as StageTest['results'],
        failed: passed ? [] : ['mover'],
        strained: false,
        passed,
      });
    }
  }
  return { h, plans };
}

describe('trilha', () => {
  it.each([
    [15, 'reforco-1'],
    [28, 'padrao-1'],
    [38, 'padrao-2'],
  ])('%i de 44 começa em %s', (right, id) => {
    const h = history(right);
    expect(position(trackOf(h)!, [], new Map(), all).current!.id).toBe(id);
    // medido ou informado, dá o mesmo treino
    const measured: History = {
      ...h,
      records: h.records.map((r) => ({ ...r, origin: 'medido' as const })),
    };
    const gate = healthGate(OK, [], START);
    expect(planDay(measured, START, gate, all)).toEqual(planDay(h, START, gate, all));
  });

  it('quem sempre acerta vence a trilha e a etapa', () => {
    const { h, plans } = live(140, 28, () => true);
    const states = itemStates(h.sessions);
    const st = stageStatus(h.records, states, addDays(START, 140));
    expect(st).toMatchObject({ stage: 2, passed: true });
    for (const stage of [1, 2]) {
      expect(requiredOf(stage).filter((i) => !stateOf(states, i.id).everFirm)).toEqual([]);
      const tests = h.records.filter((r) => r.kind === 'etapa' && r.stage === stage);
      expect(new Set(tests.map((t) => t.day)).size).toBe(2);
    }
    // a etapa 2 só abre depois dos dois dias da 1
    const opened = plans.find((p) => p.trackId?.startsWith('etapa2'))!.day;
    const won = h.records.filter((r) => r.kind === 'etapa' && r.stage === 1).at(-1)!.day;
    expect(opened > won).toBe(true);
    expect(plans.at(-1)!.blocks.length).toBeGreaterThan(3);
    expect(plans.at(-1)!.focus).toBe('Revisão');
  });

  it.each([15, 28, 38])('quem começa com %i também chega ao fim', (right) => {
    const { h } = live(120, right, () => true);
    expect(stageStatus(h.records, itemStates(h.sessions), addDays(START, 120), 1).passed).toBe(
      true,
    );
  });

  it('quem nunca acerta não fica preso nem sem treino', () => {
    const { h, plans } = live(150, 28, () => false);
    expect(plans.every((p) => p.blocks.some((b) => b.items.length))).toBe(true);
    expect(new Set(plans.map((p) => p.trackId)).size).toBeGreaterThan(10);
    expect(stageStatus(h.records, itemStates(h.sessions), addDays(START, 150)).unlocked).toBe(
      false,
    );
  });

  it('quem acerta metade avança', () => {
    const { h, plans } = live(150, 28, (_, n) => n % 2 === 0);
    expect(new Set(plans.map((p) => p.trackId)).size).toBeGreaterThan(5);
    expect(
      plans.every((p) => (p.blocks.find((b) => b.id === 'novo')?.items.length ?? 0) <= 2),
    ).toBe(true);
    expect(h.sessions.length).toBeGreaterThan(80);
  });

  it('sem a música da biblioteca, o treino segue e o teste diz o que falta', () => {
    const { h, plans } = live(80, 28, () => true, { available: embedded });
    const used = plans.flatMap((p) => p.blocks.flatMap((b) => b.items));
    expect(used.every((id) => embedded(getItem(id)!))).toBe(true);
    const states = itemStates(h.sessions);
    const pos = position(trackOf(h)!, h.sessions, states, embedded);
    expect(pos.current).toBeNull();
    expect(pos.missing.length).toBeGreaterThan(0);
    expect(stageStatus(h.records, states, addDays(START, 80)).unlocked).toBe(false);
  });

  it('sem a Gaita Velha, a etapa 2 segue com os outros itens e pode ser vencida', () => {
    const available = (i: { partitura: string }) => i.partitura !== '45-roubo-da-gaita-velha';
    const { h, plans } = live(140, 28, () => true, { available });
    const nine = plans.filter((p) => ['etapa2-9', 'etapa2-10', 'etapa2-11'].includes(p.trackId!));
    expect(new Set(nine.map((p) => p.trackId)).size).toBe(3);
    for (const p of nine) {
      const items = p.blocks.flatMap((b) => b.items);
      expect(items.length).toBeGreaterThan(2);
      expect(items.some((id) => id.startsWith('gaita'))).toBe(false);
    }
    expect(stageStatus(h.records, itemStates(h.sessions), addDays(START, 140)).passed).toBe(true);
  });

  it('sem passar nos dois dias da etapa 1, a etapa 2 não abre', () => {
    const { plans } = live(120, 28, () => true, { test: false });
    expect(plans.some((p) => p.trackId?.startsWith('etapa2'))).toBe(false);
  });

  it('o que não firmou volta; o que firmou, não', () => {
    const h = history();
    const gate = healthGate(OK, [], START);
    const first = planDay(h, START, gate, all);
    const novo = first.blocks.find((b) => b.id === 'novo')!.items;
    const next = (sings: boolean) =>
      planDay({ ...h, sessions: [train(START, first, () => sings)] }, addDays(START, 1), gate, all);
    expect(next(false).blocks.find((b) => b.id === 'novo')!.items).toEqual(novo);
    const after = next(true).blocks.find((b) => b.id === 'novo')?.items ?? [];
    expect(after.filter((id) => novo.includes(id))).toEqual([]);
  });

  it('mesmas entradas, mesmo treino', () => {
    const { h } = live(20, 28, (_, n) => n % 3 > 0);
    const day = addDays(START, 21);
    const gate = healthGate(OK, h.sessions, day);
    expect(planDay(h, day, gate, all)).toEqual(planDay(structuredClone(h), day, gate, all));
  });

  it('dez dias parada: volta curta, nada acumulado; trinta: mede antes', () => {
    const { h } = live(10, 28, () => true);
    const last = h.sessions.at(-1)!.day;
    const at = (n: number) =>
      planDay(h, addDays(last, n), healthGate(OK, h.sessions, addDays(last, n)), all);
    expect(at(10).kind).toBe('curta');
    expect(at(10).blocks.some((b) => b.id === 'medida')).toBe(false);
    expect(at(30).blocks.some((b) => b.id === 'medida')).toBe(true);
    const { plans } = live(60, 28, () => true, { skip: (i) => i > 9 && i < 40 });
    expect(plans.filter((p) => p.day > addDays(START, 40)).some((p) => p.kind === 'completa')).toBe(
      true,
    );
  });

  it('mede a cada 14 dias, sem item novo no dia', () => {
    const { plans } = live(40, 28, () => false);
    const days = plans.filter((p) => p.blocks.some((b) => b.id === 'medida'));
    expect(days.length).toBeGreaterThanOrEqual(2);
    expect(days.every((p) => !p.blocks.some((b) => b.id === 'novo'))).toBe(true);
  });

  it('parado no mesmo item, oferece ver quando o erro aparece', () => {
    const h = live(4, 28, () => false).h;
    expect(advice(h, addDays(START, 4))).toBe('condicoes');
  });
});

describe('domínio', () => {
  it('firma com 3 das últimas 4 na mesma sessão', () => {
    expect(isFirm([true, true, false, true])).toBe(true);
    expect(isFirm([true, false, false, true, true])).toBe(false);
    const split = [
      session(START, { attempts: [attempt('x', true), attempt('x', true)] }),
      session(addDays(START, 1), { attempts: [attempt('x', true)] }),
    ];
    expect(itemStates(split).get('x')!.status).toBe('aprendendo');
  });

  it('retém em outro dia, a frio; duas falhas a frio voltam para aprender', () => {
    const firm = session(START, { attempts: Array.from({ length: 3 }, () => attempt('x', true)) });
    const cold = (n: number, ok: boolean) =>
      session(addDays(START, n), { attempts: [attempt('x', ok, { block: 'frio' })] });
    expect(itemStates([firm]).get('x')!.status).toBe('firme');
    expect(itemStates([firm, cold(1, true)]).get('x')!.status).toBe('retido');
    expect(itemStates([firm, cold(1, false)]).get('x')!.status).toBe('firme');
    const down = itemStates([firm, cold(1, false), cold(2, false)]).get('x')!;
    expect(down.status).toBe('aprendendo');
    expect(down.everFirm).toBe(true);
  });

  it('microfone mudo e versão facilitada não contam', () => {
    const s = session(START, {
      attempts: [
        attempt('x', false, { cause: 'nao-cantada' }),
        ...Array.from({ length: 3 }, () => attempt('x', true, { practice: true })),
      ],
    });
    expect(itemStates([s]).has('x')).toBe(false);
    expect(heard(s.attempts[0]!)).toBe(false);
  });

  it('revela as duas primeiras, depois alterna; no terceiro erro seguido, revela', () => {
    const list: TrainingAttempt[] = [];
    const seen = [true, true, true, true, true, true].map((passed) => {
      const revealed = shouldReveal('novo', 'x', passed, list);
      list.push(attempt('x', passed, { revealed }));
      return revealed;
    });
    expect(seen).toEqual([true, true, false, true, false, true]);
    const fails = [
      attempt('x', true),
      attempt('x', false),
      attempt('x', false, { revealed: true }),
    ];
    expect(shouldReveal('novo', 'x', false, fails)).toBe(true);
    expect(shouldReveal('frio', 'x', false, fails)).toBe(false);
  });

  it('guarda o áudio da primeira, da melhor e da última', () => {
    const a = [0, 1, 0, 0].map((ok, i) => attempt('x', !!ok, { id: `a${i}`, takeId: `t${i}` }));
    expect(takesToDrop([session(START, { attempts: a })])).toEqual(['t2']);
  });
});

describe('teste da etapa', () => {
  const states = itemStates([
    session(START, { attempts: REQUIRED.flatMap((i) => [1, 2, 3].map(() => attempt(i.id, true))) }),
  ]);
  const test = (day: Day, part: number, passed: boolean): StageTest => ({
    id: day + part,
    day,
    createdAt: `${day}T1${part}`,
    origin: 'medido',
    kind: 'etapa',
    stage: 1,
    part,
    retest: false,
    shift: -6,
    results: {} as StageTest['results'],
    failed: passed ? [] : ['segurar'],
    strained: false,
    passed,
  });
  it('um dia não basta, e dois no mesmo dia também não', () => {
    expect(stageStatus([], states, START)).toMatchObject({ unlocked: true, open: true, part: 0 });
    const one = [test(START, 0, true)];
    expect(stageStatus(one, states, START)).toMatchObject({ open: false, passed: false, part: 1 });
    expect(stageStatus(one, states, addDays(START, 1)).open).toBe(true);
    const both = [...one, test(addDays(START, 1), 1, true)];
    expect(stageStatus(both, states, addDays(START, 1), 1).passed).toBe(true);
    // e a etapa 2 começa do zero, com o próprio teste fechado
    expect(stageStatus(both, states, addDays(START, 1))).toMatchObject({
      stage: 2,
      passed: false,
      unlocked: false,
      part: 0,
    });
  });
  it('falhou: uma semana na parte que faltou, depois refaz', () => {
    const h = {
      ...history(28, live(80, 28, () => true, { test: false }).h.sessions),
      records: [
        ...history().records,
        initial(28, addDays(START, 80)),
        test(addDays(START, 81), 0, false),
      ],
    };
    const day = addDays(START, 82);
    expect(stageStatus(h.records, itemStates(h.sessions), day)).toMatchObject({
      open: false,
      opensOn: addDays(START, 88),
    });
    const novo = planDay(h, day, { load: 'completa', why: null }, all).blocks.find(
      (b) => b.id === 'novo',
    );
    if (novo) expect(novo.items.every((id) => id.endsWith('segurar'))).toBe(true);
    expect(stageStatus(h.records, itemStates(h.sessions), addDays(START, 88))).toMatchObject({
      open: true,
      retest: true,
    });
  });
});

describe('saúde', () => {
  const usual = [0, 1, 2].map((i) => session(addDays(START, i)));
  const day = addDays(START, 3);
  const c = (n: number, condition: TrainingCheck['condition'] = 'normal'): TrainingCheck => ({
    effort: n,
    discomfort: 1,
    high: 1,
    condition,
  });

  it('compara com o normal da pessoa', () => {
    expect(aboveUsual(c(5), usual)).toBe(4);
    expect(healthGate(c(2), usual, day).load).toBe('completa');
    expect(healthGate(c(3), usual, day).load).toBe('leve');
    expect(healthGate(c(5), usual, day).load).toBe('nenhuma');
    expect(healthGate(c(4), [], START).load).toBe('leve');
    expect(healthGate(c(1, 'dor'), usual, day).load).toBe('nenhuma');
    expect(healthGate(c(1, 'resfriado-nariz'), usual, day).load).toBe('leve');
    expect(healthGate(null, usual, day).load).toBe('leve');
  });

  it('quatro pontos acima: nenhum caminho com voz, nem nos extras', () => {
    const gate = healthGate(c(5), usual, day);
    const h = history(28, usual);
    const plan = planDay(h, day, gate, all);
    expect(plan.blocks).toEqual([]);
    const today = session(day, { ...plan, check: c(5) });
    const { offers } = offerExtras(h, today, day, all);
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((o) => CONTENT.extras.find((e) => e.id === o.id)!.voz === 0)).toBe(true);
  });

  it('escuta: sempre à mão sem voz, some depois de feita e nunca propõe cantar em dia de dor', () => {
    const h = history(28, usual);
    const ids = (s?: TrainingSession) => offerExtras(h, s, day, all).offers.map((o) => o.id);
    const pain = session(day, { painAt: 'x' });
    expect(ids(pain)).toContain('ouvido');
    expect(ids()).toContain('ouvido');
    expect(ids({ ...pain, extras: ['ouvido'] })).not.toContain('ouvido');

    expect(mayHum({ history: h, session: undefined }, day)).toBe(true);
    expect(mayHum({ history: h, session: pain }, day)).toBe(false);
    expect(mayHum({ history: null, session: undefined }, day)).toBe(true);
    const rest = { ...h, profile: { ...h.profile, days: [] } };
    expect(mayHum({ history: rest, session: undefined }, day)).toBe(false);
    // no dia seguinte à dor, a volta é só com canudo
    const after = { ...h, sessions: [...usual, session(day, { painAt: 'x' })] };
    expect(mayHum({ history: after, session: undefined }, addDays(day, 1))).toBe(false);
    // só escutar não firma item nem conta como dia treinado
    expect(trained(session(day, { extras: ['ouvido'], endedAt: undefined }))).toBe(false);
  });

  it('depois da dor, volta em três dias', () => {
    const pain = session(day, { painAt: 'x', attempts: [attempt('x', true)] });
    const loads: string[] = [];
    const past = [...usual, pain];
    for (let i = 1; i <= 4; i++) {
      const d = addDays(day, i);
      const gate = healthGate(OK, past, d);
      loads.push(`${gate.step ?? 0} ${gate.load}`);
      past.push(train(d, planDay(history(28, past), d, gate, all), () => true));
    }
    expect(loads).toEqual(['1 canudo', '2 leve', '3 completa', '0 completa']);
    expect(recoveryStep(past)).toBe(0);
    expect(
      offerExtras(history(28, usual), pain, day, all).offers.every((o) => !o.items.length),
    ).toBe(true);
  });

  it('quem sente dor no terceiro dia continua tendo treino depois', () => {
    const { plans } = live(60, 28, () => true, { pain: (i) => i === 2 });
    expect(plans.at(-1)!.kind).toBe('completa');
  });

  it('rouquidão de mais de 15 dias só volta com liberação', () => {
    const hoarse = [0, 8].map((i) => session(addDays(START, i), { check: c(1, 'rouquidao') }));
    const d = addDays(START, 17);
    expect(hoarseFor(hoarse, c(1, 'rouquidao'), d)).toBe(17);
    expect(healthGate(c(1, 'rouquidao'), hoarse, d).doctor).toBe(true);
    expect(healthGate(OK, hoarse, d, { clearedOn: d }).doctor).toBeUndefined();
  });

  it('não deixa pular a checagem duas vezes seguidas', () => {
    expect(canSkipCheck(usual)).toBe(true);
    expect(canSkipCheck([...usual, session(day, { check: null })])).toBe(false);
  });

  it('respeita o orçamento de voz do dia', () => {
    const s = session(START, {
      attempts: [attempt('nota-limpa', false, { voiceSeconds: 29.5 * 60 })],
    });
    const { offers, why } = offerExtras(history(28, []), s, START, all);
    expect(why).toContain('bastante');
    expect(offers.every((o) => !o.items.length)).toBe(true);
  });
});

describe('entrada e dias', () => {
  it('começar do zero pede dois dias de medida', () => {
    const h = history();
    const zero = {
      ...h,
      records: [],
      profile: {
        ...h.profile,
        entry: 'zero' as const,
        screened: { effort: false, hoarse: false },
        soundChecked: true,
      },
    };
    expect(stage0(zero)).toMatchObject({
      ready: false,
      day: 1,
      missing: ['extensao', 'quebra', 'tom', 'teste'],
    });
    const day = (d: Day): TrainingRecord[] => [
      {
        id: `v${d}`,
        day: d,
        createdAt: d,
        origin: 'medido',
        kind: 'voz',
        low: 43,
        chest: 61,
        break: 62,
        home: -6,
      },
      initial(28, d, 'medido'),
    ];
    expect(stage0({ ...zero, records: day(START) })).toMatchObject({ ready: false, day: 2 });
    expect(stage0({ ...zero, records: [...day(START), ...day(addDays(START, 1))] }).ready).toBe(
      true,
    );
    expect(stage0(h).ready).toBe(true);
  });

  it('dia escolhido é de treino, sem limite na semana', () => {
    const h = history();
    expect(dayType(h, addDays(START, 5))).toBe('descanso');
    const week = { ...h, sessions: [0, 1, 2, 3, 4].map((i) => session(addDays(START, i))) };
    expect(dayType(week, addDays(START, 5))).toBe('descanso');
    const all = { ...week, profile: { ...h.profile, days: [0, 1, 2, 3, 4, 5, 6] } };
    for (const i of [5, 6]) {
      const day = addDays(START, i);
      expect(dayType(all, day)).toBe('treino');
      expect(planDay(all, day, healthGate(OK, all.sessions, day), embedded).kind).toBe('completa');
    }
    expect(weekday(START)).toBe(1);
    expect(daysBetween('2027-02-28', '2027-03-01')).toBe(1);
  });
});

describe('técnica', () => {
  const failing = (day: Day, technique: string) =>
    session(day, { technique, attempts: [attempt('par-3-1', false, { cause: 'foi-puxado' })] });
  const at = (n: number) => addDays(START, n);

  it('duas técnicas para o mesmo erro se alternam por semana', () => {
    const vowel = (day: Day, technique: string) => ({
      ...failing(day, technique),
      attempts: [attempt('vogal-3-2', false, { cause: null, tip: 'vogal-mudou' })],
    });
    const past = [vowel(at(0), 'vogais')];
    const pick = (day: Day, list = past, stage = 2) => pickTechnique(null, 0, list, day, stage);
    expect(pick(at(2))).toBe('vogais');
    const week = [...past, vowel(at(5), 'vogais')];
    expect(pick(at(8), week)).toBe('nasais');
    expect(pick(at(9), [...week, vowel(at(8), 'nasais')])).toBe('nasais');
    expect(pick(at(16), [...week, vowel(at(8), 'nasais'), vowel(at(14), 'nasais')])).toBe('vogais');
    // na etapa 1 só há uma
    expect(pick(at(8), week, 1)).toBe('vogais');
  });
  it('nunca de uma etapa adiante', () => {
    for (let i = 0; i < 60; i++) {
      const past = [failing(at(0), 'segurar-sua-voz'), failing(at(i), 'segurar-sua-voz')];
      expect(getTechnique(pickTechnique(null, 0, past, at(i + 1), 1))!.etapa).toBeLessThan(2);
    }
  });
  it('o mesmo problema em três dias puxa a técnica dele, uma vez', () => {
    const problem = CONTENT.problemas.find((p) => getTechnique(p.tecnicas[0]!)?.etapa === 1)!;
    const troubles = [0, 3, 6].map((n) => ({ id: problem.id, day: at(n) }));
    const pick = (t: typeof troubles, list: TrainingSession[] = []) =>
      pickTechnique('frase-ligada', 0, list, at(7), 1, t);
    expect(pick(troubles.slice(0, 2))).toBe('frase-ligada');
    expect(pick(troubles)).toBe(problem.tecnicas[0]);
    expect(pick(troubles, [session(at(6), { technique: problem.tecnicas[0]! })])).toBe(
      'frase-ligada',
    );
  });
});

describe('praticar, desaquecer e melodia surpresa', () => {
  const sung = session(START, { attempts: [attempt('nota-limpa', true)] });

  it('praticar agora só com o treino feito, item já visto e voz sobrando', () => {
    const can = (s: TrainingSession | undefined, id = 'nota-limpa') =>
      canPractice(id, s ? [s] : [], s, all);
    expect(can(sung)).toBe(true);
    expect(can(undefined)).toBe(false);
    expect(can({ ...sung, endedAt: undefined })).toBe(false);
    expect(can({ ...sung, painAt: 'x' })).toBe(false);
    expect(can({ ...sung, kind: 'leve' })).toBe(false);
    expect(can(sung, 'par-3-1')).toBe(false);
    const tired = { ...sung, attempts: [attempt('nota-limpa', true, { voiceSeconds: 1800 })] };
    expect(can(tired)).toBe(false);
  });
  it('desaquecer: depois de cantar, nunca com dor', () => {
    expect(canCoolDown(sung)).toBe(true);
    expect(canCoolDown({ ...sung, painAt: 'x' })).toBe(false);
    expect(canCoolDown({ ...sung, attempts: [] })).toBe(false);
    expect(canCoolDown({ ...sung, extras: ['desaquecer'] })).toBe(false);
  });
  it('a melodia surpresa não firma item nem vence sessão da trilha', () => {
    const fresh = session(START, {
      extras: [SURPRISE],
      attempts: [1, 2, 3].map(() =>
        attempt(SURPRISE, true, { practice: true, block: 'extra', right: 4, total: 5 }),
      ),
    });
    expect(itemStates([fresh]).has(SURPRISE)).toBe(false);
    expect(surpriseScore([fresh])!.fresh).toEqual({ right: 12, of: 15 });
    expect(surpriseScore([sung])).toBeNull();
  });
});
