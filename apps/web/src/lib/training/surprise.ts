/**
 * Melodia surpresa: sequência nova com graus já dominados, para saber se a pessoa canta ou decorou.
 * A mesma semente dá a mesma melodia. Graus 1 a 6 da escala maior; 1 = tônica. Funções puras.
 */
import { formatPitch, parseScore, type Score } from '@cifrasync/core';

import { pitchFromMidi } from '../score-edit';
import { buildPlan, type SingingPlan } from '../singing';
import { CONTENT, builtInScore, itemPassage, line, splitShift } from './content';
import { TONIC } from './tone';

export interface Rules {
  graus: number[];
  notas: number;
  saltoMax: number;
  saltosGrandes: number;
  inicio: number[];
  fim: number[];
  viradas: number;
}
export const RULES: Rules = {
  graus: [1, 2, 3, 4, 5],
  notas: 5,
  saltoMax: 2,
  saltosGrandes: 0,
  inicio: [1, 3, 5],
  fim: [1, 3],
  viradas: 1,
};
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];

const random = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const turns = (g: readonly number[]) => {
  const d = g.slice(1).map((x, i) => Math.sign(x - g[i]!));
  return d.slice(1).filter((x, i) => x !== d[i]).length;
};

/** Começa e termina em grau permitido, não repete a vizinha, respeita os saltos e muda de direção. */
export function isValid(g: readonly number[], r: Rules = RULES): boolean {
  const s = g.slice(1).map((x, i) => Math.abs(x - g[i]!));
  return (
    g.length === r.notas &&
    g.every((x) => r.graus.includes(x)) &&
    r.inicio.includes(g[0]!) &&
    r.fim.includes(g.at(-1)!) &&
    s.every((x) => x > 0 && x <= 4) &&
    s.filter((x) => x > r.saltoMax).length <= r.saltosGrandes &&
    turns(g) >= r.viradas
  );
}

/** `avoid`: sequências já treinadas ("5-4-3-2-1"). Devolve null se não achar em 500 tentativas. */
export function makeMelody(
  seed: number,
  rules: Partial<Rules> = {},
  avoid: readonly string[] = [],
): number[] | null {
  const r = { ...RULES, ...rules };
  const next = random(seed);
  for (let k = 0; k < 500; k++) {
    const g = Array.from({ length: r.notas }, () => r.graus[Math.floor(next() * r.graus.length)]!);
    if (isValid(g, r) && !avoid.includes(g.join('-'))) return g;
  }
  return null;
}
export const toMidi = (degrees: readonly number[], tonic: number) =>
  degrees.map((g) => tonic + SEMITONES[g - 1]!);

/** Padrões que as partituras do treino já ensinam. */
const taught = () =>
  CONTENT.itens.flatMap((i) => {
    if (i.notas !== RULES.notas) return [];
    const score = builtInScore(i.partitura);
    const plan = score && buildPlan(score, itemPassage(i, 0));
    return plan ? [plan.mine.map((n) => SEMITONES.indexOf(n.midi - TONIC) + 1).join('-')] : [];
  });

export const HOW_MANY = 3;

/** As melodias do dia. Semente: o dia e a conta. */
export function melodiesOf(day: string, account: string, sixth: boolean): number[][] {
  let seed = 0;
  for (const c of `${day}|${account}`) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) | 0;
  const avoid = taught();
  const out: number[][] = [];
  const rules = sixth ? { graus: [...RULES.graus, 6] } : {};
  // uma semente pode não achar nada em 500 tentativas; a seguinte acha
  for (let i = 0; out.length < HOW_MANY && i < 50; i++) {
    const g = makeMelody(seed + i * 7919, rules, avoid);
    if (!g) continue;
    avoid.push(g.join('-'));
    out.push(g);
  }
  return out;
}

const BPM = 72;

/** Eco, como as cinco notas: dois compassos da guia, dois da pessoa. */
function echoScore(degrees: readonly number[]): Score {
  const names = toMidi(degrees, TONIC).map((m) => formatPitch(pitchFromMidi(m, 'G')));
  const bars = [
    names
      .slice(0, 4)
      .map((n) => `${n}/4`)
      .join(' '),
    `${names[4]}/2. R/4`,
  ];
  return parseScore({
    format: 'cifrasync-score',
    version: 1,
    title: 'Melodia surpresa',
    artist: '',
    key: 'G',
    time: '4/4',
    bpm: BPM,
    parts: [
      { id: 'guia', name: 'Guia (o app toca)', clef: 'treble8', instrument: 'piano' },
      { id: 'canto', name: 'Canto (você)', clef: 'treble8', instrument: 'flute' },
    ],
    measures: [
      ...bars.map((guia) => ({ notes: { guia } })),
      ...bars.map((canto) => ({ notes: { canto } })),
    ],
  }).score!;
}

export function melodyPlan(degrees: readonly number[], shift: number): SingingPlan {
  return buildPlan(echoScore(degrees), {
    bars: [0, 1, 2, 3].map((measure) => ({ measure })),
    line: line('canto'),
    other: line('guia'),
    ...splitShift(shift),
    bpm: BPM,
  })!;
}
