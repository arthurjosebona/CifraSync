/**
 * Entidades sincronizadas — o mesmo contrato no cliente (IndexedDB) e no servidor (Postgres).
 * Ver docs/contexto/sincronizacao-offline.md §2.
 */
import { z } from 'zod';

import { LIMITS } from './limits';

export const Id = z.string().uuid();
export type Id = z.infer<typeof Id>;

/** Colunas presentes em toda tabela sincronizada. */
export const SyncColumns = z.object({
  id: Id,
  /** Incrementa a cada escrita aceita pelo servidor; 0 = ainda não enviada. */
  version: z.number().int().nonnegative(),
  /** Cursor global atribuído pelo servidor; null enquanto só existe localmente. */
  seq: z.number().int().nonnegative().nullable(),
  /** Exclusão lógica (tombstone), para propagar a outros dispositivos. */
  deleted: z.boolean(),
  /** ISO 8601. */
  updatedAt: z.string(),
  updatedByDevice: z.string(),
});
export type SyncColumns = z.infer<typeof SyncColumns>;

export const INSTRUMENT_IDS = ['violao', 'cavaco', 'ukulele'] as const;
export const InstrumentId = z.enum(INSTRUMENT_IDS);

/** Posição preferida por acorde e instrumento: { violao: { F: 1 } }. */
export const ChordPrefs = z.partialRecord(
  InstrumentId,
  z.record(z.string(), z.number().int().min(0)),
);
export type ChordPrefs = z.infer<typeof ChordPrefs>;

export const Song = SyncColumns.extend({
  ownerId: Id,
  title: z.string().trim().min(1).max(200),
  artist: z.string().trim().max(200),
  /** Tom em que a cifra foi escrita, ex.: "G", "F#m". */
  key: z.string().max(4).nullable(),
  capo: z.number().int().min(0).max(11),
  /** Deslocamento preferido do usuário em semitons. */
  transpose: z.number().int().min(-11).max(11),
  style: z.string().max(60),
  bpm: z.number().int().min(20).max(400).nullable(),
  durationSec: z.number().int().min(1).max(3600).nullable(),
  /** Velocidade de rolagem salva (px/s), se definida. */
  scrollSpeed: z.number().positive().max(500).nullable(),
  /** Texto da cifra com marcações (ver docs/contexto/dominio-musical.md). */
  content: z.string().max(100_000),
  chordPrefs: ChordPrefs,
  /**
   * Partitura tocável em JSON (ver docs/specs/03-partituras/SPEC.md); null = sem partitura.
   * O padrão cobre envios de apps anteriores a este campo.
   */
  score: z.string().max(LIMITS.scoreMaxChars).nullable().default(null),
  notes: z.string().max(5_000),
});
export type Song = z.infer<typeof Song>;

export const Setlist = SyncColumns.extend({
  ownerId: Id,
  name: z.string().trim().min(1).max(200),
  /** AAAA-MM-DD. */
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  notes: z.string().max(5_000),
});
export type Setlist = z.infer<typeof Setlist>;

export const SetlistItem = SyncColumns.extend({
  setlistId: Id,
  kind: z.enum(['song', 'moment']),
  /** Preenchido quando kind = song. */
  songId: Id.nullable(),
  /** Texto do momento ("Intervalo") quando kind = moment. */
  label: z.string().max(100).nullable(),
  /** Índice fracionário para ordenar sem reescrever os vizinhos. */
  position: z.string().min(1).max(64),
  /** Tom próprio neste repertório (semitons sobre o tom escrito); null = usa o da música. */
  transpose: z.number().int().min(-11).max(11).nullable(),
  note: z.string().max(500),
  /**
   * Quem pôs a música aqui, carimbado pelo servidor: num repertório aberto, só quem é dono da
   * música a abre para o grupo editar. null = item anterior a este campo.
   */
  addedBy: Id.nullable().default(null),
});
export type SetlistItem = z.infer<typeof SetlistItem>;

export const GroupRole = z.enum(['owner', 'editor', 'member']);
export type GroupRole = z.infer<typeof GroupRole>;

export const Group = SyncColumns.extend({
  ownerId: Id,
  name: z.string().trim().min(1).max(100),
});
export type Group = z.infer<typeof Group>;

export const GroupMember = SyncColumns.extend({
  groupId: Id,
  userId: Id,
  role: GroupRole,
  status: z.enum(['pending', 'active']),
  /** Tom de casa no canto (semitons sobre G3), só de quem escolheu mostrar a este grupo. */
  homeTone: z.number().int().min(-30).max(24).nullable().default(null),
});
export type GroupMember = z.infer<typeof GroupMember>;

export const GroupSetlist = SyncColumns.extend({
  groupId: Id,
  setlistId: Id,
  addedBy: Id,
  /** Aberto: todos os membros do grupo editam o repertório e as músicas dele (ADR 0014). */
  openEdit: z.boolean().default(false),
});
export type GroupSetlist = z.infer<typeof GroupSetlist>;

/**
 * Sincronia do playback de uma música: uma por música, com o mesmo id dela. Fica fora da música
 * porque qualquer membro do grupo pode fazê-la, e a música só o dono edita (ADR 0012).
 */
export const SongSync = SyncColumns.extend({
  songId: Id,
  /** Quem sincronizou por último. */
  userId: Id,
  fileName: z.string().max(255),
  /** Impressão digital do áudio usado, para avisar quem tem outro arquivo. */
  fileHash: z.string().max(64),
  points: z
    .array(
      z.object({
        bar: z.number().int().min(1).max(100_000),
        /** Pode ser negativo: a gravação já começa depois do compasso 1. */
        time: z.number().min(-3_600).max(36_000),
      }),
    )
    .min(1)
    .max(5_000),
  /** Andamento constante da gravação; null = segue cada ponto. */
  bpm: z.number().min(20).max(400).nullable(),
});
export type SongSync = z.infer<typeof SongSync>;

/** Ajuste de um canal do acompanhamento: ligado, volume e, se trocado, o instrumento. */
export const MixChannel = z.object({
  on: z.boolean(),
  volume: z.number().min(0).max(2),
  /** Programa General MIDI (ou kit, na bateria); ausente = o som do próprio ritmo. */
  program: z.number().int().min(0).max(127).optional(),
});
export type MixChannel = z.infer<typeof MixChannel>;

/** Canal do ritmo (8 a 15) → ajuste. Canal que não aparece toca como o ritmo manda. */
export const MixChannels = z.record(z.string().regex(/^(8|9|1[0-5])$/), MixChannel);
export type MixChannels = z.infer<typeof MixChannels>;

const RhythmFile = {
  /** Impressão digital do arquivo de ritmo; o arquivo em si fica em cada aparelho. */
  styleId: z.string().min(1).max(64),
  styleName: z.string().min(1).max(200),
};

/** Ritmo que entra no meio da música, onde a partitura marca a troca. */
export const ExtraRhythm = z.object({
  ...RhythmFile,
  mixId: Id.nullable(),
  mix: MixChannels,
  part: z.enum(['A', 'B', 'C', 'D']),
});
export type ExtraRhythm = z.infer<typeof ExtraRhythm>;

/**
 * Acompanhamento de uma música (ADR 0013). O do grupo é um por música, com o mesmo id dela, e
 * qualquer membro troca; o individual é de uma pessoa só e pode conviver com o do grupo.
 */
export const SongRhythm = SyncColumns.extend({
  songId: Id,
  userId: Id,
  scope: z.enum(['group', 'user']),
  /** Só no individual: false = guardado, mas usando o do grupo. */
  active: z.boolean(),
  ...RhythmFile,
  /** Mix pronto em uso; null = ajuste próprio desta música. */
  mixId: Id.nullable(),
  /** Cópia do mix, para tocar igual mesmo sem o mix pronto (apagado ou ainda não recebido). */
  mix: MixChannels,
  part: z.enum(['A', 'B', 'C', 'D']),
  autoFill: z.boolean(),
  /** Outros ritmos da música, pelo número marcado na partitura. Apps antigos não enviam. */
  extras: z.record(z.string().regex(/^[2-9]$/), ExtraRhythm).optional(),
});
export type SongRhythm = z.infer<typeof SongRhythm>;

/** Mix pronto de um ritmo ("Só bateria"): pessoal, ou de um grupo e editável por todos dele. */
export const RhythmMix = SyncColumns.extend({
  /** Quem criou. */
  userId: Id,
  groupId: Id.nullable(),
  ...RhythmFile,
  name: z.string().trim().min(1).max(60),
  channels: MixChannels,
});
export type RhythmMix = z.infer<typeof RhythmMix>;

export const TRAINING_KINDS = ['perfil', 'sessao', 'registro', 'escuta'] as const;
/**
 * Treino de canto: perfil (um por conta, com o id dela), sessões, medidas, testes e os dias do
 * treino de escuta. Tem dados de saúde: só a própria pessoa recebe, nunca um grupo.
 */
export const Training = SyncColumns.extend({
  userId: Id,
  kind: z.enum(TRAINING_KINDS),
  data: z
    .record(z.string(), z.unknown())
    .refine((d) => JSON.stringify(d).length <= LIMITS.trainingMaxChars, 'Treino grande demais'),
});
export type Training = z.infer<typeof Training>;

/** Perfil público mínimo de um usuário (membros de grupo, busca por nome de usuário). */
export const Profile = z.object({
  id: Id,
  username: z.string(),
  name: z.string(),
});
export type Profile = z.infer<typeof Profile>;

export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/;
export const Username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(USERNAME_RE, 'Use 3 a 30 caracteres: letras minúsculas, números, ponto, hífen ou _');
