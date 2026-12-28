/**
 * Partitura escrita para outro instrumento. É diferente de transpor a música: o som continua no
 * mesmo tom e muda só o que está no papel, porque alguns instrumentos soam mais grave ou mais
 * agudo do que leem.
 */
import {
  elementTicks,
  formatVoice,
  formatVoices,
  lyricSyllables,
  lyricVerses,
  parseVoices,
  pitchToMidi,
  type Score,
  type ScoreElement,
} from './score';
import { transposeScore } from './score-transpose';

export interface ReadingInstrument {
  id: string;
  name: string;
  /** Semitons que o escrito fica acima do som (sax tenor: lê Ré5, soa Dó4 = 14). */
  written: number;
  /** Região confortável, em notas MIDI escritas. */
  range: readonly [number, number];
}

/** Instrumentos de uma nota por vez, em clave de sol. */
export const READING_INSTRUMENTS: readonly ReadingInstrument[] = [
  { id: 'flauta', name: 'Flauta', written: 0, range: [62, 91] },
  { id: 'clarinete', name: 'Clarinete (Si♭)', written: 2, range: [52, 84] },
  { id: 'trompete', name: 'Trompete (Si♭)', written: 2, range: [57, 81] },
  { id: 'trompa', name: 'Trompa (Fá)', written: 7, range: [55, 79] },
  { id: 'sax-soprano', name: 'Sax soprano (Si♭)', written: 2, range: [59, 84] },
  { id: 'sax-alto', name: 'Sax alto (Mi♭)', written: 9, range: [59, 84] },
  { id: 'sax-tenor', name: 'Sax tenor (Si♭)', written: 14, range: [59, 84] },
  { id: 'sax-baritono', name: 'Sax barítono (Mi♭)', written: 21, range: [59, 84] },
];

export const readingInstrument = (id: string | undefined): ReadingInstrument | null =>
  READING_INSTRUMENTS.find((i) => i.id === id) ?? null;

/**
 * O que fazer com notas juntas: só a melodia, só a segunda voz, uma pauta para cada voz ou tudo
 * na mesma pauta, como foi escrito.
 */
export type ReadingVoices = 'melody' | 'second' | 'two' | 'together';

export interface ReadingOptions {
  /** Vazio = como está escrita. */
  instrument?: string | undefined;
  /** Oitavas a mais ou a menos que a escolhida pelo app. */
  octave?: number;
  /** Padrão: a melodia, ou tudo junto quando não há instrumento. */
  voices?: ReadingVoices | undefined;
}

/** A segunda pauta de uma parte dividida em duas. */
const SECOND = '~2';
/** Parte da música de onde veio uma pauta da folha. */
export const sourcePart = (id: string) => (id.endsWith(SECOND) ? id.slice(0, -SECOND.length) : id);

type Line = ScoreElement[][];

/** A nota mais aguda (0) ou a segunda mais aguda (1); nota sozinha vale para as duas. */
const pick = (e: ScoreElement, rank: 0 | 1): ScoreElement => {
  const sorted = [...e.pitches].sort((a, b) => pitchToMidi(b) - pitchToMidi(a));
  return { ...e, pitches: sorted.length ? [sorted[Math.min(rank, sorted.length - 1)]!] : [] };
};

/** Elementos que ocupam exatamente [from, to) ticks, sem partir nota nem quiáltera. */
function span(els: readonly ScoreElement[], from: number, to: number): ScoreElement[] | null {
  const inside: ScoreElement[] = [];
  const outside: ScoreElement[] = [];
  let tick = 0;
  for (const e of els) {
    const end = tick + elementTicks(e);
    if (tick >= from && end <= to) inside.push(e);
    else if (end <= from || tick >= to) outside.push(e);
    else return null;
    tick = end;
  }
  if (inside.reduce((sum, e) => sum + elementTicks(e), 0) !== to - from) return null;
  const groups = new Set(outside.map((e) => e.tuplet?.id).filter((id) => id !== undefined));
  return inside.some((e) => e.tuplet && groups.has(e.tuplet.id)) ? null : inside;
}

/**
 * A segunda voz: a que foi escrita à parte e, onde ela não toca, a nota de baixo das notas
 * juntas. Onde a melodia está sozinha, as duas vozes tocam a mesma nota.
 */
function secondBar(voices: ScoreElement[][]): ScoreElement[] {
  const [first = [], other = []] = voices;
  const below = first.map((e) => pick(e, 1));
  if (!other.some((e) => e.pitches.length)) return below;
  const groups = Math.max(0, ...other.map((e) => e.tuplet?.id ?? 0)) + 1;
  let tick = 0;
  return other.flatMap((e) => {
    const from = tick;
    tick += elementTicks(e);
    const fill = e.pitches.length || e.tuplet ? null : span(below, from, tick);
    if (!fill) return [pick(e, 0)];
    // as quiálteras que vêm da melodia não podem se juntar às da outra voz
    return fill.map((f) =>
      f.tuplet ? { ...f, tuplet: { ...f.tuplet, id: f.tuplet.id + groups } } : f,
    );
  });
}

/** Ligaduras que eram só da outra voz: a nota volta a ser tocada. */
function looseTies(line: Line): boolean[][] {
  return line.map((els, b) =>
    els.map((e, i) => {
      if (!e.tie) return false;
      const next = els[i + 1] ?? line[b + 1]?.[0];
      const [from, to] = [e.pitches[0], next?.pitches[0]];
      return !from || !to || pitchToMidi(from) !== pitchToMidi(to);
    }),
  );
}

/** Troca a parte pelas vozes pedidas. A letra fica com a melodia. */
function splitPart(score: Score, part: string, voices: 'melody' | 'second' | 'two'): Score {
  const bars = score.measures.map((m) => parseVoices(m.notes[part]).voices);
  const top: Line = bars.map((v) => (v[0] ?? []).map((e) => pick(e, 0)));
  const low: Line = bars.map(secondBar);
  const [topLoose, lowLoose] = [looseTies(top), looseTies(low)];
  const write = (line: Line, loose: boolean[][], b: number) =>
    formatVoice(line[b]!.map((e, i) => (loose[b]![i] ? { ...e, tie: false } : e)));
  return {
    ...score,
    parts: score.parts.flatMap((p) =>
      p.id === part && voices === 'two'
        ? [
            { ...p, name: `${p.name} 1` },
            { ...p, id: part + SECOND, name: `${p.name} 2` },
          ]
        : [p],
    ),
    measures: score.measures.map((m, b) => {
      const { [part]: lyrics, ...otherLyrics } = m.lyrics ?? {};
      if (voices === 'second') {
        const { lyrics: _, ...rest } = m;
        return {
          ...rest,
          notes: { ...m.notes, [part]: write(low, lowLoose, b) },
          ...(Object.keys(otherLyrics).length ? { lyrics: otherLyrics } : {}),
        };
      }
      const out = {
        ...m,
        notes: {
          ...m.notes,
          [part]: write(top, topLoose, b),
          ...(voices === 'two' ? { [part + SECOND]: write(low, lowLoose, b) } : {}),
        },
      };
      const loose = topLoose[b]!;
      if (lyrics === undefined || !loose.some(Boolean)) return out;
      // cada nota que não vem de ligadura consome uma sílaba: as novas prolongam a anterior
      const verses = lyricVerses(lyrics).map((verse) => {
        const syllables = lyricSyllables(verse);
        const line: string[] = [];
        top[b]!.forEach((e, i) => {
          if (!e.pitches.length) return;
          if (!top[b]![i - 1]?.tie) line.push(syllables.shift() ?? '_');
          else if (loose[i - 1]) line.push('_');
        });
        return [...line, ...syllables].join(' ');
      });
      out.lyrics = { ...m.lyrics, [part]: Array.isArray(lyrics) ? verses : verses[0]! };
      return out;
    }),
  };
}

function pitchesOf(score: Score, part: string): number[] {
  return score.measures.flatMap((m) =>
    parseVoices(m.notes[part]).voices.flatMap((v) => v.flatMap((e) => e.pitches.map(pitchToMidi))),
  );
}

function moveOctaves(score: Score, part: string, octaves: number): Score {
  if (!octaves) return score;
  return {
    ...score,
    measures: score.measures.map((m) => ({
      ...m,
      notes: {
        ...m.notes,
        [part]: formatVoices(
          parseVoices(m.notes[part]).voices.map((v) =>
            v.map((e) => ({
              ...e,
              pitches: e.pitches.map((p) => ({ ...p, octave: p.octave + octaves })),
            })),
          ),
        ),
      },
    })),
  };
}

/** Oitavas a somar ao escrito para a parte caber no instrumento, o mais perto possível do som. */
function bestOctave(midis: readonly number[], shift: number, to: ReadingInstrument): number {
  const real = (to.written - shift) / 12;
  let best = real;
  let fewest = Infinity;
  for (const away of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    const octave = real + away;
    const out = midis.filter((m) => {
      const w = m + shift + octave * 12;
      return w < to.range[0] || w > to.range[1];
    }).length;
    if (out < fewest) {
      fewest = out;
      best = octave;
    }
  }
  return best;
}

/**
 * A partitura como o instrumento lê. Os compassos e as durações não mudam, então o cursor de
 * reprodução da música vale também para esta. O resultado é para ler, não para tocar: o som
 * sairia no tom errado.
 */
export function scoreForReading(score: Score, opts: ReadingOptions): Score {
  const to = readingInstrument(opts.instrument);
  const voices = opts.voices ?? (to ? 'melody' : 'together');
  let out = score;
  if (voices !== 'together') for (const p of score.parts) out = splitPart(out, p.id, voices);
  if (!to) return out;

  const shift = to.written % 12;
  // as duas vozes contam juntas: a mesma oitava vale para a folha de cada sax
  const both =
    voices === 'together'
      ? out
      : score.parts.reduce((all, p) => splitPart(all, p.id, 'two'), score);
  const octaves = new Map(
    score.parts.map((p) => {
      const midis = both.parts
        .filter((b) => sourcePart(b.id) === p.id)
        .flatMap((b) => pitchesOf(both, b.id));
      return [p.id, bestOctave(midis, shift, to) + (opts.octave ?? 0)] as const;
    }),
  );
  out = transposeScore(out, shift);
  for (const p of out.parts) out = moveOctaves(out, p.id, octaves.get(sourcePart(p.id))!);
  return { ...out, parts: out.parts.map((p) => ({ ...p, clef: 'treble' as const })) };
}
