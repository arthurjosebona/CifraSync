/**
 * Partitura escrita para outro instrumento. É diferente de transpor a música: o som continua no
 * mesmo tom e muda só o que está no papel, porque alguns instrumentos soam mais grave ou mais
 * agudo do que leem.
 */
import {
  formatVoice,
  formatVoices,
  lyricSyllables,
  lyricVerses,
  parseVoices,
  pitchToMidi,
  type Pitch,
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

/** Só instrumentos de uma nota por vez, em clave de sol. */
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

export interface ReadingOptions {
  /** Vazio = como está escrita. */
  instrument?: string | undefined;
  /** Oitavas a mais ou a menos que a escolhida pelo app. */
  octave?: number;
  /** Só a nota mais aguda da primeira voz. Instrumentos da lista tocam sempre assim. */
  melodyOnly?: boolean;
}

const highest = (pitches: readonly Pitch[]): Pitch[] =>
  pitches.length ? [pitches.reduce((a, b) => (pitchToMidi(b) > pitchToMidi(a) ? b : a))] : [];

/** Reduz uma parte à melodia. A letra acompanha as notas que deixam de ser ligadas. */
function melodyOf(score: Score, part: string): Score {
  const bars = score.measures.map((m) =>
    (parseVoices(m.notes[part]).voices[0] ?? []).map((e) => ({
      ...e,
      pitches: highest(e.pitches),
    })),
  );
  // ligadura que era só da nota de baixo: a melodia volta a ser tocada
  const loose = bars.map((els, b) =>
    els.map((e, i) => {
      if (!e.tie) return false;
      const next = els[i + 1] ?? bars[b + 1]?.[0];
      const [from, to] = [e.pitches[0], next?.pitches[0]];
      return !from || !to || pitchToMidi(from) !== pitchToMidi(to);
    }),
  );
  return {
    ...score,
    measures: score.measures.map((m, b) => {
      const before = bars[b]!;
      const after: ScoreElement[] = before.map((e, i) => (loose[b]![i] ? { ...e, tie: false } : e));
      const out = { ...m, notes: { ...m.notes, [part]: formatVoice(after) } };
      const lyrics = m.lyrics?.[part];
      if (lyrics === undefined || !loose[b]!.some(Boolean)) return out;
      // cada nota que não vem de ligadura consome uma sílaba: as novas prolongam a anterior
      const verses = lyricVerses(lyrics).map((verse) => {
        const syllables = lyricSyllables(verse);
        const line: string[] = [];
        before.forEach((e, i) => {
          if (!e.pitches.length) return;
          if (!before[i - 1]?.tie) line.push(syllables.shift() ?? '_');
          else if (loose[b]![i - 1]) line.push('_');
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
  let out = score;
  if (to || opts.melodyOnly) for (const p of score.parts) out = melodyOf(out, p.id);
  if (!to) return out;

  const shift = to.written % 12;
  const midis = new Map(out.parts.map((p) => [p.id, pitchesOf(out, p.id)]));
  out = transposeScore(out, shift);
  for (const p of score.parts)
    out = moveOctaves(out, p.id, bestOctave(midis.get(p.id)!, shift, to) + (opts.octave ?? 0));
  return { ...out, parts: out.parts.map((p) => ({ ...p, clef: 'treble' as const })) };
}
