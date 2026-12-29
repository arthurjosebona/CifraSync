/**
 * Treino de canto: o que fica guardado. Vai para a conta da pessoa e só dela; as gravações ficam no
 * aparelho. O estado dos exercícios não é guardado: sai do histórico.
 */
import type { Training } from '@cifrasync/shared';

import type { CifraDB, VocalVerdict } from './db';
import { uuidv7 } from './ids';
import { mergeEvents } from './training-merge';
import { enqueue, getCurrentUserId, newSyncColumns, stamp, type SyncRow } from './repo';

/** Dia local da pessoa: "2026-01-31". */
export type Day = string;

export interface TrainingProfile {
  id: 'eu';
  /** Como entrou: medindo tudo aqui ou informando o que já tinha. */
  entry: 'zero' | 'informado';
  /** Semitons entre a tônica das partituras (G3) e a tônica de casa. */
  home: number | null;
  /** Dia em que o tom de casa mudou: o que é mais antigo volta a ser conferido a frio. */
  homeSince?: Day;
  /** Tônica de casa do parceiro, informada, para sugerir a da dupla. */
  partnerHome?: number | null;
  /** Grupo de onde vem o tom do parceiro, e qual dos membros é ele. */
  duoGroup?: string | null;
  duoPartner?: string | null;
  /** O que a dupla combinou treinar. */
  task?: { itemId: string; bpm: number; hold: 'eu' | 'parceiro' } | null;
  /** Dias de treino: 0 = domingo. */
  days: number[];
  /** Frase aguda curta da checagem, sempre a mesma. */
  phrase: string;
  /** Frase gravada no fim de todo treino, para comparar os dias. */
  closingPhrase?: string;
  warmup: string;
  /** Quando um profissional liberou o canto depois de rouquidão longa. */
  clearedOn?: Day;
  /** Triagem de saúde respondida. */
  screened?: { effort: boolean; hoarse: boolean };
  /** Som, microfone e fone conferidos. */
  soundChecked?: boolean;
  hiddenVideos: string[];
  links: { technique: string; url: string; title: string }[];
  instrument?: 'acordeon' | 'violao' | 'outro';
  /** O que a pessoa marcou em "Está difícil?": só o problema e o dia. */
  troubles?: { id: string; day: Day }[];
  /** Frases de correção que não ajudaram: vão para o fim da fila. */
  uselessTips?: string[];
  /** Dicas gerais que já apareceram. */
  seenTips?: string[];
  createdAt: string;
}

export type VoiceCondition =
  'normal' | 'dor' | 'rouquidao' | 'resfriado-nariz' | 'resfriado-garganta';

export interface TrainingCheck {
  /** De 0 a 10. */
  effort: number;
  discomfort: number;
  high: number;
  condition: VoiceCondition;
}

export interface TrainingNote {
  midi: number;
  verdict: VocalVerdict;
  cents: number | null;
  /** Começou em outra altura e escorregou até a nota. */
  onset?: 'acima' | 'abaixo';
  drift?: 'subiu' | 'caiu';
  /** Oscilação em cents, sem a deriva. */
  spread?: number;
}

export type TrainingBlockId =
  | 'aquecimento'
  | 'tecnica'
  | 'frio'
  | 'novo'
  | 'pausa'
  | 'misturar'
  | 'contra'
  | 'fechar'
  | 'medida'
  | 'teste'
  | 'extra';

export interface TrainingBlock {
  id: TrainingBlockId;
  minutes: number;
  items: string[];
}

export interface TrainingAttempt {
  id: string;
  at: string;
  block: TrainingBlockId;
  itemId: string;
  shift: number;
  bpm: number;
  /** Versão facilitada, outro tom de extra ou só ouvindo: pratica, mas não vale domínio. */
  practice?: boolean;
  passed: boolean;
  right: number;
  total: number;
  notes: TrainingNote[];
  /** Quem segura: maior sequência de compassos firmes. */
  firmBars?: number;
  /** Causa principal ou dica desta tentativa. */
  cause: string | null;
  tip: string | null;
  /** O que a pessoa respondeu antes de ver. */
  judged: string | null;
  revealed: boolean;
  /** Frase mostrada, no banco de dicas da causa. */
  hint?: number;
  takeId?: string;
  voiceSeconds: number;
}

export interface TrainingSession {
  id: string;
  /** Dia em que começou, mesmo que passe da meia-noite. */
  day: Day;
  startedAt: string;
  endedAt?: string;
  content: string;
  kind: 'completa' | 'curta' | 'leve' | 'nenhuma';
  /** Sessão da trilha que este treino faz. */
  trackId: string | null;
  check: TrainingCheck | null;
  blocks: TrainingBlock[];
  block: number;
  /** Semitons somados ao tom, quando a trilha pede para variar. */
  bump: number;
  technique: string | null;
  techniqueFelt?: 'sim' | 'mais-ou-menos' | 'nao';
  attempts: TrainingAttempt[];
  /** Extras feitos no dia. */
  extras: string[];
  painAt?: string;
  /** "Senti dor" tocado sem querer: dor e fim marcados até aqui não valem. */
  painUndoneAt?: string;
  note?: string;
  closingTakeId?: string;
  /** Frase cantada na gravação do fim. */
  closingPhrase?: string;
}

interface RecordBase {
  id: string;
  day: Day;
  createdAt: string;
  origin: 'medido' | 'informado';
}
export interface VoiceMeasure extends RecordBase {
  kind: 'voz';
  /** MIDI. */
  low?: number;
  chest?: number;
  head?: number;
  break?: number;
  home?: number;
}
export interface SectionScore {
  right: number;
  of: number;
}
export interface InitialTest extends RecordBase {
  kind: 'inicial';
  shift: number;
  right: number;
  total: number;
  sections?: { soltas: SectionScore; duasNotas: SectionScore; cincoNotas: SectionScore };
  sides?: { above: number; below: number };
  notes?: TrainingNote[];
  takeId?: string;
}
export type StagePart = 'melodia' | 'mover' | 'segurar' | 'musica' | 'canone';
export interface StageTest extends RecordBase {
  kind: 'etapa';
  stage: number;
  /** Qual dos dois dias do teste. */
  part: number;
  /** A partitura já tinha sido usada: não é mais leitura de primeira. */
  retest: boolean;
  shift: number;
  /** Só as partes da etapa. */
  results: Partial<Record<StagePart, SectionScore>>;
  failed: StagePart[];
  strained: boolean;
  passed: boolean;
}
/** A mesma frase em cinco condições: mostra quando o erro aparece. */
export interface ConditionsTest extends RecordBase {
  kind: 'condicoes';
  results: Record<'conforto' | 'acima' | 'abaixo' | 'letra' | 'acordes', SectionScore>;
}
export type TrainingRecord = VoiceMeasure | InitialTest | StageTest | ConditionsTest;

/** Um acontecimento do treino de escuta. O nível de cada módulo sai da sequência deles. */
export type ListeningEvent = { at: string } & (
  | { t: 'resposta'; m: string; ok: boolean; r: string }
  | { t: 'teste'; cents: number }
  | { t: 'sessao' }
  /** Progresso colado da página de referência ou de outro aparelho. */
  | { t: 'progresso'; estado: object }
  /** O app convidou a medir o ouvido: não insiste. */
  | { t: 'convite' }
  | { t: 'dispensou'; o: string }
);
type WithoutTime<T> = T extends unknown ? Omit<T, 'at'> : never;
export type NewListeningEvent = WithoutTime<ListeningEvent>;

/** Um dia de escuta num aparelho. Dois aparelhos no mesmo dia podem criar dois: eles se somam. */
export interface ListeningDay {
  id: string;
  day: Day;
  events: ListeningEvent[];
}

const rowsOf = async (db: CifraDB, kind: Training['kind']) =>
  (await db.trainings.where('kind').equals(kind).toArray()).filter((r) => !r.deleted);

const tables = (db: CifraDB) => [db.trainings, db.outbox, db.meta];

/** Grava o registro e o põe na fila de envio, na mesma transação. */
async function put(db: CifraDB, kind: Training['kind'], old: Training | undefined, data: object) {
  const userId = await getCurrentUserId(db);
  const row = await stamp(db, {
    ...(old ?? { ...newSyncColumns(kind === 'perfil' ? userId : uuidv7()), updatedByDevice: '' }),
    userId,
    kind,
    deleted: false,
    data: { ...data },
  });
  await db.trainings.put(row);
  await enqueue(
    db,
    'trainings',
    'upsert',
    row as unknown as SyncRow,
    old && !old.deleted ? (old as unknown as SyncRow) : undefined,
  );
}

const findById = (db: CifraDB, kind: Training['kind'], id: string) =>
  db.trainings
    .where('data.id')
    .equals(id)
    .filter((r) => r.kind === kind && !r.deleted)
    .first();

export const getTrainingProfile = async (db: CifraDB): Promise<TrainingProfile | undefined> =>
  (await rowsOf(db, 'perfil'))[0]?.data as TrainingProfile | undefined;

export async function saveTrainingProfile(
  db: CifraDB,
  patch: Partial<Omit<TrainingProfile, 'id' | 'createdAt'>>,
): Promise<void> {
  await db.transaction('rw', tables(db), async () => {
    const old = await db.trainings.get(await getCurrentUserId(db));
    await put(db, 'perfil', old, {
      entry: 'zero',
      home: null,
      days: [1, 2, 3, 4, 5],
      phrase: '',
      warmup: 'canudo',
      hiddenVideos: [],
      links: [],
      createdAt: new Date().toISOString(),
      ...(old && !old.deleted ? old.data : {}),
      ...patch,
      id: 'eu',
    });
  });
}

/** O mesmo arquivo importado em dois aparelhos vira duas linhas: vale uma. */
const unique = <T extends { id: string }>(rows: Training[]) => [
  ...new Map(rows.map((r) => [r.data.id, r.data as unknown as T])).values(),
];

/** Da mais antiga para a mais nova. */
export const listTrainingSessions = async (db: CifraDB) =>
  unique<TrainingSession>(await rowsOf(db, 'sessao')).sort((a, b) => cmp(a.startedAt, b.startedAt));

export const listTrainingRecords = async (db: CifraDB) =>
  unique<TrainingRecord>(await rowsOf(db, 'registro')).sort((a, b) =>
    cmp(a.createdAt, b.createdAt),
  );

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const saveTrainingSession = (db: CifraDB, s: TrainingSession) =>
  db.transaction('rw', tables(db), async () =>
    put(db, 'sessao', await findById(db, 'sessao', s.id), s),
  );

/** Altera a sessão a partir do que está guardado, sem perder tentativas salvas no meio. */
export const updateTrainingSession = (
  db: CifraDB,
  id: string,
  change: (s: TrainingSession) => void,
) =>
  db.transaction('rw', tables(db), async () => {
    const old = await findById(db, 'sessao', id);
    if (!old) return;
    const data = structuredClone(old.data) as unknown as TrainingSession;
    change(data);
    await put(db, 'sessao', old, data);
  });

/** Parou por dor: encerra a sessão. */
export const markPain = (db: CifraDB, id: string) =>
  updateTrainingSession(db, id, (s) => {
    s.painAt = new Date().toISOString();
    s.endedAt = s.painAt;
  });

/** O toque foi sem querer: a sessão reabre no mesmo bloco, com as tentativas. */
export const undoPain = (db: CifraDB, id: string) =>
  updateTrainingSession(db, id, (s) => {
    if (!s.painAt) return;
    const now = new Date().toISOString();
    // relógios de aparelhos diferentes: o desfazer nunca fica antes da dor que ele desfaz
    s.painUndoneAt = now > s.painAt ? now : s.painAt;
    delete s.painAt;
    delete s.endedAt;
  });

export const saveTrainingRecord = (db: CifraDB, r: TrainingRecord) =>
  db.transaction('rw', tables(db), async () =>
    put(db, 'registro', await findById(db, 'registro', r.id), r),
  );

export const listListeningDays = async (db: CifraDB) =>
  unique<ListeningDay>(await rowsOf(db, 'escuta')).sort((a, b) => cmp(a.day, b.day));

/** Acrescenta um acontecimento ao dia. Cada resposta é guardada na hora. */
export const addListeningEvent = (db: CifraDB, day: Day, event: NewListeningEvent) =>
  db.transaction('rw', tables(db), async () => {
    const old = (await rowsOf(db, 'escuta')).find((r) => r.data.day === day);
    const data = (old?.data ?? { id: uuidv7(), day, events: [] }) as unknown as ListeningDay;
    // a hora identifica o acontecimento: nunca se repete nem volta, mesmo que o relógio volte
    const last = Date.parse(data.events.at(-1)?.at ?? '') || 0;
    const at = new Date(Math.max(Date.now(), last + 1)).toISOString();
    await put(db, 'escuta', old, { ...data, events: [...data.events, { ...event, at }] });
  });

/** Um dia vindo de arquivo: soma ao que já existe. Devolve se trouxe algo novo. */
export const mergeListeningDay = (db: CifraDB, day: ListeningDay) =>
  db.transaction('rw', tables(db), async () => {
    const old = await findById(db, 'escuta', day.id);
    const before = (old?.data as unknown as ListeningDay | undefined)?.events ?? [];
    const events = mergeEvents(before, day.events);
    if (events.length === before.length) return false;
    await put(db, 'escuta', old, { ...day, events });
    return true;
  });

/** Apaga o treino aqui e na conta; o conteúdo sai também do servidor. */
export async function clearTraining(db: CifraDB): Promise<void> {
  await db.transaction('rw', [...tables(db), db.vocalTakes, db.vocalAudio], async () => {
    const sessions = await listTrainingSessions(db);
    const tests = await listTrainingRecords(db);
    const takes = [
      ...sessions.flatMap((s) => [
        ...s.attempts.flatMap((a) => (a.takeId ? [a.takeId] : [])),
        ...(s.closingTakeId ? [s.closingTakeId] : []),
      ]),
      ...tests.flatMap((t) => (t.kind === 'inicial' && t.takeId ? [t.takeId] : [])),
      // as das partituras do treino, inclusive as recebidas do parceiro
      ...(await db.vocalTakes.where('songId').startsWith('treino:').primaryKeys()),
    ];
    await db.vocalTakes.bulkDelete(takes);
    await db.vocalAudio.bulkDelete(takes);
    for (const old of await db.trainings.toArray()) {
      if (old.deleted) continue;
      const row = await stamp(db, { ...old, deleted: true, data: {} });
      await db.trainings.put(row);
      await enqueue(db, 'trainings', 'delete', row as unknown as SyncRow);
    }
  });
}
