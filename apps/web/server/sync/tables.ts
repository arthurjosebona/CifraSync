/**
 * Tabelas sincronizadas: nome no protocolo ↔ tabela do Drizzle ↔ schema Zod compartilhado.
 */
import {
  Group,
  GroupMember,
  GroupSetlist,
  RhythmMix,
  Setlist,
  SetlistItem,
  Song,
  SongRhythm,
  SongSync,
  Training,
  UserSettings,
} from '@cifrasync/shared';
import type { z } from 'zod';

import {
  groupMembers,
  groups,
  groupSetlists,
  rhythmMixes,
  setlistItems,
  setlists,
  songRhythms,
  songs,
  songSyncs,
  trainings,
  userSettings,
} from '../db/schema.js';

export const SYNC_TABLES = {
  songs: { table: songs, schema: Song },
  setlists: { table: setlists, schema: Setlist },
  setlistItems: { table: setlistItems, schema: SetlistItem },
  groups: { table: groups, schema: Group },
  groupMembers: { table: groupMembers, schema: GroupMember },
  groupSetlists: { table: groupSetlists, schema: GroupSetlist },
  songSyncs: { table: songSyncs, schema: SongSync },
  songRhythms: { table: songRhythms, schema: SongRhythm },
  rhythmMixes: { table: rhythmMixes, schema: RhythmMix },
  trainings: { table: trainings, schema: Training },
  userSettings: { table: userSettings, schema: UserSettings },
} as const;

export type SyncTableName = keyof typeof SYNC_TABLES;
export const SYNC_TABLE_NAMES = Object.keys(SYNC_TABLES) as SyncTableName[];

export type Row = Record<string, unknown> & {
  id: string;
  version: number;
  seq: number;
  deleted: boolean;
  updatedAt: string;
  updatedByDevice: string;
};

export type RowOf<T extends SyncTableName> = z.infer<(typeof SYNC_TABLES)[T]['schema']>;
