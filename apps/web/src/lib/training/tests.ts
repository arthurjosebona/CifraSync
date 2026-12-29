/** Contas do teste inicial, do teste da etapa e do teste de condições. Funções puras. */
import type {
  ConditionsTest,
  SectionScore,
  StagePart,
  VocalNoteResult,
  VocalPassage,
} from '@cifrasync/sync';

import { barRange, buildPlan, type SingingPlan } from '../singing';
import type { SungPoint } from '../singing-eval';
import {
  builtInScore,
  CONTENT,
  getItem,
  itemPassage,
  line,
  splitShift,
  type ScoreSource,
  trainingSongId,
} from './content';
import { diagnose, firmRun, heldBars } from './diagnose';
import type { Stage } from './engine';

const { inicial } = CONTENT.medidas;
const [FIRST, SECOND] = CONTENT.testes;

export const embeddedSource = (id: string): ScoreSource => {
  const score = builtInScore(id)!;
  return { score, songId: trainingSongId(id), title: score.title };
};

export function initialPlan(shift: number): { plan: SingingPlan; source: ScoreSource } {
  const source = embeddedSource(inicial.partitura);
  const passage: VocalPassage = {
    bars: barRange(0, source.score.measures.length - 1),
    line: line(inicial.linha),
    other: line(inicial.outra),
    ...splitShift(shift),
    bpm: source.score.bpm,
  };
  return { source, plan: buildPlan(source.score, passage)! };
}

export function scoreInitial(result: readonly VocalNoteResult[]) {
  const parts = inicial.secoes.map(({ compassos: [a, b], notas }): SectionScore => ({
    right: result.filter((r) => r.measure >= a - 1 && r.measure <= b - 1 && r.verdict === 'afinada')
      .length,
    of: notas,
  }));
  const d = diagnose(result);
  return {
    right: parts.reduce((n, p) => n + p.right, 0),
    total: parts.reduce((n, p) => n + p.of, 0),
    sections: { soltas: parts[0]!, duasNotas: parts[1]!, cincoNotas: parts[2]! },
    sides: { above: d.above, below: d.below },
  };
}

interface StageStep {
  id: StagePart;
  name: string;
  how: string;
}
const FIRST_PARTS: StageStep[] = [
  { id: 'melodia', name: 'Melodia', how: 'Um acorde dá o tom. Depois, cante sem modelo.' },
  { id: 'mover', name: 'A sua voz anda', how: 'A outra voz segura uma nota; a sua se move.' },
  { id: 'segurar', name: 'A sua voz segura', how: 'Segure a sua nota enquanto a outra anda.' },
];
/** O que o teste pede em cada etapa e dia. */
export const stageParts = (stage: Stage, part: number): StageStep[] =>
  stage === 1
    ? FIRST_PARTS
    : [
        {
          id: 'musica',
          name: 'Música inteira',
          how: 'Um acorde dá o tom. Cante com a letra, sozinho, até o fim.',
        },
        {
          id: 'canone',
          name: part === 0 ? 'Cânone, você primeiro' : 'Cânone, você depois',
          how:
            part === 0
              ? 'Um acorde dá o tom. Você começa e o app entra depois.'
              : 'Um acorde dá o tom. O app começa: conte seis compassos e entre.',
        },
      ];
/** As duas linhas do teste, no tom escrito. */
export const STAGE_RANGE: Record<Stage, readonly [number, number]> = { 1: [55, 62], 2: [55, 64] };

type FirstPart = 'melodia' | 'mover' | 'segurar';

export function stagePlan(stage: Stage, part: number, id: StagePart, shift: number) {
  if (stage === 2) {
    const item = getItem(SECOND.dias[part]![id as 'musica' | 'canone'])!;
    const source = embeddedSource(item.partitura);
    const passage = itemPassage(item, shift);
    // sozinho é sozinho: nem a guia da outra voz
    if (id === 'musica') passage.other = null;
    return { source, plan: buildPlan(source.score, passage)! };
  }
  const test = FIRST.dias[part]!;
  const source = embeddedSource(test.partitura);
  const { linha, outra, compassos } = test[id as FirstPart];
  const [from, to] = compassos;
  const passage: VocalPassage = {
    // o acorde do primeiro compasso dá o tom a cada parte
    bars: [{ measure: 0 }, ...barRange(Math.max(1, from - 1), to - 1)],
    line: line(linha),
    other: outra ? line(outra) : null,
    ...splitShift(shift),
    bpm: source.score.bpm,
  };
  return { source, plan: buildPlan(source.score, passage)! };
}

export function scoreStage(
  stage: Stage,
  part: number,
  id: StagePart,
  plan: SingingPlan,
  result: readonly VocalNoteResult[],
  sung: readonly SungPoint[],
): { score: SectionScore; passed: boolean } {
  if (stage === 2) {
    const goal = id === 'musica' ? SECOND.passaMusica : SECOND.passaCanone;
    const right = result.filter((r) => r.verdict === 'afinada').length;
    const of = plan.mine.length;
    const last = result.length === of && result.at(-1)?.verdict === 'afinada';
    return {
      score: { right, of },
      passed: right >= Math.ceil(of * goal.proporcao) && (last || !goal.ultimaAfinada),
    };
  }
  const { passa } = FIRST.dias[part]![id as FirstPart];
  if (typeof passa === 'number') {
    const right = result.filter((r) => r.verdict === 'afinada').length;
    return { score: { right, of: plan.mine.length }, passed: right >= passa };
  }
  const bars = heldBars(plan, sung);
  const right = firmRun(bars);
  return {
    score: { right, of: bars.length },
    passed: right >= passa.compassosSeguidosSemTroca,
  };
}

export type Condition = keyof ConditionsTest['results'];
export const CONDITIONS: { id: Condition; name: string; how: string; shift: number }[] = [
  { id: 'conforto', name: 'Tom confortável', how: 'Em “nu”, no seu tom de casa.', shift: 0 },
  { id: 'acima', name: '4 semitons acima', how: 'A mesma frase, mais aguda.', shift: 4 },
  { id: 'abaixo', name: '4 semitons abaixo', how: 'A mesma frase, mais grave.', shift: -4 },
  {
    id: 'letra',
    name: 'Com letra',
    how: 'Cante “vou can-tar a-qui”, uma sílaba por nota.',
    shift: 0,
  },
  {
    id: 'acordes',
    name: 'Com acordes',
    how: 'De novo em “nu”, com um acorde por baixo.',
    shift: 0,
  },
];

/** O que fazer em cada caso; a comparação é sempre com o tom confortável. */
export function remedies(r: ConditionsTest['results']): string[] {
  const rate = (k: Condition) => r[k].right / Math.max(1, r[k].of);
  const base = rate('conforto');
  const worse = (k: Condition) => base - rate(k) >= 0.3;
  const out: string[] = [];
  if (worse('acima'))
    out.push(
      'O erro aparece no agudo. Fique no tom de casa e suba um semitom por semana, só enquanto continuar fácil.',
    );
  if (worse('abaixo')) out.push('O erro aparece no grave. Suba o tom de casa em dois semitons.');
  if (worse('letra'))
    out.push(
      'O erro aparece com a letra. Aprenda a melodia em “nu” primeiro e treine a troca de vogal.',
    );
  if (rate('letra') - base >= 0.3)
    out.push('Com letra saiu melhor do que em “nu”. Aprenda as melodias já com a letra.');
  if (worse('acordes'))
    out.push(
      'O erro aparece quando há acordes. Comece só com o bordão e ligue o acompanhamento aos poucos.',
    );
  if (!out.length)
    out.push(
      base < 0.8
        ? 'O erro aparece em todas as condições. Grave, ache a primeira nota que saiu errada e compare com a certa, uma nota por vez.'
        : 'Nenhuma condição atrapalhou mais do que as outras. Siga com o treino: cantar, julgar e só então conferir.',
    );
  return out;
}
