/**
 * Trecho para cantar: separa a linha escolhida, a outra voz e o acompanhamento de uma partitura
 * comum, sem mudá-la. Funções puras.
 */
import {
  bpmTimeMap,
  buildTimeline,
  elementTicks,
  formatRhythmMarks,
  formatVoices,
  measureContexts,
  parseChordMarks,
  parseRhythmMarks,
  parseVoices,
  pitchToMidi,
  tickToTime,
  transposeScore,
  type Score,
  type ScoreElement,
  type ScoreInstrument,
  type ScoreMeasure,
  type ScorePart,
  type TimeMap,
  type Timeline,
  type TimelineNote,
} from '@cifrasync/core';
import type { VocalBar, VocalLine, VocalPassage } from '@cifrasync/sync';

/** Nomes das linhas no player, para cada uma ter o seu volume. */
export const MY_PART = 'canto:minha';
export const OTHER_PART = 'canto:outra';

export const lineKey = (l: VocalLine) => `${l.part}|${l.voice}|${l.pick}`;

export interface LineChoice {
  line: VocalLine;
  name: string;
}

/** Linhas que dá para cantar. Voz com acordes vira duas: a nota de cima e a de baixo. */
export function singableLines(score: Score): LineChoice[] {
  return score.parts.flatMap((p) => {
    const voices: { notes: boolean; chords: boolean }[] = [];
    for (const m of score.measures)
      parseVoices(m.notes[p.id]).voices.forEach((els, v) => {
        const seen = (voices[v] ??= { notes: false, chords: false });
        for (const e of els) {
          if (e.pitches.length) seen.notes = true;
          if (e.pitches.length > 1) seen.chords = true;
        }
      });
    const several = voices.filter((v) => v?.notes).length > 1;
    return voices.flatMap((v, voice): LineChoice[] => {
      if (!v?.notes) return [];
      const name = several ? `${p.name} · voz ${voice + 1}` : p.name;
      const line = { part: p.id, voice };
      if (!v.chords) return [{ line: { ...line, pick: 'top' }, name }];
      return [
        { line: { ...line, pick: 'top' }, name: `${name} · nota de cima` },
        { line: { ...line, pick: 'bottom' }, name: `${name} · nota de baixo` },
      ];
    });
  });
}

/** A linha que sobra: a outra nota do acorde, a outra voz da pauta ou a outra parte. */
export function otherLine(lines: readonly LineChoice[], mine: VocalLine): VocalLine | null {
  const rest = lines.map((l) => l.line).filter((l) => lineKey(l) !== lineKey(mine));
  return (
    rest.find((l) => l.part === mine.part && l.voice === mine.voice) ??
    rest.find((l) => l.part === mine.part) ??
    rest[0] ??
    null
  );
}

const picked = (e: ScoreElement, pick: VocalLine['pick']) =>
  pick === 'top' ? e.pitches.at(-1) : e.pitches[0];

/** Só os compassos pedidos, retos (sem repetições), com tudo o que já valia quando eles começam. */
export function excerptScore(score: Score, bars: readonly VocalBar[]): Score {
  const contexts = measureContexts(score);
  const measures = bars.map(({ measure: at }, i): ScoreMeasure => {
    const m = score.measures[at]!;
    const joined = i > 0 && bars[i - 1]!.measure === at - 1;
    const cut = i < bars.length - 1 && bars[i + 1]!.measure !== at + 1;
    const { time, key, bpm } = contexts[at]!;
    const out: ScoreMeasure = {
      notes: cut ? untieEnd(m.notes) : m.notes,
      time: `${time.num}/${time.den}`,
      key,
      bpm,
    };
    if (m.lyrics) out.lyrics = m.lyrics;
    if (m.section) out.section = m.section;
    if (m.partial) out.partial = true;
    const chords = joined ? m.chords : chordsFrom(score, at);
    const rhythm = joined ? m.rhythm : rhythmFrom(score, at, i === 0);
    if (chords) out.chords = chords;
    if (rhythm) out.rhythm = rhythm;
    return out;
  });
  const { playback: _p, ...rest } = score;
  return { ...rest, measures };
}

/** O compasso seguinte não é o da partitura: a ligadura não pode emendar com ele. */
function untieEnd(notes: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(notes).map(([part, text]) => [
      part,
      formatVoices(
        parseVoices(text).voices.map((els) =>
          els.map((e, i) => (i === els.length - 1 ? { ...e, tie: false } : e)),
        ),
      ),
    ]),
  );
}

/** Sem cifra no primeiro tempo, vale a última escrita antes. */
function chordsFrom(score: Score, at: number): string | undefined {
  const own = score.measures[at]!.chords;
  if (parseChordMarks(own).some((c) => c.beat === 1)) return own;
  for (let i = at - 1; i >= 0; i--) {
    const last = parseChordMarks(score.measures[i]!.chords).at(-1);
    if (last) return [`${last.text}@1`, own].filter(Boolean).join(' ');
  }
  return own;
}

/** Ritmo e trecho dele (A a D) em vigor num compasso. */
function rhythmFrom(score: Score, at: number, first: boolean): string | undefined {
  let slot = 1;
  let part: ReturnType<typeof parseRhythmMarks>['part'];
  for (let i = 0; i < at; i++) {
    const m = parseRhythmMarks(score.measures[i]!.rhythm);
    if (m.slot && m.slot !== slot) {
      slot = m.slot;
      part = undefined;
    }
    if (m.part) part = m.part.length === 1 ? m.part : undefined;
  }
  const own = parseRhythmMarks(score.measures[at]!.rhythm);
  if (own.slot && own.slot !== slot) part = undefined;
  own.slot ??= first && slot === 1 ? undefined : slot;
  own.part ??= part;
  return formatRhythmMarks(own) || undefined;
}

/** Tira das pautas as notas das linhas dadas: o que fica é o acompanhamento. */
function withoutLines(score: Score, lines: readonly VocalLine[]): Score {
  return {
    ...score,
    measures: score.measures.map((m) => {
      const notes = { ...m.notes };
      for (const part of new Set(lines.map((l) => l.part))) {
        const { voices } = parseVoices(notes[part]);
        const next = voices.map((els, v) => {
          const mine = lines.filter((l) => l.part === part && l.voice === v);
          return els.map((e) => {
            const gone = mine.map((l) => picked(e, l.pick));
            const pitches = e.pitches.filter((p) => !gone.includes(p));
            return { ...e, pitches, tie: e.tie && pitches.length > 0 };
          });
        });
        notes[part] = formatVoices(next);
      }
      return { ...m, notes };
    }),
  };
}

function lineNotes(score: Score, timeline: Timeline, line: VocalLine): TimelineNote[] {
  const out: TimelineNote[] = [];
  let held = null as TimelineNote | null;
  for (const bar of timeline.bars) {
    let t = bar.start;
    const els = parseVoices(score.measures[bar.measure]!.notes[line.part]).voices[line.voice] ?? [];
    for (const e of els) {
      const pitch = picked(e, line.pick);
      const duration = elementTicks(e);
      if (pitch) {
        const midi = pitchToMidi(pitch);
        if (held?.midi === midi && held.start + held.duration === t) held.duration += duration;
        else out.push((held = { part: line.part, midi, start: t, duration }));
        if (!e.tie) held = null;
      } else held = null;
      t += duration;
    }
  }
  return out;
}

export interface TargetNote {
  midi: number;
  /** Segundos desde o começo do trecho. */
  start: number;
  end: number;
  /** Compasso escrito em que a nota começa e em que termina. */
  measure: number;
  lastMeasure: number;
  /** Só prepara a entrada: não é avaliada. */
  lead: boolean;
}

export interface SingingPlan {
  passage: VocalPassage;
  /** Só o trecho, no tom pedido (sem a mudança de oitava das vozes). */
  score: Score;
  timeline: Timeline;
  map: TimeMap;
  parts: ScorePart[];
  instruments: Record<string, ScoreInstrument>;
  mine: TargetNote[];
  other: TargetNote[];
  seconds: number;
  key: string;
}

/** Monta o trecho. `null` se a partitura não tem (mais) estes compassos ou esta linha. */
export function buildPlan(written: Score, passage: VocalPassage): SingingPlan | null {
  const { bars, line, other, semitones, octave, bpm } = passage;
  if (!bars.length || bars.some((b) => !written.measures[b.measure])) return null;
  const partOf = (l: VocalLine) => written.parts.find((p) => p.id === l.part);
  const myPart = partOf(line);
  if (!myPart) return null;
  const score = excerptScore(transposeScore(written, semitones), bars);
  const base = buildTimeline(score);
  const map = bpmTimeMap(written, base, bpm);
  const sung = [line, ...(other ? [other] : [])];
  const voice = (l: VocalLine, part: string) =>
    lineNotes(score, base, l).map((n) => ({ ...n, part, midi: n.midi + 12 * octave }));
  const mine = voice(line, MY_PART);
  if (!mine.length) return null;
  const others = other ? voice(other, OTHER_PART) : [];
  const rest = buildTimeline(withoutLines(score, sung)).notes;

  const barOf = (tick: number) =>
    Math.max(
      0,
      base.bars.findLastIndex((b) => b.start <= tick),
    );
  const target = (n: TimelineNote): TargetNote => {
    const first = bars[barOf(n.start)]!;
    return {
      midi: n.midi,
      start: tickToTime(map, n.start),
      end: tickToTime(map, n.start + n.duration),
      measure: first.measure,
      lastMeasure: bars[barOf(n.start + n.duration - 1)]!.measure,
      lead: !!first.lead,
    };
  };
  const otherPart = other && partOf(other);
  const parts = [
    { ...myPart, id: MY_PART },
    ...(otherPart ? [{ ...otherPart, id: OTHER_PART }] : []),
    ...written.parts,
  ];
  return {
    passage,
    score,
    timeline: {
      ...base,
      notes: [...mine, ...others, ...rest].sort((a, b) => a.start - b.start),
    },
    map,
    parts,
    instruments: Object.fromEntries(parts.map((p) => [p.id, p.instrument])),
    mine: mine.map(target),
    other: others.map(target),
    seconds: tickToTime(map, base.end),
    key: score.measures[0]!.key!,
  };
}

export const barRange = (from: number, to: number): VocalBar[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ measure: from + i }));

/**
 * Só os compassos com erro. Entre um grupo e outro entra o compasso anterior, que toca para
 * preparar a entrada e não é avaliado; antes do primeiro já há a contagem.
 */
export function errorBars(notes: readonly { measure: number; lastMeasure: number }[]): VocalBar[] {
  const wrong = new Set<number>();
  for (const n of notes) for (let m = n.measure; m <= n.lastMeasure; m++) wrong.add(m);
  const out: VocalBar[] = [];
  for (const measure of [...wrong].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && last.measure < measure - 1) out.push({ measure: measure - 1, lead: true });
    out.push({ measure });
  }
  return out;
}

/** "5 a 12" ou, na repetição dos erros, "5, 7 e 8". */
export function barsLabel(bars: readonly VocalBar[]): string {
  const sung = bars.filter((b) => !b.lead).map((b) => b.measure + 1);
  const groups: [number, number][] = [];
  for (const n of sung) {
    const last = groups.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else groups.push([n, n]);
  }
  const one = sung.length === 1;
  const text = groups.map(([a, b]) => (a === b ? `${a}` : `${a} a ${b}`));
  const list = text.length > 1 ? `${text.slice(0, -1).join(', ')} e ${text.at(-1)}` : text[0];
  return `${one ? 'compasso' : 'compassos'} ${list}`;
}

// ---------------------------------------------------------------------------
// Tom
// ---------------------------------------------------------------------------

export interface VoiceRange {
  low: number;
  high: number;
}

export interface ToneSuggestion {
  semitones: number;
  octave: number;
  /** Semitons que ainda ficam fora da voz (0 = cabe). */
  outside: number;
}

/**
 * Tom em que o trecho cabe na voz: primeiro só mudando de oitava (o tom combinado continua),
 * depois com a menor mudança de tom. `notes` são as da linha no tom escrito; `base`, o tom em uso.
 */
export function suggestTone(
  notes: readonly number[],
  range: VoiceRange,
  base = 0,
): ToneSuggestion | null {
  if (!notes.length) return null;
  const min = Math.min(...notes);
  const max = Math.max(...notes);
  let best: (ToneSuggestion & { cost: number }) | null = null;
  for (let semitones = -11; semitones <= 11; semitones++)
    for (let octave = -2; octave <= 2; octave++) {
      const shift = semitones + 12 * octave;
      const outside =
        Math.max(0, range.low - (min + shift)) + Math.max(0, max + shift - range.high);
      const cost =
        outside * 1e4 +
        Math.abs(semitones - base) * 100 +
        Math.abs(octave) * 10 +
        (shift > 0 ? 1 : 0);
      if (!best || cost < best.cost) best = { semitones, octave, outside, cost };
    }
  const { cost: _c, ...out } = best!;
  return out;
}

// ---------------------------------------------------------------------------
// Voz guia
// ---------------------------------------------------------------------------

/** Pedaço de uma gravação: de onde sai no trecho gravado e onde entra no trecho atual. */
export interface Clip {
  at: number;
  offset: number;
  duration: number;
}

/**
 * Onde a guia entra no trecho atual. Vale também para uma parte do trecho dela; `[]` se o tom ou
 * o BPM são outros. Oitavas inteiras de diferença combinam.
 */
export function guideClips(guide: SingingPlan, plan: SingingPlan): Clip[] {
  const g = guide.passage;
  const p = plan.passage;
  if (g.bpm !== p.bpm || (g.semitones - p.semitones) % 12 !== 0) return [];
  const clips: Clip[] = [];
  let previous = -2;
  p.bars.forEach((bar, i) => {
    // compasso que só preparava a entrada vale igual: a voz foi gravada nele também
    const same = (k: number) => g.bars[k]?.measure === bar.measure;
    const k = same(previous + 1) ? previous + 1 : g.bars.findIndex((_, x) => same(x));
    const duration = plan.map.times[i + 1]! - plan.map.times[i]!;
    const last = clips.at(-1);
    if (k < 0) previous = -2;
    else {
      if (last && k === previous + 1) last.duration += duration;
      else clips.push({ at: plan.map.times[i]!, offset: guide.map.times[k]!, duration });
      previous = k;
    }
  });
  return clips;
}

/** Junta pela chave, na ordem em que cada uma aparece. */
export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const list = out.get(keyOf(item));
    if (list) list.push(item);
    else out.set(keyOf(item), [item]);
  }
  return [...out];
}
