/**
 * Junta duas edições da mesma música feitas a partir da mesma versão (ADR 0014): a deste aparelho
 * e a que chegou do servidor, de outra pessoa do grupo ou de outro aparelho.
 */
import { mergeScores, parseScore, sameContent, stringifyScore } from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';

type SongFields = Omit<
  Song,
  'id' | 'ownerId' | 'version' | 'seq' | 'deleted' | 'updatedAt' | 'updatedByDevice'
>;
const FIELDS: readonly (keyof SongFields)[] = [
  'title',
  'artist',
  'key',
  'capo',
  'transpose',
  'style',
  'bpm',
  'durationSec',
  'scrollSpeed',
  'content',
  'chordPrefs',
  'score',
  'notes',
];

export interface MergedSong {
  /** A música que chegou com as minhas mudanças por cima; em conflito, fica a minha. */
  song: Song;
  /** Os dois mudaram a letra ou o mesmo ponto da partitura: juntar perderia texto de alguém. */
  conflict: boolean;
  /** Compassos em conflito (a partir de 0), quando é só isso. */
  measures: number[];
}

export function mergeSongs(base: SongFields, mine: SongFields, theirs: Song): MergedSong {
  const song: Song = { ...theirs };
  let conflict = false;
  let measures: number[] = [];
  const take = <K extends keyof SongFields>(k: K, v: SongFields[K]) => {
    (song as SongFields)[k] = v;
  };
  for (const k of FIELDS) {
    if (sameContent(mine[k], base[k]) || sameContent(mine[k], theirs[k])) continue;
    take(k, mine[k]);
    // nos campos simples vale a última escrita; texto e partitura não podem se perder
    if (sameContent(theirs[k], base[k]) || (k !== 'content' && k !== 'score')) continue;
    const [b, m, t] = [base.score, mine.score, theirs.score].map((s) =>
      s && k === 'score' ? parseScore(s).score : null,
    );
    if (!b || !m || !t) {
      conflict = true;
      continue;
    }
    const merged = mergeScores(b, m, t);
    song.score = stringifyScore(merged.score);
    if (merged.general || merged.measures.length) {
      conflict = true;
      if (!merged.general) measures = merged.measures;
    }
  }
  return { song, conflict, measures };
}
