/**
 * Sincronia do playback que vale para uma música: a do grupo (de qualquer membro), a que veio
 * dentro da partitura (versões antigas do app) ou o ajuste só desta pessoa.
 */
import type { Score, SyncPoint } from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';
import { getSongSync, type Playback } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';

import { db } from './data';

export interface PlaybackSync {
  points: SyncPoint[];
  /** Andamento constante; null = segue cada ponto (ou o BPM da música, se for um só). */
  bpm: number | null;
}

export interface SharedSync extends PlaybackSync {
  fileName: string;
  /** Vazia quando a sincronia veio de uma versão antiga do app. */
  fileHash: string;
  /** Quem sincronizou. */
  userId: string;
}

/** Sincronia que todos os que têm a música recebem. */
export function sharedSyncOf(
  row: SharedSync | undefined,
  written: Score | null,
  song: Pick<Song, 'ownerId'> | null | undefined,
): SharedSync | null {
  if (row) {
    const { points, bpm, fileName, fileHash, userId } = row;
    return { points, bpm, fileName, fileHash, userId };
  }
  const old = written?.playback;
  if (!old?.points.length || !song) return null;
  return {
    points: old.points,
    bpm: old.bpm ?? null,
    fileName: old.file ?? '',
    fileHash: '',
    userId: song.ownerId,
  };
}

/** Ajuste só desta pessoa, neste aparelho. */
export function ownSyncOf(audio: Playback | null | undefined): PlaybackSync | null {
  return audio?.sync ? { points: audio.sync, bpm: audio.syncBpm ?? null } : null;
}

/**
 * Lê a sincronia do grupo. Com a música tocando, a mudança de um colega espera a pausa: a
 * partitura não pode pular no meio de uma apresentação.
 */
export function useSharedSync(
  song: Song | null | undefined,
  written: Score | null,
  myId: string | undefined,
  playing: boolean,
): SharedSync | null {
  const songId = song?.id;
  const latest = useLiveQuery(
    async () => ({ songId, row: songId ? await getSongSync(db, songId) : undefined }),
    [songId],
  );
  const [held, setHeld] = useState<{ songId?: string; sync: SharedSync | null }>({ sync: null });
  if (latest && latest.songId === songId) {
    const next = sharedSyncOf(latest.row, written, song);
    const changed = held.songId !== songId || JSON.stringify(next) !== JSON.stringify(held.sync);
    const wait = playing && held.songId === songId && next?.userId !== myId;
    if (changed && !wait) setHeld({ songId, sync: next });
  }
  return held.songId === songId ? held.sync : null;
}

/** A música está em algum repertório de grupo? E quem são as pessoas (para mostrar o nome). */
export function useSongGroup(songId: string | undefined, userId: string | undefined) {
  return useLiveQuery(async () => {
    // tudo de uma vez: leituras encadeadas fazem o Dexie deixar de observar as tabelas
    const [items, shared, profile] = await Promise.all([
      songId ? db.setlistItems.where('songId').equals(songId).toArray() : [],
      db.groupSetlists.toArray(),
      userId ? db.profiles.get(userId) : undefined,
    ]);
    const setlists = new Set(shared.filter((g) => !g.deleted).map((g) => g.setlistId));
    return {
      inGroup: items.some((i) => !i.deleted && setlists.has(i.setlistId)),
      author: profile ? profile.name || `@${profile.username}` : null,
    };
  }, [songId, userId]);
}

/** Impressão digital do conteúdo: o mesmo arquivo dá o mesmo valor em qualquer aparelho. */
export async function hashFile(data: ArrayBuffer): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function useFileHash(data: ArrayBuffer | undefined): string | null {
  const [result, setResult] = useState<{ data: ArrayBuffer; hash: string } | null>(null);
  useEffect(() => {
    if (!data) return;
    let active = true;
    // sem hash (página sem HTTPS), só não há aviso de arquivo diferente
    hashFile(data).then(
      (hash) => active && setResult({ data, hash }),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [data]);
  return result && result.data === data ? result.hash : null;
}
