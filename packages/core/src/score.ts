/**
 * Partitura tocável: formato JSON, leitura, validação e escrita.
 * Especificação para humanos e para IA: docs/specs/03-partituras/SPEC.md.
 *
 * As notas ficam em texto compacto por compasso ("G4/4 A4/8 B4/8 R/2"), porque é fácil de
 * escrever à mão, de gerar com IA e ocupa pouco espaço no banco.
 */
import { parseKey } from './notes';
import { parseRhythmMarks } from './rhythm-marks';

/** Divisões por semínima: divisível por 2, 3, 5 e 7, para quiálteras e pontos exatos. */
export const PPQ = 5040;

export const SCORE_FORMAT = 'cifrasync-score';
export const SCORE_VERSION = 1;

export const SCORE_CLEFS = ['treble', 'treble8', 'bass', 'alto', 'tenor'] as const;
export type ScoreClef = (typeof SCORE_CLEFS)[number];

export const SCORE_INSTRUMENTS = ['piano', 'organ', 'strings', 'flute', 'guitar', 'bass'] as const;
export type ScoreInstrument = (typeof SCORE_INSTRUMENTS)[number];

export const SCORE_JUMPS = [
  'DC',
  'DS',
  'DC al Fine',
  'DS al Fine',
  'DC al Coda',
  'DS al Coda',
] as const;
export type ScoreJump = (typeof SCORE_JUMPS)[number];

export const BEAT_UNITS = ['2', '2.', '4', '4.', '8'] as const;
export type BeatUnit = (typeof BEAT_UNITS)[number];

/**
 * Som de um arquivo SoundFont. O arquivo fica só no aparelho; aqui vai o suficiente para achá-lo
 * de novo (ou pedir por ele) em outro aparelho.
 */
export interface ScoreSound {
  /** Impressão digital do arquivo. */
  file: string;
  fileName: string;
  /** "banco:sub-banco:programa" dentro do arquivo. */
  preset: string;
  name: string;
}

export interface ScorePart {
  id: string;
  name: string;
  clef: ScoreClef;
  /** Som do próprio app; também é a reserva quando o arquivo de `sound` não está no aparelho. */
  instrument: ScoreInstrument;
  sound?: ScoreSound;
}

export interface ScoreMeasure {
  /** Notas por parte (id → texto). Segunda voz da mesma pauta depois de ";". */
  notes: Record<string, string>;
  /** Cifras com o tempo em que entram: "G@1 D/F#@3". */
  chords?: string;
  /** Acompanhamento deste compasso: "B fill", "hit+@1" (ver rhythm-marks.ts). */
  rhythm?: string;
  /** Letra por parte; uma lista quando há mais de uma estrofe. */
  lyrics?: Record<string, string | string[]>;
  /** Mudanças que valem deste compasso em diante. */
  time?: string;
  key?: string;
  bpm?: number;
  /** Nome da seção ("Refrão"). */
  section?: string;
  /** Compasso incompleto (anacruse): dura só o que está escrito. */
  partial?: boolean;
  repeatStart?: boolean;
  /** true = toca 2 vezes; número = total de vezes. */
  repeatEnd?: boolean | number;
  /** Casa de repetição: "1", "2" ou "1,2". */
  ending?: string;
  segno?: boolean;
  coda?: boolean;
  fine?: boolean;
  toCoda?: boolean;
  jump?: ScoreJump;
}

export interface SyncPoint {
  /** Compasso na ordem em que é tocado (com repetições), a partir de 1. */
  bar: number;
  /** Segundo do áudio em que esse compasso começa. */
  time: number;
}

export interface ScoreSync {
  points: SyncPoint[];
  /** Andamento constante da gravação. Com ele, só o primeiro ponto vale: é onde a música começa. */
  bpm?: number;
  /** Nome do arquivo de áudio usado, para reconhecer em outro aparelho. */
  file?: string;
}

export interface Score {
  format: typeof SCORE_FORMAT;
  version: typeof SCORE_VERSION;
  title: string;
  artist: string;
  key: string;
  time: string;
  bpm: number;
  /** Figura que vale um tempo do BPM. Ausente = pela fórmula de compasso. */
  beatUnit?: BeatUnit;
  parts: ScorePart[];
  measures: ScoreMeasure[];
  playback?: ScoreSync;
}

export interface ScoreIssue {
  level: 'error' | 'warning';
  message: string;
  /** Índice do compasso (a partir de 0). */
  measure?: number;
  part?: string;
}

// ---------------------------------------------------------------------------
// Notas
// ---------------------------------------------------------------------------

export type PitchLetter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export const PITCH_LETTERS: readonly PitchLetter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export interface Pitch {
  letter: PitchLetter;
  /** −2 (dobrado bemol) a 2 (dobrado sustenido). */
  acc: number;
  octave: number;
}

export type NoteBase = 1 | 2 | 4 | 8 | 16 | 32;
export const NOTE_BASES: readonly NoteBase[] = [1, 2, 4, 8, 16, 32];

export interface TupletRef {
  /** Identifica o grupo dentro da voz. */
  id: number;
  num: number;
  den: number;
}

export interface ScoreElement {
  /** Vazio = pausa; mais de uma = acorde. */
  pitches: Pitch[];
  base: NoteBase;
  dots: number;
  tie: boolean;
  tuplet?: TupletRef;
}

/** Quiálteras: quantas notas ocupam o tempo de quantas. */
const TUPLET_DEN: Record<number, number> = { 2: 3, 3: 2, 4: 3, 5: 4, 6: 4, 7: 4 };

const ACC_TEXT: Record<number, string> = { [-2]: 'bb', [-1]: 'b', 0: '', 1: '#', 2: '##' };

export function pitchToMidi(p: Pitch): number {
  return (p.octave + 1) * 12 + LETTER_SEMITONES[PITCH_LETTERS.indexOf(p.letter)]! + p.acc;
}

/** Posição diatônica (dó0 = 0, ré0 = 1…): a altura no papel, sem acidentes. */
export function pitchToStep(p: Pitch): number {
  return p.octave * 7 + PITCH_LETTERS.indexOf(p.letter);
}

export function stepToPitch(step: number, acc = 0): Pitch {
  return { letter: PITCH_LETTERS[((step % 7) + 7) % 7]!, acc, octave: Math.floor(step / 7) };
}

export function formatPitch(p: Pitch): string {
  return `${p.letter}${ACC_TEXT[p.acc] ?? ''}${p.octave}`;
}

export function parsePitch(s: string): Pitch | null {
  const m = /^([A-Ga-g])(##|bb|#|b|n)?(\d)$/.exec(s.replace(/♯/g, '#').replace(/♭/g, 'b'));
  if (!m) return null;
  const acc = { '##': 2, '#': 1, bb: -2, b: -1, n: 0 }[m[2] ?? 'n'] ?? 0;
  return { letter: m[1]!.toUpperCase() as PitchLetter, acc, octave: Number(m[3]) };
}

export function elementTicks(e: Pick<ScoreElement, 'base' | 'dots' | 'tuplet'>): number {
  const plain = (PPQ * 4) / e.base;
  const dotted = plain * (2 - 1 / 2 ** e.dots);
  return Math.round(e.tuplet ? (dotted * e.tuplet.den) / e.tuplet.num : dotted);
}

export function elementsTicks(els: readonly ScoreElement[]): number {
  return els.reduce((sum, e) => sum + elementTicks(e), 0);
}

/** Lê uma voz ("G4/4. A4/8 3{B4/8 C5/8 D5/8} R/4"). O que não entende vai para `errors`. */
export function parseVoice(text: string): { elements: ScoreElement[]; errors: string[] } {
  const elements: ScoreElement[] = [];
  const errors: string[] = [];
  let tuplet: TupletRef | undefined;
  let nextId = 1;
  for (const token of text.match(/\d+\{|\}|[^\s{}]+/g) ?? []) {
    if (token.endsWith('{')) {
      const num = Number(token.slice(0, -1));
      const den = TUPLET_DEN[num];
      if (tuplet) errors.push('quiáltera dentro de quiáltera não é aceita');
      if (!den) errors.push(`quiáltera "${num}{" não é aceita (use de 2 a 7)`);
      else tuplet = { id: nextId++, num, den };
      continue;
    }
    if (token === '}') {
      if (!tuplet) errors.push('"}" sem abrir a quiáltera');
      tuplet = undefined;
      continue;
    }
    const m = /^(.+)\/(1|2|4|8|16|32)(\.{0,2})(~?)$/.exec(token);
    if (!m) {
      errors.push(`"${token}" não foi reconhecido (exemplo: G4/4)`);
      continue;
    }
    let pitches: Pitch[] = [];
    if (!/^r$/i.test(m[1]!)) {
      const parsed = m[1]!.split('+').map(parsePitch);
      if (parsed.some((p) => !p)) {
        errors.push(`nota "${m[1]}" não foi reconhecida (exemplo: F#4)`);
        continue;
      }
      pitches = (parsed as Pitch[]).sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
    }
    elements.push({
      pitches,
      base: Number(m[2]) as NoteBase,
      dots: m[3]!.length,
      tie: m[4] === '~' && pitches.length > 0,
      ...(tuplet ? { tuplet } : {}),
    });
  }
  if (tuplet) errors.push('faltou fechar a quiáltera com "}"');
  return { elements, errors };
}

/** Lê todas as vozes de uma pauta (separadas por ";"). Sempre devolve ao menos uma. */
export function parseVoices(text: string | undefined): {
  voices: ScoreElement[][];
  errors: string[];
} {
  const parsed = (text ?? '').split(';').map(parseVoice);
  return { voices: parsed.map((p) => p.elements), errors: parsed.flatMap((p) => p.errors) };
}

export function formatElement(e: ScoreElement): string {
  const pitch = e.pitches.length ? e.pitches.map(formatPitch).join('+') : 'R';
  return `${pitch}/${e.base}${'.'.repeat(e.dots)}${e.tie ? '~' : ''}`;
}

export function formatVoice(elements: readonly ScoreElement[]): string {
  let out = '';
  elements.forEach((e, i) => {
    const prev = elements[i - 1]?.tuplet?.id;
    const next = elements[i + 1]?.tuplet?.id;
    if (i) out += ' ';
    if (e.tuplet && e.tuplet.id !== prev) out += `${e.tuplet.num}{`;
    out += formatElement(e);
    if (e.tuplet && e.tuplet.id !== next) out += '}';
  });
  return out;
}

export function formatVoices(voices: readonly (readonly ScoreElement[])[]): string {
  const texts = voices.map(formatVoice);
  while (texts.length > 1 && !texts[texts.length - 1]) texts.pop();
  return texts.join(' ; ');
}

// ---------------------------------------------------------------------------
// Compasso, cifras e letra
// ---------------------------------------------------------------------------

export interface TimeSig {
  num: number;
  den: number;
}

export function parseTime(s: string): TimeSig | null {
  if (s === 'C') return { num: 4, den: 4 };
  if (s === 'C|') return { num: 2, den: 2 };
  const m = /^\s*(\d{1,2})\s*\/\s*(1|2|4|8|16)\s*$/.exec(s);
  const num = Number(m?.[1]);
  return m && num >= 1 && num <= 32 ? { num, den: Number(m[2]) } : null;
}

export function timeTicks(t: TimeSig): number {
  return (t.num * PPQ * 4) / t.den;
}

/** Duração de um tempo do metrônomo: semínima pontuada em 6/8, 9/8 e 12/8. */
export function beatTicks(t: TimeSig): number {
  const unit = (PPQ * 4) / t.den;
  return t.den >= 8 && t.num > 3 && t.num % 3 === 0 ? unit * 3 : unit;
}

export function beatUnitTicks(unit: BeatUnit): number {
  return ((PPQ * 4) / parseInt(unit, 10)) * (unit.endsWith('.') ? 1.5 : 1);
}

export interface ChordMark {
  text: string;
  /** Tempo do compasso, a partir de 1, na unidade do denominador. */
  beat: number;
}

export function parseChordMarks(s: string | undefined): ChordMark[] {
  return (s ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const at = token.lastIndexOf('@');
      const beat = at > 0 ? Number(token.slice(at + 1).replace(',', '.')) : 1;
      return {
        text: at > 0 ? token.slice(0, at) : token,
        beat: Number.isFinite(beat) && beat >= 1 ? beat : 1,
      };
    });
}

export function formatChordMarks(marks: readonly ChordMark[]): string {
  return marks.map((m) => `${m.text}@${m.beat}`).join(' ');
}

/** Sílabas da letra: "_" prolonga a anterior (melisma); hífen no fim liga à próxima. */
export function lyricSyllables(line: string): string[] {
  return line.split(/\s+/).filter(Boolean);
}

export function lyricVerses(l: string | string[] | undefined): string[] {
  return l === undefined ? [] : Array.isArray(l) ? l : [l];
}

/** Valores em vigor (fórmula, tom e BPM) em cada compasso, na ordem escrita. */
export interface MeasureContext {
  time: TimeSig;
  key: string;
  bpm: number;
}

export function measureContexts(score: Score): MeasureContext[] {
  let time = parseTime(score.time) ?? { num: 4, den: 4 };
  let key = score.key;
  let bpm = score.bpm;
  return score.measures.map((m) => {
    time = (m.time && parseTime(m.time)) || time;
    key = m.key ?? key;
    bpm = m.bpm ?? bpm;
    return { time, key, bpm };
  });
}

// ---------------------------------------------------------------------------
// Leitura e validação
// ---------------------------------------------------------------------------

export function emptyScore(over: Partial<Score> = {}): Score {
  return {
    format: SCORE_FORMAT,
    version: SCORE_VERSION,
    title: '',
    artist: '',
    key: 'C',
    time: '4/4',
    bpm: 90,
    parts: [{ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' }],
    measures: Array.from({ length: 4 }, () => ({ notes: {} })),
    ...over,
  };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) =>
  typeof v === 'string' ? v.trim() : typeof v === 'number' ? `${v}` : '';
const bpmOf = (v: unknown) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 20 && n <= 400 ? n : null;
};

/** Tira cercas de código e texto em volta do JSON (respostas de IA costumam vir assim). */
function extractJson(text: string): string {
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  return from >= 0 && to > from ? text.slice(from, to + 1) : text;
}

function parseSound(v: unknown): ScoreSound | null {
  if (!isObj(v)) return null;
  const text = (x: unknown) => str(x).slice(0, 200);
  const file = text(v.file);
  const preset = text(v.preset);
  if (!file || !/^\d+:\d+:\d+$/.test(preset)) return null;
  return {
    file,
    fileName: text(v.fileName) || 'arquivo de sons',
    preset,
    name: text(v.name) || preset,
  };
}

export interface ParsedScore {
  /** null só quando não dá para aproveitar nada. */
  score: Score | null;
  issues: ScoreIssue[];
}

/**
 * Lê uma partitura (texto ou objeto), completa o que falta com padrões e aponta problemas.
 * Erros são coisas que não puderam ser lidas; avisos são coisas suspeitas mas tocáveis.
 */
export function parseScore(input: unknown): ParsedScore {
  const issues: ScoreIssue[] = [];
  const fail = (message: string): ParsedScore => ({
    score: null,
    issues: [{ level: 'error', message }],
  });

  let raw = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(extractJson(input));
    } catch (e) {
      return fail(`O texto não é um JSON válido: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!isObj(raw)) return fail('O arquivo não contém uma partitura.');
  if (raw.format !== undefined && raw.format !== SCORE_FORMAT)
    return fail('Este JSON não é uma partitura do CifraSync.');
  if (Number(raw.version ?? 1) > SCORE_VERSION)
    return fail('Esta partitura foi feita numa versão mais nova do app. Atualize o CifraSync.');
  if (!Array.isArray(raw.measures) || !raw.measures.length)
    return fail('A partitura não tem compassos ("measures").');

  const add = (
    level: ScoreIssue['level'],
    message: string,
    at: Pick<ScoreIssue, 'measure' | 'part'> = {},
  ) => issues.push({ level, message, ...at });

  // partes
  const parts: ScorePart[] = [];
  for (const p of Array.isArray(raw.parts) ? raw.parts : []) {
    if (!isObj(p)) continue;
    const id = str(p.id) || `parte${parts.length + 1}`;
    if (parts.some((x) => x.id === id)) {
      add('error', `Há duas partes com o id "${id}".`);
      continue;
    }
    const clef = SCORE_CLEFS.find((c) => c === p.clef);
    if (p.clef !== undefined && !clef)
      add('error', `Clave "${str(p.clef)}" não é aceita (use ${SCORE_CLEFS.join(', ')}).`);
    const instrument = SCORE_INSTRUMENTS.find((c) => c === p.instrument);
    if (p.instrument !== undefined && !instrument)
      add('warning', `Instrumento "${str(p.instrument)}" não existe: a parte vai soar como piano.`);
    const sound = parseSound(p.sound);
    parts.push({
      id,
      name: str(p.name) || id,
      clef: clef ?? 'treble',
      instrument: instrument ?? 'piano',
      ...(sound ? { sound } : {}),
    });
  }
  if (!parts.length)
    parts.push({ id: 'melodia', name: 'Melodia', clef: 'treble', instrument: 'piano' });
  const partIds = new Set(parts.map((p) => p.id));

  const key = str(raw.key) || 'C';
  if (!parseKey(key)) add('error', `Tom "${key}" não reconhecido (exemplos: G, F#m, Bb).`);
  const time = str(raw.time) || '4/4';
  if (!parseTime(time)) add('error', `Fórmula de compasso "${time}" não reconhecida.`);
  const bpm = bpmOf(raw.bpm);
  if (raw.bpm !== undefined && raw.bpm !== null && bpm === null)
    add('warning', 'BPM fora da faixa de 20 a 400: usando 90.');
  const beatUnit = BEAT_UNITS.find((b) => b === str(raw.beatUnit));
  if (raw.beatUnit !== undefined && !beatUnit)
    add('error', `"beatUnit" deve ser um de: ${BEAT_UNITS.join(', ')}.`);

  // compassos
  const measures = raw.measures.map((rm, i): ScoreMeasure => {
    const at = { measure: i };
    if (!isObj(rm)) {
      add('error', 'Compasso inválido.', at);
      return { notes: {} };
    }
    const m: ScoreMeasure = { notes: {} };
    const notes = typeof rm.notes === 'string' ? { [parts[0]!.id]: rm.notes } : rm.notes;
    for (const [id, text] of Object.entries(isObj(notes) ? notes : {})) {
      if (!partIds.has(id)) add('error', `A parte "${id}" não está em "parts".`, at);
      else if (typeof text !== 'string')
        add('error', 'As notas devem ser texto.', { ...at, part: id });
      else {
        for (const e of parseVoices(text).errors) add('error', e, { ...at, part: id });
        m.notes[id] = text.trim();
      }
    }
    const lyrics = typeof rm.lyrics === 'string' ? { [parts[0]!.id]: rm.lyrics } : rm.lyrics;
    if (isObj(lyrics)) {
      const out: Record<string, string | string[]> = {};
      for (const [id, l] of Object.entries(lyrics)) {
        if (!partIds.has(id)) add('error', `A letra cita a parte "${id}", que não existe.`, at);
        else if (Array.isArray(l)) out[id] = l.map(str);
        else if (str(l)) out[id] = str(l);
      }
      if (Object.keys(out).length) m.lyrics = out;
    }
    if (str(rm.chords)) m.chords = str(rm.chords);
    if (str(rm.rhythm)) {
      m.rhythm = str(rm.rhythm);
      for (const u of parseRhythmMarks(m.rhythm).unknown)
        add('warning', `Marcação de ritmo "${u}" não reconhecida.`, at);
    }
    if (str(rm.section)) m.section = str(rm.section);
    if (str(rm.time)) {
      if (parseTime(str(rm.time))) m.time = str(rm.time);
      else add('error', `Fórmula de compasso "${str(rm.time)}" não reconhecida.`, at);
    }
    if (str(rm.key)) {
      if (parseKey(str(rm.key))) m.key = str(rm.key);
      else add('error', `Tom "${str(rm.key)}" não reconhecido.`, at);
    }
    if (rm.bpm !== undefined && rm.bpm !== null) {
      const b = bpmOf(rm.bpm);
      if (b) m.bpm = b;
      else add('warning', 'BPM fora da faixa de 20 a 400: ignorado.', at);
    }
    for (const flag of ['partial', 'repeatStart', 'segno', 'coda', 'fine', 'toCoda'] as const)
      if (rm[flag] === true) m[flag] = true;
    if (rm.repeatEnd === true) m.repeatEnd = true;
    else if (typeof rm.repeatEnd === 'number' && rm.repeatEnd >= 2)
      m.repeatEnd = Math.min(20, Math.round(rm.repeatEnd));
    if (str(rm.ending)) {
      if (/^\d+(\s*,\s*\d+)*$/.test(str(rm.ending))) m.ending = str(rm.ending).replace(/\s/g, '');
      else add('error', `Casa "${str(rm.ending)}" inválida (use "1", "2" ou "1,2").`, at);
    }
    if (str(rm.jump)) {
      const wanted = str(rm.jump).replace(/\./g, '').toLowerCase();
      const jump = SCORE_JUMPS.find((j) => j.toLowerCase() === wanted);
      if (jump) m.jump = jump;
      else add('error', `Salto "${str(rm.jump)}" não reconhecido.`, at);
    }
    return m;
  });

  const score: Score = {
    format: SCORE_FORMAT,
    version: SCORE_VERSION,
    title: str(raw.title),
    artist: str(raw.artist),
    key: parseKey(key) ? key : 'C',
    time: parseTime(time) ? time : '4/4',
    bpm: bpm ?? 90,
    ...(beatUnit ? { beatUnit } : {}),
    parts,
    measures,
  };
  if (isObj(raw.playback) && Array.isArray(raw.playback.points)) {
    const points = raw.playback.points
      .filter(isObj)
      .map((p) => ({ bar: Number(p.bar), time: Number(p.time) }))
      .filter((p) => Number.isInteger(p.bar) && p.bar >= 1 && Number.isFinite(p.time));
    const steady = bpmOf(raw.playback.bpm);
    score.playback = {
      points,
      ...(steady ? { bpm: steady } : {}),
      ...(str(raw.playback.file) ? { file: str(raw.playback.file) } : {}),
    };
  }
  return { score, issues: [...issues, ...checkScore(score)] };
}

function ticksInBeats(ticks: number, t: TimeSig): string {
  const n = Math.round((ticks / ((PPQ * 4) / t.den)) * 100) / 100;
  return n.toLocaleString('pt-BR');
}

/** Confere a conta de cada compasso e os sinais de repetição (só avisos). */
export function checkScore(score: Score): ScoreIssue[] {
  const issues: ScoreIssue[] = [];
  const contexts = measureContexts(score);
  score.measures.forEach((m, i) => {
    const { time } = contexts[i]!;
    const expected = timeTicks(time);
    for (const part of score.parts) {
      const { voices } = parseVoices(m.notes[part.id]);
      voices.forEach((els, v) => {
        const got = elementsTicks(els);
        // pauta vazia = pausa do compasso inteiro
        if (!got || Math.abs(got - expected) <= 2) return;
        if (m.partial && got < expected) return;
        issues.push({
          level: 'warning',
          measure: i,
          part: part.id,
          message:
            `${part.name}${voices.length > 1 ? ` (voz ${v + 1})` : ''}: ` +
            `${ticksInBeats(got, time)} tempos, mas o compasso ${time.num}/${time.den} pede ${time.num}.`,
        });
      });
      const sung = (voices[0] ?? []).filter(
        (e, k) => e.pitches.length && !(k > 0 && voices[0]![k - 1]!.tie),
      ).length;
      for (const verse of lyricVerses(m.lyrics?.[part.id]))
        if (lyricSyllables(verse).length > sung + 1)
          issues.push({
            level: 'warning',
            measure: i,
            part: part.id,
            message: `${part.name}: a letra tem mais sílabas do que notas.`,
          });
    }
  });
  const has = (f: (m: ScoreMeasure) => unknown) => score.measures.some((m) => !!f(m));
  score.measures.forEach((m, i) => {
    const warn = (message: string) => issues.push({ level: 'warning', measure: i, message });
    if (m.jump?.startsWith('DS') && !has((x) => x.segno)) warn('"D.S." sem nenhum segno.');
    if (m.jump?.endsWith('Fine') && !has((x) => x.fine)) warn('"al Fine" sem nenhum "fine".');
    if (m.jump?.endsWith('Coda') && !(has((x) => x.toCoda) && has((x) => x.coda)))
      warn('"al Coda" precisa de um compasso com "toCoda" e outro com "coda".');
  });
  return issues;
}

/** JSON legível: um compasso por linha. */
export function stringifyScore(score: Score): string {
  const { parts, measures, playback, ...head } = score;
  const lines = Object.entries(head).map(
    ([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`,
  );
  const list = (xs: unknown[]) => xs.map((x) => `    ${JSON.stringify(x)}`).join(',\n');
  lines.push(`  "parts": [\n${list(parts)}\n  ]`, `  "measures": [\n${list(measures)}\n  ]`);
  if (playback) lines.push(`  "playback": ${JSON.stringify(playback)}`);
  return `{\n${lines.join(',\n')}\n}\n`;
}
