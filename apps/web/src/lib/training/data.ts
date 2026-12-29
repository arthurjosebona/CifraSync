/** Arquivo de dados do treino: cópia de segurança, troca de aparelho e "Já fiz o teste". */
import {
  uuidv7,
  type Day,
  type InitialTest,
  type ListeningDay,
  type ListeningEvent,
  type SectionScore,
  type TrainingProfile,
  type TrainingRecord,
  type TrainingSession,
  type VoiceMeasure,
} from '@cifrasync/sync';

import { CONTENT, PARAMS } from './content';
import { TONIC } from './tone';

const FORMAT = 'cifrasync-treino-dados';
const VERSION = 1;

export class TrainingFileError extends Error {}

export interface TrainingData {
  profile: Partial<TrainingProfile> | null;
  records: TrainingRecord[];
  sessions: TrainingSession[];
  listening: ListeningDay[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
const int = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
const isDay = (v: unknown): v is Day =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isText = (v: unknown): v is string => typeof v === 'string';
const drop = <T extends object>(o: T) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function exportTraining(
  profile: TrainingProfile | undefined,
  records: readonly TrainingRecord[],
  sessions: readonly TrainingSession[],
  listening: readonly ListeningDay[] = [],
): string {
  const section = (s: SectionScore) => ({ certas: s.right, de: s.of });
  return JSON.stringify(
    {
      formato: FORMAT,
      versao: VERSION,
      conteudo: CONTENT.versao,
      perfil: profile,
      medidas: records
        .filter((r): r is VoiceMeasure => r.kind === 'voz')
        .map((r) => ({
          id: r.id,
          data: r.day,
          criado: r.createdAt,
          origem: r.origin,
          transposicao: r.home,
          nota1Midi: r.home === undefined ? undefined : TONIC + r.home,
          graveClara: r.low,
          agudaPeito: r.chest,
          agudaCabeca: r.head,
          quebra: r.break,
        })),
      testesIniciais: records
        .filter((r): r is InitialTest => r.kind === 'inicial')
        .map((r) => ({
          id: r.id,
          data: r.day,
          criado: r.createdAt,
          origem: r.origin,
          transposicao: r.shift,
          total: r.total,
          certas: r.right,
          secoes: r.sections && {
            soltas: section(r.sections.soltas),
            duasNotas: section(r.sections.duasNotas),
            cincoNotas: section(r.sections.cincoNotas),
          },
          lados: r.sides && { acima: r.sides.above, abaixo: r.sides.below },
          notas: r.notes,
        })),
      outrosTestes: records.filter((r) => r.kind === 'etapa' || r.kind === 'condicoes'),
      sessoes: sessions,
      escuta: listening,
    },
    null,
    1,
  );
}

function readScore(v: unknown): SectionScore | undefined {
  if (!isObj(v)) return undefined;
  const of = int(v.de, 1, 100);
  const right = int(v.certas, 0, of ?? 0);
  return of === undefined || right === undefined ? undefined : { right, of };
}

function readSession(v: Obj): TrainingSession | null {
  const { id, day, startedAt } = v;
  if (!isText(id) || !id || !isDay(day) || !isDate(startedAt)) return null;
  const check = isObj(v.check)
    ? drop({
        effort: int(v.check.effort, 0, 10)!,
        discomfort: int(v.check.discomfort, 0, 10)!,
        high: int(v.check.high, 0, 10)!,
        condition: v.check.condition as NonNullable<TrainingSession['check']>['condition'],
      })
    : null;
  const conditions = ['normal', 'dor', 'rouquidao', 'resfriado-nariz', 'resfriado-garganta'];
  const validCheck =
    check && Object.keys(check).length === 4 && conditions.includes(check.condition);
  const strings = (x: unknown) => (Array.isArray(x) ? x.filter(isText) : []);
  const opt = (x: unknown) => (isText(x) ? x : null);
  return drop({
    id,
    day,
    startedAt,
    endedAt: isDate(v.endedAt) ? v.endedAt : undefined,
    content: opt(v.content) ?? '',
    kind: (['completa', 'curta', 'leve', 'nenhuma'] as const).find((k) => k === v.kind) ?? 'curta',
    trackId: opt(v.trackId),
    check: validCheck ? check : null,
    blocks: list(v.blocks).flatMap((b) => {
      const minutes = int(b.minutes, 0, 60);
      return isText(b.id) && minutes !== undefined
        ? [
            {
              id: b.id as TrainingSession['blocks'][number]['id'],
              minutes,
              items: strings(b.items),
            },
          ]
        : [];
    }),
    block: int(v.block, 0, 50) ?? 0,
    bump: int(v.bump, -12, 12) ?? 0,
    technique: opt(v.technique),
    techniqueFelt: (['sim', 'mais-ou-menos', 'nao'] as const).find((k) => k === v.techniqueFelt),
    extras: strings(v.extras),
    painAt: isDate(v.painAt) ? v.painAt : undefined,
    painUndoneAt: isDate(v.painUndoneAt) ? v.painUndoneAt : undefined,
    note: isText(v.note) ? v.note.slice(0, 500) : undefined,
    closingPhrase: isText(v.closingPhrase) ? v.closingPhrase.slice(0, 200) : undefined,
    attempts: list(v.attempts).flatMap((a) => {
      if (!isText(a.id) || !isText(a.itemId) || !isText(a.block)) return [];
      return [
        drop({
          id: a.id,
          at: isDate(a.at) ? a.at : startedAt,
          block: a.block as TrainingSession['attempts'][number]['block'],
          itemId: a.itemId,
          shift: int(a.shift, -48, 48) ?? 0,
          bpm: int(a.bpm, 20, 300) ?? 60,
          practice: a.practice === true || undefined,
          passed: a.passed === true,
          right: int(a.right, 0, 500) ?? 0,
          total: int(a.total, 0, 500) ?? 0,
          notes: list(a.notes).flatMap((n) => {
            const midi = int(n.midi, 0, 127);
            if (midi === undefined || !isText(n.verdict)) return [];
            return [
              drop({
                midi,
                verdict:
                  n.verdict as TrainingSession['attempts'][number]['notes'][number]['verdict'],
                cents: typeof n.cents === 'number' && Number.isFinite(n.cents) ? n.cents : null,
                onset: (['acima', 'abaixo'] as const).find((k) => k === n.onset),
                drift: (['subiu', 'caiu'] as const).find((k) => k === n.drift),
                spread: typeof n.spread === 'number' ? n.spread : undefined,
              }),
            ];
          }),
          firmBars: int(a.firmBars, 0, 200),
          cause: opt(a.cause),
          tip: opt(a.tip),
          judged: opt(a.judged),
          revealed: a.revealed === true,
          hint: int(a.hint, 0, 50),
          voiceSeconds:
            typeof a.voiceSeconds === 'number' && a.voiceSeconds >= 0 && a.voiceSeconds < 3600
              ? a.voiceSeconds
              : 0,
        }),
      ];
    }),
  });
}

function readEvent(v: Obj): ListeningEvent | null {
  if (!isDate(v.at)) return null;
  const { at } = v;
  switch (v.t) {
    case 'resposta':
      return isText(v.m) && isText(v.r) && v.r.length < 20
        ? { at, t: 'resposta', m: v.m, ok: v.ok === true, r: v.r }
        : null;
    case 'teste':
      return typeof v.cents === 'number' && v.cents > 0 && v.cents <= 1200
        ? { at, t: 'teste', cents: v.cents }
        : null;
    case 'progresso':
      // conferido por inteiro sempre que é usado
      return isObj(v.estado) ? { at, t: 'progresso', estado: v.estado } : null;
    case 'dispensou':
      return isText(v.o) ? { at, t: 'dispensou', o: v.o } : null;
    case 'sessao':
    case 'convite':
      return { at, t: v.t };
    default:
      return null;
  }
}

function readProfile(v: unknown): Partial<TrainingProfile> | null {
  if (!isObj(v)) return null;
  const days = Array.isArray(v.days)
    ? v.days.filter((d): d is number => int(d, 0, 6) !== undefined)
    : undefined;
  return drop({
    entry: (['zero', 'informado'] as const).find((e) => e === v.entry),
    home: int(v.home, -30, 24),
    homeSince: isDay(v.homeSince) ? v.homeSince : undefined,
    partnerHome: int(v.partnerHome, -30, 24),
    days,
    phrase: isText(v.phrase) ? v.phrase.slice(0, 200) : undefined,
    closingPhrase: isText(v.closingPhrase) ? v.closingPhrase.slice(0, 200) : undefined,
    warmup: CONTENT.aquecimentos.find((a) => a.id === v.warmup)?.id,
    instrument: (['acordeon', 'violao', 'outro'] as const).find((i) => i === v.instrument),
    troubles: Array.isArray(v.troubles)
      ? list(v.troubles).flatMap((t) =>
          isText(t.id) && isDay(t.day) ? [{ id: t.id, day: t.day }] : [],
        )
      : undefined,
    uselessTips: Array.isArray(v.uselessTips) ? v.uselessTips.filter(isText) : undefined,
    seenTips: Array.isArray(v.seenTips) ? v.seenTips.filter(isText) : undefined,
    screened: isObj(v.screened)
      ? { effort: v.screened.effort === true, hoarse: v.screened.hoarse === true }
      : undefined,
    soundChecked: v.soundChecked === true || undefined,
  });
}

/** Lê um arquivo de fora. O que não dá para entender é recusado, não adivinhado. */
export function readTraining(text: string): TrainingData {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TrainingFileError('Este arquivo não é um JSON válido.');
  }
  if (!isObj(raw) || raw.formato !== FORMAT)
    throw new TrainingFileError('Este arquivo não é de dados do treino do CifraSync.');
  if (raw.versao !== VERSION)
    throw new TrainingFileError('Arquivo de uma versão mais nova do app. Atualize o CifraSync.');
  const base = (r: Obj, kind: string) => {
    if (!isDay(r.data)) throw new TrainingFileError(`Há ${kind} sem data válida.`);
    return {
      // sem id, o mesmo conteúdo gera sempre o mesmo: importar duas vezes não duplica
      id: isText(r.id) && r.id ? r.id : '',
      day: r.data,
      createdAt: isDate(r.criado) ? r.criado : `${r.data}T12:00:00.000Z`,
      origin: r.origem === 'medido' ? ('medido' as const) : ('informado' as const),
    };
  };
  const records: TrainingRecord[] = [];
  for (const m of list(raw.medidas)) {
    const tonic = int(m.nota1Midi, 24, 84);
    const r: VoiceMeasure = drop({
      ...base(m, 'medida'),
      kind: 'voz',
      low: int(m.graveClara, 24, 96),
      chest: int(m.agudaPeito, 24, 96),
      head: int(m.agudaCabeca, 24, 108),
      break: int(m.quebra, 24, 108),
      home: int(m.transposicao, -30, 24) ?? (tonic === undefined ? undefined : tonic - TONIC),
    });
    if (r.low !== undefined && r.chest !== undefined && r.low >= r.chest)
      throw new TrainingFileError('Há medida com a nota grave acima da aguda.');
    records.push({ ...r, id: r.id || `medida-${r.day}-${r.low}-${r.chest}-${r.home}` });
  }
  for (const t of list(raw.testesIniciais)) {
    const total = int(t.total, 1, 200);
    const right = int(t.certas, 0, total ?? 0);
    if (total === undefined || right === undefined)
      throw new TrainingFileError('Há teste inicial sem o total de acertos.');
    const s = isObj(t.secoes) ? t.secoes : {};
    const [soltas, duasNotas, cincoNotas] = [s.soltas, s.duasNotas, s.cincoNotas].map(readScore);
    const sides = isObj(t.lados)
      ? { above: int(t.lados.acima, 0, 200) ?? 0, below: int(t.lados.abaixo, 0, 200) ?? 0 }
      : undefined;
    const r: InitialTest = drop({
      ...base(t, 'teste inicial'),
      kind: 'inicial',
      shift: int(t.transposicao, -30, 24) ?? 0,
      right,
      total,
      sections: soltas && duasNotas && cincoNotas ? { soltas, duasNotas, cincoNotas } : undefined,
      sides,
    });
    records.push({ ...r, id: r.id || `inicial-${r.day}-${right}-${total}-${r.shift}` });
  }
  const score = (v: unknown): SectionScore | null => {
    if (!isObj(v)) return null;
    const of = int(v.of, 0, 200);
    const right = int(v.right, 0, 200);
    return of === undefined || right === undefined ? null : { of, right };
  };
  for (const r of list(raw.outrosTestes)) {
    const keys =
      r.kind === 'etapa'
        ? r.stage === 2
          ? ['musica', 'canone']
          : ['melodia', 'mover', 'segurar']
        : r.kind === 'condicoes'
          ? ['conforto', 'acima', 'abaixo', 'letra', 'acordes']
          : null;
    const results = isObj(r.results) ? r.results : {};
    const read = keys?.map((k) => [k, score(results[k])] as const);
    if (!read || !isText(r.id) || !isDay(r.day) || !isDate(r.createdAt) || read.some(([, v]) => !v))
      continue;
    const common = { id: r.id, day: r.day, createdAt: r.createdAt, origin: 'medido' as const };
    const all = Object.fromEntries(read) as never;
    if (r.kind === 'condicoes') records.push({ ...common, kind: 'condicoes', results: all });
    else
      records.push({
        ...common,
        kind: 'etapa',
        stage: int(r.stage, 0, 5) ?? 1,
        part: int(r.part, 0, 1) ?? 0,
        retest: r.retest === true,
        shift: int(r.shift, -48, 48) ?? 0,
        results: all,
        failed: (['melodia', 'mover', 'segurar', 'musica', 'canone'] as const).filter(
          (k) => Array.isArray(r.failed) && r.failed.includes(k),
        ),
        strained: r.strained === true,
        passed: r.passed === true,
      });
  }
  const sessions = list(raw.sessoes).flatMap((s) => readSession(s) ?? []);
  const listening = list(raw.escuta).flatMap((d) => {
    const events = list(d.events).flatMap((e) => readEvent(e) ?? []);
    return isText(d.id) && d.id && isDay(d.day) && events.length
      ? [{ id: d.id, day: d.day, events }]
      : [];
  });
  if (!records.length && !sessions.length && !listening.length)
    throw new TrainingFileError('O arquivo não tem medidas, testes nem sessões.');
  return { profile: readProfile(raw.perfil), records, sessions, listening };
}

export const newRecord = (day: Day, origin: 'medido' | 'informado') => ({
  id: uuidv7(),
  day,
  createdAt: new Date().toISOString(),
  origin,
});

/** Resultado do teste inicial em 44, mesmo que o arquivo use outro total. */
export const outOf44 = (t: InitialTest) =>
  Math.round((t.right * PARAMS.totalTesteInicial) / t.total);
