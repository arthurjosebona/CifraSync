/**
 * Treino de escuta, só com fone: perguntas, dificuldade que se ajusta e sessão do dia. Puro: sem
 * áudio, tela nem relógio. Alturas em MIDI, com fração; tempos em segundos. Os nomes em português
 * do que é guardado são os da página de referência, para o progresso dela poder ser colado aqui.
 */
import { CONTENT, type EarGroup, type EarModuleId } from './content';

export const EAR = CONTENT.ouvido;
export const EAR_GROUPS: Record<EarGroup, string> = {
  nota: 'Ouvir a nota',
  voz: 'Ouvir a voz',
  dupla: 'Ouvir a dupla',
};
export const REGIONS = {
  grave: { name: 'Voz grave', center: 52 },
  media: { name: 'Meio', center: 58 },
  aguda: { name: 'Voz aguda', center: 64 },
} as const;
export type Region = keyof typeof REGIONS;

/** Semitons das cinco primeiras notas da escala maior. */
const MAJOR = [0, 2, 4, 5, 7];
export type Random = () => number;

export const earModule = (id: EarModuleId) => EAR.modulos.find((m) => m.id === id)!;
export const isEarModule = (id: unknown): id is EarModuleId => EAR.modulos.some((m) => m.id === id);
export const describeLevel = (id: EarModuleId, level: number) => earModule(id).niveis[level]!.texto;

/** Altura ao longo da nota: [segundos, MIDI]. */
export type Curve = [number, number][];
export interface EarSound {
  m: number;
  t: number;
  d: number;
  /** Soa como voz; sem isto, é o instrumento de referência. */
  voice?: boolean;
  curve?: Curve;
}
export type Option = [id: string, text: string];
export interface Question {
  id: EarModuleId;
  level: number;
  answer: string;
  options: Option[];
  sounds: EarSound[];
  /** Notas julgadas, para desenhar depois da resposta. */
  line: number[];
  /** As mesmas notas, certas. */
  model?: number[];
  curve?: Curve;
  /** Índice da nota errada. */
  mark?: number;
  /** A voz como saiu e, em seguida, a voz certa. */
  compare?: EarSound[];
}

const int = (a: number, b: number, rnd: Random) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T>(list: readonly T[], rnd: Random) => list[Math.floor(rnd() * list.length)]!;

/** Sorteia a resposta sem deixar a mesma sair mais de três vezes seguidas. */
export function draw(ids: readonly string[], last: readonly string[], rnd: Random): string {
  const three = last.slice(-3);
  const stuck = three.length === 3 && three.every((x) => x === three[0]) ? three[0] : null;
  const free = ids.filter((x) => x !== stuck);
  return pick(free.length ? free : ids, rnd);
}

const level = <T>(id: EarModuleId, i: number) => earModule(id).niveis[i]!.valor as T;
type Phrase = { n: number; c: number };
type Pair = { abre: number; passos: number[]; juntas?: boolean };

export function optionsOf(id: EarModuleId, i: number): Option[] {
  if (id === 'errada') {
    const { n } = level<Phrase>(id, i);
    return [
      ...Array.from({ length: n }, (_, k): Option => [String(k + 1), `${k + 1}ª`]),
      ['0', 'Nenhuma'],
    ];
  }
  if (id === 'vozes')
    return [
      ['baixo', 'A de baixo'],
      ['cima', 'A de cima'],
      ...(level<Pair>(id, i).juntas ? [['juntas', 'As duas'] as Option] : []),
    ];
  return earModule(id).opcoes!;
}

export interface QuestionSetup {
  rnd?: Random;
  center?: number;
  /**
   * Varia mais a região. No começo fica estreita: sortear regiões distantes atrapalha justamente
   * dizer a direção (Mathias et al., 2010).
   */
  wide?: boolean;
  /** Últimas respostas certas do módulo. */
  last?: readonly string[];
  force?: string;
}

export function makeQuestion(
  id: EarModuleId,
  i: number,
  { rnd = Math.random, center = 55, wide = false, last = [], force }: QuestionSetup = {},
): Question {
  const options = optionsOf(id, i);
  const answer =
    force ??
    draw(
      options.map((o) => o[0]),
      last,
      rnd,
    );
  const base = center + int(wide ? -8 : -3, wide ? 8 : 3, rnd);
  const sounds: EarSound[] = [];
  const common = { id, level: i, answer, options, sounds };
  const cents = () => level<number>(id, i) / 100;
  const note = (m: number, t: number, d = 0.65) => void sounds.push({ m, t, d });
  const sing = (t: number, m: number, d: number, curve?: Curve) =>
    void sounds.push({ m, t, d, voice: true, ...(curve && { curve }) });
  // a primeira opção é para baixo, a do meio é certa, a última é para cima
  const side = options.findIndex((o) => o[0] === answer) - 1;
  const compared = (right: readonly number[]): EarSound[] => {
    const v = sounds.filter((x) => x.voice);
    const t0 = v[0]!.t;
    const gap = Math.max(...v.map((x) => x.t + x.d)) - t0 + 0.5;
    return [
      ...v.map((x) => ({ ...x, t: x.t - t0 })),
      ...v.map((x, k) => ({ m: right[k]!, t: x.t - t0 + gap, d: x.d, voice: true })),
    ];
  };
  const judged = (line: number[], model: number[], wrong: boolean, curve?: Curve): Question => ({
    ...common,
    line,
    model,
    ...(curve && { curve }),
    ...(wrong && { compare: compared(model) }),
  });

  switch (id) {
    case 'direcao': {
      const s = (answer === 'sobe' ? 1 : -1) * cents();
      const line = [base - s / 2, base + s / 2];
      line.forEach((m, k) => note(m, k * 0.85));
      return { ...common, line };
    }
    case 'desenho': {
      const [a, b] = answer.split('-').map((x) => (x === 'sobe' ? 1 : -1)) as [number, number];
      const first = cents();
      const second = first + (rnd() < 0.5 ? 0 : 2);
      const shape = [0, a * first, a * first + b * second];
      const middle = Math.round((Math.max(...shape) + Math.min(...shape)) / 2);
      const line = shape.map((x) => base + x - middle);
      line.forEach((m, k) => note(m, k * 0.75, 0.6));
      return { ...common, line };
    }
    case 'afinacao': {
      const line = [base + side * cents()];
      note(base, 0, 0.9);
      sing(1.15, line[0]!, 1.1);
      return judged(line, [base], side !== 0);
    }
    case 'inicio': {
      const from = base + side * cents();
      const curve: Curve = [
        [0, from],
        [0.12, from],
        [0.4, base],
        [1.4, base],
      ];
      note(base, 0, 0.8);
      sing(1.05, base, 1.4, curve);
      return judged([base], [base], side !== 0, curve);
    }
    case 'segura': {
      const to = base + side * cents();
      const curve: Curve = [
        [0, base],
        [0.7, base],
        [2.8, to],
        [3, to],
      ];
      sing(0, base, 3, curve);
      return judged([to], [base], side !== 0, curve);
    }
    case 'salto': {
      const size = pick([3, 4, 5, 7], rnd);
      const dir = rnd() < 0.5 ? -1 : 1;
      const from = base - dir * Math.round(size / 2);
      const model = [from, from + dir * size];
      const line = [from, from + dir * (size + side * cents())];
      model.forEach((m, k) => note(m, k * 0.65, 0.6));
      line.forEach((m, k) => sing(1.75 + k * 0.7, m, 0.65));
      return judged(line, model, side !== 0);
    }
    case 'errada': {
      const { n, c } = level<Phrase>(id, i);
      // caminha pelas cinco primeiras notas, por passos ou terças, sem repetir nota seguida
      let g = pick([0, 2, 4], rnd);
      const degrees = [g];
      while (degrees.length < n) {
        const from = g;
        g = pick(
          [-2, -1, 1, 2].map((x) => from + x).filter((x) => x >= 0 && x < MAJOR.length),
          rnd,
        );
        degrees.push(g);
      }
      const mark = Number(answer) - 1;
      const off = ((rnd() < 0.5 ? -1 : 1) * c) / 100;
      const model = degrees.map((x) => base - 4 + MAJOR[x]!);
      const line = model.map((m, k) => (k === mark ? m + off : m));
      model.forEach((m, k) => note(m, k * 0.5, 0.45));
      line.forEach((m, k) => sing(n * 0.5 + 0.55 + k * 0.6, m, 0.55));
      return { ...judged(line, model, mark >= 0), ...(mark >= 0 && { mark }) };
    }
    case 'junto': {
      const off = answer === 'juntas' ? 0 : (rnd() < 0.5 ? -1 : 1) * cents();
      const line = [base, base + off];
      line.forEach((m) => sing(0, m, 2.6));
      const together = [base, base].map((m) => ({ m, t: 3.1, d: 2, voice: true }));
      return { ...common, line, ...(off && { compare: [...sounds, ...together] }) };
    }
    case 'vozes': {
      const { abre, passos } = level<Pair>(id, i);
      const step = pick(passos, rnd);
      const low = base - Math.round(abre / 2);
      const high = low + abre;
      const to = [low, high] as [number, number];
      if (answer === 'juntas') {
        const d = rnd() < 0.5 ? -step : step;
        to[0] += d;
        to[1] += d;
      } else {
        // só fecha a distância quando sobra pelo menos uma 3ª menor entre as vozes
        const d = abre - step >= 3 && rnd() < 0.5 ? -step : step;
        if (answer === 'cima') to[1] += d;
        else to[0] -= d;
      }
      [low, high].forEach((m) => note(m, 0, 1));
      to.forEach((m) => note(m, 1.1, 1.1));
      return { ...common, line: [low, high, ...to] };
    }
  }
}

export const labelOf = (q: Question, id = q.answer) =>
  q.options.find((o) => o[0] === id)?.[1] ?? id;

// ---------------------------------------------------------------------------
// Dificuldade
// ---------------------------------------------------------------------------

export interface ModuleState {
  /** Nível atual e o mais difícil já alcançado. */
  i: number;
  melhor: number;
  seguidas: number;
  dir: number;
  /** Níveis em que a escada virou. */
  viradas: number[];
  nv: number;
  /** Últimos acertos e erros, nos módulos de conjunto. */
  ult: number[];
  respostas: string[];
  n: number;
  ok: number;
}

export const newModule = (id: EarModuleId): ModuleState => {
  const i = earModule(id).inicio;
  return {
    i,
    melhor: i,
    seguidas: 0,
    dir: 0,
    viradas: [],
    nv: 0,
    ult: [],
    respostas: [],
    n: 0,
    ok: 0,
  };
};

/** Escada: 2 certas seguidas dificultam, 1 errada facilita. Conjunto: 8 em 10 abrem, 4 voltam. */
export function answerModule(
  s: ModuleState,
  id: EarModuleId,
  right: boolean,
  answer: string,
): ModuleState {
  const m = earModule(id);
  const e = {
    ...s,
    n: s.n + 1,
    ok: s.ok + (right ? 1 : 0),
    respostas: [...s.respostas, answer].slice(-3),
  };
  let step = 0;
  if (m.tipo === 'escada') {
    e.seguidas = right ? s.seguidas + 1 : 0;
    if (!right) step = -1;
    else if (e.seguidas === 2) {
      step = 1;
      e.seguidas = 0;
    }
    if (step) {
      if (s.dir && step !== s.dir) {
        e.viradas = [...s.viradas, m.niveis[s.i]!.valor as number].slice(-6);
        e.nv = s.nv + 1;
      }
      e.dir = step;
    }
  } else {
    e.ult = [...s.ult, right ? 1 : 0].slice(-10);
    const sum = e.ult.reduce((a, b) => a + b, 0);
    if (e.ult.length === 10) step = sum >= 8 ? 1 : sum <= 4 ? -1 : 0;
    if (step) e.ult = [];
  }
  e.i = Math.min(m.niveis.length - 1, Math.max(0, s.i + step));
  e.melhor = Math.max(s.melhor, e.i);
  return e;
}

/** Menor diferença ouvida com segurança: mediana das últimas viradas; null com poucos dados. */
export function threshold(s: Pick<ModuleState, 'viradas'>): number | null {
  if (s.viradas.length < 4) return null;
  const v = [...s.viradas].sort((a, b) => a - b);
  const k = Math.floor(v.length / 2);
  return v.length % 2 ? v[k]! : Math.sqrt(v[k - 1]! * v[k]!);
}

// ---------------------------------------------------------------------------
// Sessão
// ---------------------------------------------------------------------------

export interface EarTest {
  data: string;
  cents: number;
}
export interface EarState {
  v: 1;
  mods: Record<EarModuleId, ModuleState>;
  /** Por dia local: perguntas e acertos. */
  dias: Record<string, { n: number; ok: number }>;
  testes: EarTest[];
  sessoes: number;
}

export const newEarState = (): EarState => ({
  v: 1,
  mods: Object.fromEntries(EAR.modulos.map((m) => [m.id, newModule(m.id)])) as EarState['mods'],
  dias: {},
  testes: [],
  sessoes: 0,
});

/** O que já entra na sessão do dia. À mão, qualquer módulo abre a qualquer hora. */
export function unlocked(s: EarState): EarModuleId[] {
  const d = s.mods.direcao.melhor;
  return [
    'direcao',
    'desenho',
    ...(d >= 6 ? (['afinacao', 'inicio', 'segura'] as const) : []),
    ...(d >= 7 ? (['salto', 'errada'] as const) : []),
    ...(s.mods.afinacao.melhor >= 2 ? (['junto', 'vozes'] as const) : []),
  ];
}

export interface EarBlock {
  id: EarModuleId;
  /** Os exemplos já trazem a resposta e fazem parte do treino. */
  kind: 'perguntas' | 'ouvir';
  n: number;
}

/** Ouvido fino primeiro; depois, os dois módulos liberados menos praticados. */
export function buildEarSession(s: EarState): EarBlock[] {
  const free = unlocked(s);
  const fine: EarModuleId =
    free.includes('afinacao') && (s.mods.direcao.i >= 9 || s.sessoes % 2) ? 'afinacao' : 'direcao';
  const rest: EarModuleId[] = free
    .filter((x) => x !== 'direcao' && x !== 'afinacao')
    .sort((a, b) => s.mods[a].n - s.mods[b].n)
    .slice(0, EAR.sessao.blocos - 1);
  if (rest.length < EAR.sessao.blocos - 1) rest.push('direcao');
  return [fine, ...rest].flatMap((id): EarBlock[] => [
    { id, kind: 'perguntas', n: EAR.sessao.perguntas },
    { id, kind: 'ouvir', n: EAR.sessao.exemplos },
  ]);
}

/** Exemplos com a resposta dita antes: alterna as opções do nível. */
export function examples(id: EarModuleId, i: number, n: number, setup: QuestionSetup = {}) {
  const ids = optionsOf(id, i).map((o) => o[0]);
  const first = Math.floor((setup.rnd ?? Math.random)() * ids.length);
  return Array.from({ length: n }, (_, k) =>
    makeQuestion(id, i, { ...setup, force: ids[(first + k) % ids.length]! }),
  );
}

// ---------------------------------------------------------------------------
// Medir o ouvido: a escada de direção, sem dizer se acertou
// ---------------------------------------------------------------------------

/** Começa em 3 semitons. */
export const newEarTest = (): ModuleState => ({ ...newModule('direcao'), i: 5 });
/** Só as seis últimas viradas contam: o ponto de partida não pesa. */
export const earTestDone = (t: ModuleState) => t.n >= 50 || (t.n >= 32 && t.nv >= 9);

export function readEarTest(cents: number | null): string {
  if (cents === null) return 'Ainda não deu para medir. Repita num lugar silencioso.';
  if (cents > 200)
    return 'Você separa subida e descida quando a distância é grande. Comece por “Subiu ou desceu” e “Desenho de três notas”.';
  if (cents > 100)
    return 'Entre meio tom e um tom a direção ainda escapa. É a distância mais comum nas melodias, então é o que mais vale treinar agora.';
  if (cents > 35)
    return 'Você ouve a direção em meio tom. Falta afinar o ouvido para julgar a própria voz: passe também por “Voz alta, baixa ou certa”.';
  return 'Seu ouvido separa diferenças pequenas. Se a nota cantada ainda sai fora, o trabalho está na voz, não no ouvido.';
}

export const distanceText = (cents: number) =>
  cents >= 95
    ? `${(cents / 100).toFixed(1).replace('.', ',').replace(',0', '')} ${cents < 150 ? 'semitom' : 'semitons'}`
    : `${Math.round(cents)} cents`;
