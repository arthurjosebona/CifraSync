/** Contas da dupla. Funções puras. */
import type { VocalTake } from '@cifrasync/sync';

import { summarize } from '../singing-eval';
import { CONTENT, PARAMS, type Item } from './content';

/** O tom de casa mais grave dos dois; longe demais, cada um treina no seu. */
export function duoTone(mine: number, partner: number): { shift: number; far: boolean } {
  return {
    shift: Math.min(mine, partner),
    far: Math.abs(mine - partner) > PARAMS.diferencaMaximaTomDaDupla,
  };
}

/** Exercícios a dois: um segura e o outro se move, ou cânone. */
export const DUO_ITEMS = CONTENT.itens.filter((i) => i.papel);

export const opposite = (item: Item) =>
  DUO_ITEMS.find((i) => i.partitura === item.partitura && i.linha !== item.linha);

/** Segura a nota ou, no cânone, entra primeiro. */
export const leads = (item: Item) =>
  item.papel === 'canone' ? item.linha === 'voz1' : item.papel === 'segurar';

/** Item cantado numa gravação de dueto. */
export const itemOfTake = (take: VocalTake, partitura: string) =>
  DUO_ITEMS.find((i) => i.partitura === partitura && i.linha === take.passage.line.part);

/** Só vale enviar o que serve de guia: 80% das notas e a gravação inteira. */
export const canSend = (take: VocalTake) =>
  !take.partial &&
  !!take.result?.length &&
  summarize(take.result).percent >= PARAMS.parceiroMinimoParaEnviar;
