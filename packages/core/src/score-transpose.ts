/** Transposição de partitura: mantém o desenho melódico e a grafia do tom de destino. */
import { formatChord, parseChord } from './chords';
import { formatKey, parseKey, transposeKey } from './notes';
import {
  formatChordMarks,
  formatVoices,
  measureContexts,
  parseChordMarks,
  parseVoices,
  PITCH_LETTERS,
  pitchToMidi,
  pitchToStep,
  stepToPitch,
  type Pitch,
  type PitchLetter,
  type Score,
} from './score';
import { transposeChord } from './transpose';

const letterIndex = (name: string) => PITCH_LETTERS.indexOf(name[0] as PitchLetter);

/** Quantos graus (linhas e espaços) andar para ir de um tom ao outro em `semitones`. */
function diatonicShift(fromKey: string, semitones: number): number {
  const from = parseKey(fromKey) ?? parseKey('C')!;
  const to = transposeKey(from, semitones);
  const steps = letterIndex(to.tonic.name) - letterIndex(from.tonic.name);
  const ideal = (semitones * 7) / 12;
  return steps + 7 * Math.round((ideal - steps) / 7);
}

export function transposePitch(p: Pitch, semitones: number, shift: number): Pitch {
  const midi = pitchToMidi(p) + semitones;
  const natural = stepToPitch(pitchToStep(p) + shift);
  const acc = midi - pitchToMidi(natural);
  if (Math.abs(acc) <= 1) return { ...natural, acc };
  // dobrados acidentes: troca pela grafia simples mais próxima
  for (const d of acc > 0 ? [1, 2] : [-1, -2]) {
    const other = stepToPitch(pitchToStep(natural) + d);
    const a = midi - pitchToMidi(other);
    if (Math.abs(a) <= 1) return { ...other, acc: a };
  }
  return { ...natural, acc };
}

export function transposeScore(score: Score, semitones: number): Score {
  if (!semitones) return score;
  const contexts = measureContexts(score);
  const moveKey = (k: string) => {
    const key = parseKey(k);
    return key ? formatKey(transposeKey(key, semitones)) : k;
  };
  return {
    ...score,
    key: moveKey(score.key),
    measures: score.measures.map((m, i) => {
      const { key } = contexts[i]!;
      const shift = diatonicShift(key, semitones);
      const targetKey = parseKey(moveKey(key)) ?? undefined;
      const notes: Record<string, string> = {};
      for (const [part, text] of Object.entries(m.notes))
        notes[part] = formatVoices(
          parseVoices(text).voices.map((els) =>
            els.map((e) => ({
              ...e,
              pitches: e.pitches.map((p) => transposePitch(p, semitones, shift)),
            })),
          ),
        );
      const chords = parseChordMarks(m.chords).map((c) => {
        const chord = parseChord(c.text);
        return chord
          ? { ...c, text: formatChord(transposeChord(chord, semitones, { targetKey })) }
          : c;
      });
      return {
        ...m,
        notes,
        ...(m.key ? { key: moveKey(m.key) } : {}),
        ...(chords.length ? { chords: formatChordMarks(chords) } : {}),
      };
    }),
  };
}
