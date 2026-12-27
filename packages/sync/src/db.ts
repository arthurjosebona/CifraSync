/**
 * Banco local (IndexedDB via Dexie): espelho das tabelas do servidor + fila de mutações.
 * A UI lê e grava só aqui; o motor de sync leva as mudanças ao servidor (ADR 0005).
 */
import type {
  Group,
  GroupMember,
  GroupSetlist,
  Profile,
  RhythmMix,
  Setlist,
  SetlistItem,
  Song,
  SongRhythm,
  SongSync,
  Training,
  UserSettings,
} from '@cifrasync/shared';
import Dexie, { type EntityTable, type Transaction } from 'dexie';

import { uuidv7 } from './ids';

/** Música no banco local: a entidade + palavras normalizadas para busca (não sincronizadas). */
export type LocalSong = Song & { _words: string[] };

/**
 * Playback (áudio) de uma música. Fica só neste aparelho: o arquivo é grande demais para o
 * banco gratuito. Os pontos de sincronia viajam dentro da partitura.
 */
export interface Playback {
  songId: string;
  name: string;
  type: string;
  /** Bytes, e não Blob: o WebKit (iPhone e app Linux) pode falhar ao guardar Blob no IndexedDB. */
  data: ArrayBuffer;
  /** Ajuste só desta pessoa, neste aparelho: tem prioridade sobre a sincronia do grupo. */
  sync?: { bar: number; time: number }[];
  /** Andamento constante da sincronia própria. */
  syncBpm?: number;
}

export interface SoundFontPreset {
  /** "banco:sub-banco:programa" */
  key: string;
  name: string;
}

/**
 * Arquivo de sons (SoundFont) deste aparelho. Os bytes ficam em outra tabela, para as listas da
 * tela não carregarem dezenas de MB.
 */
export interface SoundFont {
  /** Impressão digital do conteúdo: o mesmo arquivo tem o mesmo id em qualquer aparelho. */
  id: string;
  name: string;
  size: number;
  presets: SoundFontPreset[];
}

export interface SoundFontData {
  id: string;
  data: ArrayBuffer;
}

/** Arquivo de ritmo (estilo de teclado) deste aparelho. */
export interface StyleFile {
  /** Impressão digital do conteúdo. */
  id: string;
  name: string;
  /** Pasta em que estava, para agrupar na escolha ("Gaúchos"). */
  folder: string;
  /** Fórmula de compasso ("3/4") e andamento do próprio ritmo. */
  time: string;
  bpm: number;
  /** Trechos que ele tem ("Main A", "Fill In AA"…). */
  sections: string[];
  data: ArrayBuffer;
}

/** Linha cantada: uma voz da pauta e, onde houver acorde, a nota de cima ou a de baixo. */
export interface VocalLine {
  part: string;
  voice: number;
  pick: 'top' | 'bottom';
}

export interface VocalBar {
  /** Índice do compasso escrito. */
  measure: number;
  /** Só prepara a entrada: toca, mas não é avaliado. */
  lead?: boolean;
}

/** O que foi cantado: basta para montar de novo o mesmo trecho, no mesmo tempo. */
export interface VocalPassage {
  bars: VocalBar[];
  line: VocalLine;
  other: VocalLine | null;
  /** Mudança de tom sobre a partitura escrita. */
  semitones: number;
  /** Oitavas inteiras somadas só às vozes. */
  octave: number;
  bpm: number;
}

export type VocalVerdict =
  'afinada' | 'baixa' | 'alta' | 'outra-nota' | 'outra-oitava' | 'outra-voz' | 'nao-cantada';

export interface VocalNoteResult {
  midi: number;
  measure: number;
  lastMeasure: number;
  /** Segundos desde o começo do trecho. */
  start: number;
  end: number;
  verdict: VocalVerdict;
  /** Desvio da nota pedida, em cents; null = não cantada. */
  cents: number | null;
}

/**
 * Gravação de canto. Fica só neste aparelho, nunca na sincronização; o áudio está em outra
 * tabela, para as listas não o carregarem.
 */
export interface VocalTake {
  id: string;
  songId: string;
  title: string;
  createdAt: string;
  /** imported = veio de outra pessoa, para servir de guia. */
  kind: 'own' | 'imported';
  passage: VocalPassage;
  lineName: string;
  /** Duração do trecho. */
  seconds: number;
  /** Quanto o áudio começa antes do trecho. */
  lead: number;
  /** Bytes do áudio. */
  size: number;
  /** Parou antes do fim. */
  partial?: boolean;
  tolerance?: number;
  result?: VocalNoteResult[];
  /** Gravação que servia de guia. */
  guideId?: string;
}

export interface VocalAudio {
  id: string;
  /** WAV mono de 16 bits. */
  data: ArrayBuffer;
  /** Altura cantada: pares (segundos, semitons) em Float32; NaN = silêncio. */
  curve?: ArrayBuffer;
}

export type SyncedTable =
  | 'songs'
  | 'setlists'
  | 'setlistItems'
  | 'groups'
  | 'groupMembers'
  | 'groupSetlists'
  | 'userSettings'
  | 'songSyncs'
  | 'songRhythms'
  | 'rhythmMixes'
  | 'trainings';

export interface Mutation {
  /** Chave local autoincremental (ordem de envio). */
  localSeq?: number;
  /** Id único da mutação (idempotência no servidor). */
  mid: string;
  table: SyncedTable;
  op: 'upsert' | 'delete';
  rowId: string;
  /** Versão do registro no servidor quando a edição começou. */
  baseVersion: number;
  /** Campos alterados (upsert) — o registro completo, sem campos locais. */
  data: Record<string, unknown>;
  /** O registro antes da edição (músicas e treino). Não é enviado: serve para juntar edições. */
  base?: Record<string, unknown>;
  createdAt: string;
  /** true enquanto um envio está em andamento (não pode ser fundido com edições novas). */
  inFlight: boolean;
}

export interface MetaEntry {
  key: string;
  value: unknown;
}

/** A versão anterior ignorava as tabelas novas que já chegavam no pull: baixa tudo de novo. */
async function pullAgain(tx: Transaction) {
  const cursors = (await tx.table('meta').get('cursors'))?.value as
    Record<string, number> | undefined;
  if (cursors)
    await tx.table('meta').put({
      key: 'cursors',
      value: Object.fromEntries(Object.keys(cursors).map((k) => [k, 0])),
    });
}

/** O treino ficava em três tabelas só deste aparelho: passa para a que sincroniza, já na fila. */
async function trainingToSync(tx: Transaction) {
  const meta = tx.table('meta');
  const read = async (key: string) => (await meta.get(key))?.value as string | undefined;
  const rows: Training[] = [];
  let userId = (await read('userId')) ?? (await read('localUserId'));
  if (!userId) await meta.put({ key: 'localUserId', value: (userId = uuidv7()) });
  const now = new Date().toISOString();
  for (const [name, kind] of [
    ['trainingProfile', 'perfil'],
    ['trainingRecords', 'registro'],
    ['trainingSessions', 'sessao'],
  ] as const)
    for (const data of (await tx.table(name).toArray()) as Record<string, unknown>[])
      rows.push({
        id: kind === 'perfil' ? userId : uuidv7(),
        version: 0,
        seq: null,
        deleted: false,
        updatedAt: now,
        updatedByDevice: (await read('deviceId')) ?? '',
        userId,
        kind,
        data,
      });
  await tx.table('trainings').bulkPut(rows);
  await tx.table('outbox').bulkAdd(
    rows.map(({ seq: _s, ...data }): Mutation => ({
      mid: uuidv7(),
      table: 'trainings',
      op: 'upsert',
      rowId: data.id,
      baseVersion: 0,
      data,
      createdAt: now,
      inFlight: false,
    })),
  );
}

export class CifraDB extends Dexie {
  songs!: EntityTable<LocalSong, 'id'>;
  setlists!: EntityTable<Setlist, 'id'>;
  setlistItems!: EntityTable<SetlistItem, 'id'>;
  groups!: EntityTable<Group, 'id'>;
  groupMembers!: EntityTable<GroupMember, 'id'>;
  groupSetlists!: EntityTable<GroupSetlist, 'id'>;
  userSettings!: EntityTable<UserSettings, 'id'>;
  songSyncs!: EntityTable<SongSync, 'id'>;
  songRhythms!: EntityTable<SongRhythm, 'id'>;
  rhythmMixes!: EntityTable<RhythmMix, 'id'>;
  styles!: EntityTable<StyleFile, 'id'>;
  profiles!: EntityTable<Profile, 'id'>;
  playbacks!: EntityTable<Playback, 'songId'>;
  soundfonts!: EntityTable<SoundFont, 'id'>;
  soundfontData!: EntityTable<SoundFontData, 'id'>;
  vocalTakes!: EntityTable<VocalTake, 'id'>;
  vocalAudio!: EntityTable<VocalAudio, 'id'>;
  trainings!: EntityTable<Training, 'id'>;
  outbox!: EntityTable<Mutation, 'localSeq'>;
  meta!: EntityTable<MetaEntry, 'key'>;

  constructor(name = 'cifrasync') {
    super(name);
    this.version(1).stores({
      songs: 'id, ownerId, title, artist, key, style, updatedAt, *_words',
      setlists: 'id, ownerId, name, eventDate, updatedAt',
      setlistItems: 'id, setlistId, [setlistId+position], songId',
      groups: 'id, ownerId',
      groupMembers: 'id, groupId, userId, [groupId+userId]',
      groupSetlists: 'id, groupId, setlistId',
      userSettings: 'id, userId, [userId+deviceId]',
      profiles: 'id, username',
      outbox: '++localSeq, mid, [table+rowId]',
      meta: 'key',
    });
    this.version(2).stores({ playbacks: 'songId' });
    this.version(3).stores({ soundfonts: 'id', soundfontData: 'id' });
    this.version(4).stores({ songSyncs: 'id' }).upgrade(pullAgain);
    this.version(5)
      .stores({ songRhythms: 'id, songId', rhythmMixes: 'id, groupId', styles: 'id' })
      .upgrade(pullAgain);
    this.version(6).stores({ vocalTakes: 'id, songId', vocalAudio: 'id' });
    this.version(7).stores({
      trainingProfile: 'id',
      trainingSessions: 'id, day',
      trainingRecords: 'id, kind',
    });
    this.version(8)
      .stores({
        trainings: 'id, kind, data.id',
        trainingProfile: null,
        trainingSessions: null,
        trainingRecords: null,
      })
      .upgrade(async (tx) => {
        await trainingToSync(tx);
        await pullAgain(tx);
      });
  }
}

/** Banco padrão do app. Testes criam instâncias próprias com nomes diferentes. */
let defaultDb: CifraDB | null = null;
export function getDb(): CifraDB {
  defaultDb ??= new CifraDB();
  return defaultDb;
}
