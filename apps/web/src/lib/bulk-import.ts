/**
 * Importação em massa (RF-13): vários arquivos, ou um texto com várias músicas e repertórios.
 * Primeiro monta um plano; a tela grava direto ou pede para conferir. Grava tudo ou nada.
 */
import {
  isBatch,
  looseName,
  parseBatch,
  parseKey,
  type BatchItem,
  type BatchSetlist,
} from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';
import {
  addSetlistItem,
  getCurrentUserId,
  listSetlists,
  listSongs,
  saveSetlist,
  saveSong,
  uuidv7,
  type CifraDB,
  type SongInput,
} from '@cifrasync/sync';

import { readSongText, readTextFile } from './transfer';

/** Tipos de arquivo que viram música. */
export const IMPORT_TYPES = ['.txt', '.cho', '.chordpro', '.pro', '.json'];

export type PlannedSong = SongInput & { id: string; title: string };

export interface PlannedSetlist extends Omit<BatchSetlist, 'items'> {
  items: (
    | { kind: 'moment'; label: string }
    | { kind: 'song'; songId: string; title: string; transpose: number | null }
  )[];
  exists: boolean;
}

export interface ImportPlan {
  /** Músicas que serão criadas. */
  songs: PlannedSong[];
  /** Títulos que já estão na biblioteca: não são criados de novo. */
  existing: string[];
  setlists: PlannedSetlist[];
  issues: string[];
}

export interface TextSource {
  name: string;
  text: string;
}

export async function readSources(files: File[]): Promise<TextSource[]> {
  return Promise.all(files.map(async (f) => ({ name: f.name, text: await readTextFile(f) })));
}

type Candidate = Pick<Song, 'id' | 'title' | 'artist' | 'key'>;

/** Variações do nome de um item, da mais fiel à mais simplificada. */
function titleVariants(title: string): string[] {
  const noNumber = title.replace(/^\d+\s*(?:[.)ºª-]\s*)+/, '');
  const noArtist = noNumber.replace(/\s*\([^()]*\)\s*$/, '');
  return [...new Set([title, noNumber, noArtist].map(looseName))].filter(Boolean);
}

function findSong(item: Extract<BatchItem, { kind: 'song' }>, pool: Candidate[]) {
  const inParens = /\(([^()]*)\)\s*$/.exec(item.title)?.[1] ?? '';
  const artist = looseName(item.artist || inParens);
  for (const name of titleVariants(item.title)) {
    const found = pool.filter((s) => looseName(s.title) === name);
    if (!found.length) continue;
    const sameArtist = artist ? found.filter((s) => looseName(s.artist) === artist) : [];
    const best = sameArtist.length ? sameArtist : found;
    return { song: best[0]!, ambiguous: best.length > 1 };
  }
  return null;
}

/** Semitons do tom escrito até o pedido (-5 a +6), ou null se não dá para saber. */
function semitonesTo(from: string | null, to: string): number | null {
  const a = from ? parseKey(from) : null;
  const b = parseKey(to);
  if (!a || !b || a.minor !== b.minor) return null;
  const up = (((b.tonic.pc - a.tonic.pc) % 12) + 12) % 12;
  return up > 6 ? up - 12 : up;
}

export async function planImport(db: CifraDB, sources: TextSource[]): Promise<ImportPlan> {
  const plan: ImportPlan = { songs: [], existing: [], setlists: [], issues: [] };
  const inputs: (SongInput & { title: string })[] = [];
  const setlists: BatchSetlist[] = [];
  for (const { name, text } of sources) {
    if (isBatch(text) && !/\.json$/i.test(name)) {
      const batch = parseBatch(text);
      inputs.push(...batch.songs);
      setlists.push(...batch.setlists);
      plan.issues.push(...batch.issues);
      continue;
    }
    try {
      inputs.push(readSongText(name, text));
    } catch (e) {
      plan.issues.push(`${name}: ${e instanceof Error ? e.message : 'não consegui ler.'}`);
    }
  }

  // só as músicas da pessoa contam como repetidas; as de outros membros do grupo não são dela
  const me = await getCurrentUserId(db);
  const mine = (await listSongs(db)).filter((s) => s.ownerId === me);
  const identity = (s: { title: string; artist?: string }) =>
    `${looseName(s.title)}|${looseName(s.artist ?? '')}`;
  const library = new Set(mine.map(identity));
  const seen = new Map<string, string>();
  for (const input of inputs) {
    const id = identity(input);
    if (library.has(id)) {
      plan.existing.push(input.title);
      continue;
    }
    if (seen.has(id)) {
      plan.issues.push(
        seen.get(id) === input.content
          ? `${input.title}: aparece mais de uma vez, entra só uma.`
          : `${input.title}: aparece mais de uma vez com cifras diferentes; entram todas.`,
      );
      if (seen.get(id) === input.content) continue;
    }
    seen.set(id, input.content ?? '');
    plan.songs.push({ ...input, id: uuidv7() });
  }

  const planned: Candidate[] = plan.songs.map((s) => ({
    id: s.id,
    title: s.title,
    artist: s.artist ?? '',
    key: s.key ?? null,
  }));
  const pool = [...planned, ...mine];
  const names = new Set(
    (await listSetlists(db)).filter((s) => s.ownerId === me).map((s) => looseName(s.name)),
  );
  for (const sl of setlists) {
    const exists = names.has(looseName(sl.name));
    names.add(looseName(sl.name));
    const items: PlannedSetlist['items'] = [];
    for (const item of sl.items) {
      if (item.kind === 'moment') {
        items.push(item);
        continue;
      }
      const match = findSong(item, pool);
      if (!match) {
        if (!exists)
          plan.issues.push(
            `Repertório ${sl.name}: não achei a música "${item.title}", ficou de fora.`,
          );
        continue;
      }
      if (match.ambiguous && !exists)
        plan.issues.push(
          `Repertório ${sl.name}: há mais de uma "${match.song.title}"; usei a primeira.`,
        );
      const transpose = item.key ? semitonesTo(match.song.key, item.key) : null;
      if (item.key && transpose === null && !exists)
        plan.issues.push(
          `Repertório ${sl.name}: não consegui levar "${match.song.title}" para ${item.key}; fica no tom da música.`,
        );
      items.push({ kind: 'song', songId: match.song.id, title: match.song.title, transpose });
    }
    plan.setlists.push({ name: sl.name, eventDate: sl.eventDate, items, exists });
  }
  return plan;
}

/** Grava o plano numa transação só: se algo falhar, nada fica pela metade. */
export async function applyImport(
  db: CifraDB,
  plan: ImportPlan,
): Promise<{ songs: number; setlists: number }> {
  const setlists = plan.setlists.filter((s) => !s.exists);
  await db.transaction(
    'rw',
    [db.songs, db.setlists, db.setlistItems, db.outbox, db.meta],
    async () => {
      for (const song of plan.songs) await saveSong(db, song);
      for (const sl of setlists) {
        const { id } = await saveSetlist(db, { name: sl.name, eventDate: sl.eventDate });
        for (const item of sl.items)
          await addSetlistItem(
            db,
            id,
            item.kind === 'moment'
              ? item
              : { kind: 'song', songId: item.songId, transpose: item.transpose },
          );
      }
    },
  );
  return { songs: plan.songs.length, setlists: setlists.length };
}
