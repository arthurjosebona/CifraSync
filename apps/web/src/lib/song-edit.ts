/** Gravações numa música que outra pessoa do grupo também pode estar editando (ADR 0014). */
import { parseScore, stringifyScore, type Score } from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';
import { getSong, mergeSongs, saveSong, type SongInput } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';

import { db } from './data';
import { syncFastFor } from './sync';

/**
 * Salva o que foi mudado desde que a tela abriu (`opened`), juntando com o que chegou de outra
 * pessoa nesse meio tempo. Devolve `false` se havia conflito e a pessoa preferiu não sobrescrever.
 */
export async function saveEdited(opened: Song, changes: Omit<SongInput, 'id'>): Promise<boolean> {
  const now = await getSong(db, opened.id);
  if (!now) throw new Error('Esta música foi apagada enquanto você editava.');
  const mine = { ...opened, ...changes };
  const { song, conflict, measures } = mergeSongs(opened, mine, now);
  if (conflict) {
    const where = measures.length
      ? `${measures.length > 1 ? 'os compassos' : 'o compasso'} ${measures.map((m) => m + 1).join(', ')}`
      : 'a mesma parte';
    if (
      !confirm(
        `Outra pessoa mudou ${where} desta música enquanto você editava. Salvar a sua versão por cima?`,
      )
    )
      return false;
  }
  const fields = Object.keys(changes) as (keyof typeof changes)[];
  await saveSong(db, {
    id: opened.id,
    ...(Object.fromEntries(fields.map((k) => [k, song[k]])) as typeof changes),
  });
  return true;
}

/** Muda um ponto da partitura a partir do que está gravado agora, não do que está na tela. */
export async function updateScore(songId: string, change: (s: Score) => Score): Promise<void> {
  const song = await getSong(db, songId);
  const score = song?.score ? parseScore(song.score).score : null;
  if (score) await saveSong(db, { id: songId, score: stringifyScore(change(score)) });
}

/** Com a tela de uma música do grupo aberta, busca as mudanças dos colegas a cada 15 s. */
export function useFastSync(on: boolean) {
  useEffect(() => {
    if (!on) return;
    syncFastFor(15_000);
    const t = setInterval(() => syncFastFor(15_000), 15_000);
    return () => clearInterval(t);
  }, [on]);
}

/**
 * Texto da partitura a mostrar. Com a música tocando, a mudança de um colega espera a pausa; a
 * feita neste aparelho entra na hora.
 */
export function useSteadyScore(song: Song | null | undefined, playing: boolean) {
  const device = useLiveQuery(async () => (await db.meta.get('deviceId'))?.value, []);
  const [held, setHeld] = useState<{ id: string | undefined; score: string | null | undefined }>({
    id: undefined,
    score: undefined,
  });
  const wait = playing && held.id === song?.id && song?.updatedByDevice !== device;
  if (!wait && (held.id !== song?.id || held.score !== song?.score))
    setHeld({ id: song?.id, score: song?.score });
  return wait ? held.score : song?.score;
}
