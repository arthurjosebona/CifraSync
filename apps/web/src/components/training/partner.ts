import { getVocalAudio, type VocalTake } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { buildPlan } from '../../lib/singing';
import { getItem, itemPassage, type Item, type ScoreSource } from '../../lib/training/content';
import { itemRange, overflow } from '../../lib/training/tone';
import { openVoice } from '../../lib/voice-playback';
import type { Guide } from '../singing/useSinging';
import type { Training } from './useTraining';

export interface PartnerTake {
  take: VocalTake;
  data: ArrayBuffer;
}

export const shiftOfTake = (t: VocalTake) => t.passage.semitones + 12 * t.passage.octave;

/** Gravações do parceiro que servem de outra voz nestes itens; `undefined` enquanto carrega. */
export function usePartnerTakes(items: readonly string[], training: Training, wanted: boolean) {
  const { scores, voice } = training;
  const key = items.join();
  return useLiveQuery(async () => {
    const out = new Map<string, PartnerTake>();
    if (!wanted) return out;
    for (const id of key.split(',')) {
      const item = getItem(id);
      const source = item && scores(item.partitura);
      if (!item?.outra || !source) continue;
      const bars = JSON.stringify(itemPassage(item, 0).bars.map((b) => b.measure));
      const range = itemRange(item, scores);
      const fits = (t: VocalTake) =>
        t.kind === 'imported' &&
        !t.partial &&
        t.passage.line.part === item.outra &&
        JSON.stringify(t.passage.bars.map((b) => b.measure)) === bars &&
        (!voice || overflow(range, shiftOfTake(t), voice) === 0);
      const takes = await db.vocalTakes.where('songId').equals(source.songId).sortBy('createdAt');
      const take = takes.findLast(fits);
      const audio = take && (await getVocalAudio(db, take.id));
      if (take && audio) out.set(id, { take, data: audio.data });
    }
    return out;
  }, [key, wanted, scores, voice]);
}

/** Uma gravação escolhida pela pessoa, com o áudio. */
export const usePartnerTake = (take: VocalTake | null) =>
  useLiveQuery(async (): Promise<PartnerTake | null> => {
    const audio = take && (await getVocalAudio(db, take.id));
    return audio ? { take, data: audio.data } : null;
  }, [take?.id]);

/** A voz gravada no lugar da outra linha. */
export function usePartnerGuide(
  partner: PartnerTake | null,
  source: ScoreSource,
  player: ScorePlayer,
): Guide | null {
  return useMemo(() => {
    if (!partner) return null;
    const { take, data } = partner;
    const plan = buildPlan(source.score, take.passage);
    if (!plan) return null;
    const voice = openVoice(player.context(), data, take.lead);
    return { id: take.id, name: take.lineName, plan, voice };
  }, [partner, source, player]);
}

/** "Você segura a nota", "Você entra depois". */
export const roleText = (item: Item) =>
  item.papel === 'segurar'
    ? 'Você segura a nota. '
    : item.papel === 'mover'
      ? 'Você move. '
      : item.papel === 'canone'
        ? `Você entra ${item.linha === 'voz1' ? 'primeiro' : 'depois'}. `
        : '';
