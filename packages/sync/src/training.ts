/**
 * Treino de canto: o que fica guardado. Só neste aparelho por enquanto, em formato pronto para
 * sincronizar: ids UUID v7 e linhas que só crescem. O estado dos exercícios não é guardado: sai do
 * histórico.
 */
import type { CifraDB, VocalVerdict } from './db';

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
  /** Tônica combinada para os duetos, na mesma conta. */
  duo: number | null;
  /** Tônica de casa do parceiro, informada, para sugerir a da dupla. */
  partnerHome?: number | null;
  /** O que a dupla combinou treinar. */
  task?: { itemId: string; bpm: number; hold: 'eu' | 'parceiro' } | null;
  /** Dias de treino: 0 = domingo. */
  days: number[];
  /** Frase aguda curta da checagem, sempre a mesma. */
  phrase: string;
  warmup: string;
  /** Quando um profissional liberou o canto depois de rouquidão longa. */
  clearedOn?: Day;
  /** Triagem de saúde respondida. */
  screened?: { effort: boolean; hoarse: boolean };
  /** Som, microfone e fone conferidos. */
  soundChecked?: boolean;
  hiddenVideos: string[];
  links: { technique: string; url: string; title: string }[];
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
  note?: string;
  closingTakeId?: string;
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
export type StagePart = 'melodia' | 'mover' | 'segurar';
export interface StageTest extends RecordBase {
  kind: 'etapa';
  stage: number;
  /** Qual das duas partituras do teste. */
  part: number;
  /** A partitura já tinha sido usada: não é mais leitura de primeira. */
  retest: boolean;
  shift: number;
  results: Record<StagePart, SectionScore>;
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

export const getTrainingProfile = (db: CifraDB) => db.trainingProfile.get('eu');

export async function saveTrainingProfile(
  db: CifraDB,
  patch: Partial<Omit<TrainingProfile, 'id' | 'createdAt'>>,
): Promise<void> {
  await db.transaction('rw', db.trainingProfile, async () => {
    const old = await db.trainingProfile.get('eu');
    await db.trainingProfile.put({
      entry: 'zero',
      home: null,
      duo: null,
      days: [1, 2, 3, 4, 5],
      phrase: '',
      warmup: 'canudo',
      hiddenVideos: [],
      links: [],
      createdAt: new Date().toISOString(),
      ...old,
      ...patch,
      id: 'eu',
    });
  });
}

/** Da mais antiga para a mais nova. */
export const listTrainingSessions = (db: CifraDB) =>
  db.trainingSessions.toArray().then((all) => all.sort((a, b) => cmp(a.startedAt, b.startedAt)));

export const listTrainingRecords = (db: CifraDB) =>
  db.trainingRecords.toArray().then((all) => all.sort((a, b) => cmp(a.createdAt, b.createdAt)));

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const saveTrainingSession = (db: CifraDB, s: TrainingSession) => db.trainingSessions.put(s);

/** Altera a sessão a partir do que está guardado, sem perder tentativas salvas no meio. */
export const updateTrainingSession = (
  db: CifraDB,
  id: string,
  change: (s: TrainingSession) => void,
) => db.trainingSessions.where('id').equals(id).modify(change);

export const saveTrainingRecord = (db: CifraDB, r: TrainingRecord) => db.trainingRecords.put(r);

export async function clearTraining(db: CifraDB): Promise<void> {
  await db.transaction(
    'rw',
    [db.trainingProfile, db.trainingSessions, db.trainingRecords, db.vocalTakes, db.vocalAudio],
    async () => {
      const sessions = await db.trainingSessions.toArray();
      const tests = await db.trainingRecords.toArray();
      const takes = [
        ...sessions.flatMap((s) => [
          ...s.attempts.flatMap((a) => (a.takeId ? [a.takeId] : [])),
          ...(s.closingTakeId ? [s.closingTakeId] : []),
        ]),
        ...tests.flatMap((t) => (t.kind === 'inicial' && t.takeId ? [t.takeId] : [])),
      ];
      // as das partituras do treino, inclusive as recebidas do parceiro
      const embedded = await db.vocalTakes.where('songId').startsWith('treino:').primaryKeys();
      takes.push(...embedded);
      await db.vocalTakes.bulkDelete(takes);
      await db.vocalAudio.bulkDelete(takes);
      await db.trainingProfile.clear();
      await db.trainingSessions.clear();
      await db.trainingRecords.clear();
    },
  );
}
