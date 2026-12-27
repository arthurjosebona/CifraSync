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
  line,
  splitShift,
  type ScoreSource,
  trainingSongId,
} from './content';
import { diagnose, firmRun, heldBars } from './diagnose';
import { STAGE_TEST } from './engine';

const { inicial } = CONTENT.medidas;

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

export const STAGE_PARTS: { id: StagePart; name: string; how: string }[] = [
  { id: 'melodia', name: 'Melodia', how: 'Um acorde dá o tom. Depois, cante sem modelo.' },
  { id: 'mover', name: 'A sua voz anda', how: 'A outra voz segura uma nota; a sua se move.' },
  { id: 'segurar', name: 'A sua voz segura', how: 'Segure a sua nota enquanto a outra anda.' },
];

export function stagePlan(part: number, id: StagePart, shift: number) {
  const test = STAGE_TEST.dias[part]!;
  const source = embeddedSource(test.partitura);
  const { linha, outra, compassos } = test[id];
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
  part: number,
  id: StagePart,
  plan: SingingPlan,
  result: readonly VocalNoteResult[],
  sung: readonly SungPoint[],
): { score: SectionScore; passed: boolean } {
  const { passa } = STAGE_TEST.dias[part]![id];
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
