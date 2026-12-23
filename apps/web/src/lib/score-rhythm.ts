/** Escreve uma duração em figuras, respeitando os tempos do compasso. */
import { beatTicks, elementTicks, NOTE_BASES, type NoteBase, type TimeSig } from '@cifrasync/core';

export interface Figure {
  base: NoteBase;
  dots: number;
}

const FIGURES = NOTE_BASES.flatMap((base) => [0, 1].map((dots) => ({ base, dots })))
  .map((f) => ({ ...f, ticks: elementTicks(f) }))
  .sort((a, b) => b.ticks - a.ticks);

/** A figura pode começar nesta posição sem esconder os tempos do compasso? */
function reads(
  pos: number,
  left: number,
  f: Figure & { ticks: number },
  time: TimeSig,
  rest: boolean,
): boolean {
  const beat = beatTicks(time);
  const compound = beat > (4 * 5040) / time.den;
  const into = pos % beat;
  if (into) {
    if (f.ticks <= beat - into) return !rest || !f.dots;
    // síncope comum: colcheia, semínima, colcheia
    return !rest && !compound && into === beat / 2 && f.ticks === beat && left <= beat + 2;
  }
  if (f.ticks < beat) return !rest || !f.dots;
  if (compound) return f.ticks % beat === 0;
  if (rest) return !f.dots && pos % f.ticks === 0;
  return f.ticks % (beat / 2) === 0;
}

/**
 * Figuras que somam `ticks` a partir de `pos` (no compasso), da maior para a menor possível.
 * Num compasso inteiro sai a figura dele: semibreve em 4/4, mínima pontuada em 3/4 e 6/8.
 * `null` se a duração não cabe em figuras simples.
 */
export function spellTicks(
  pos: number,
  ticks: number,
  time: TimeSig,
  rest = false,
): Figure[] | null {
  const out: Figure[] = [];
  let at = pos;
  let left = ticks;
  while (left > 2) {
    const f = FIGURES.find((x) => x.ticks <= left + 2 && reads(at, left, x, time, rest));
    if (!f) return null;
    out.push({ base: f.base, dots: f.dots });
    at += f.ticks;
    left -= f.ticks;
  }
  return out;
}
