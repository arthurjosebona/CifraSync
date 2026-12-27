/** Tom de casa e tom de cada exercício. A conta parte da tônica escrita, G3. Funções puras. */
import { formatPitch } from '@cifrasync/core';

import { pitchFromMidi } from '../score-edit';
import { PARAMS, type Item, type Scores, itemPlan } from './content';

export const TONIC = 55;
export const noteOf = (midi: number) => formatPitch(pitchFromMidi(midi, 'C'));
/** Nota da tônica num tom: "E3". */
export const tonicName = (shift: number) => noteOf(TONIC + shift);

export interface Voice {
  low: number;
  /** Mais aguda em voz de peito: é a que define o tom. */
  chest: number;
}

const MARGIN = PARAMS.margemSemitons;

/** Tom de casa sugerido: grau 1 e grau 5 longe das pontas; entre os que servem, o do meio. */
export function suggestHome({ low, chest }: Voice): { shift: number; tight: boolean } {
  const first = low + MARGIN - TONIC;
  const last = chest - MARGIN - 7 - TONIC;
  if (first <= last) return { shift: Math.ceil((first + last) / 2), tight: false };
  // não cabe com folga: divide o aperto entre as duas pontas
  return { shift: Math.round((first + last) / 2), tight: true };
}

export function overflow(range: readonly [number, number], shift: number, voice: Voice): number {
  return (
    Math.max(0, voice.low + MARGIN - (range[0] + shift)) +
    Math.max(0, range[1] + shift - (voice.chest - MARGIN))
  );
}

/** Notas das duas linhas: os papéis são trocados, então as duas precisam caber. */
export function itemRange(item: Item, scores: Scores): [number, number] {
  const plan = itemPlan(item, scores, 0);
  const all = plan
    ? [...plan.mine, ...(item.outra && item.outra !== 'guia' ? plan.other : [])].map((n) => n.midi)
    : item.extensao;
  return [Math.min(...all), Math.max(...all)];
}

/** Tom do exercício: o de casa ou, se não couber, o mais próximo que cabe. */
export function fitShift(
  range: readonly [number, number],
  home: number,
  voice: Voice | null,
): { shift: number; tight: boolean } {
  if (!voice) return { shift: home, tight: false };
  let best = { shift: home, cost: Infinity };
  for (let shift = -30; shift <= 24; shift++) {
    const cost = overflow(range, shift, voice) * 1000 + Math.abs(shift - home);
    if (cost < best.cost) best = { shift, cost };
  }
  return { shift: best.shift, tight: best.cost >= 1000 };
}
