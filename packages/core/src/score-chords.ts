/** Escrita das cifras sobre a partitura: o que a pessoa digita ↔ "G@1 D/F#@3". */
import { isChord } from './chords';
import { formatChordMarks, parseChordMarks, PPQ, type ChordMark, type TimeSig } from './score';

export const beatToTick = (beat: number, time: TimeSig) => ((beat - 1) * PPQ * 4) / time.den;
export const tickToBeat = (tick: number, time: TimeSig) =>
  Math.round((1 + (tick * time.den) / (PPQ * 4)) * 1000) / 1000;

/** "am7" → "Am7"; o que não é acorde fica como foi digitado. */
export function tidyChord(text: string): string {
  const up = text
    .replace(/^[a-g]/, (c) => c.toUpperCase())
    .replace(/\/([a-g])(?=[#b♯♭]?$)/, (_, c: string) => `/${c.toUpperCase()}`);
  return isChord(up) ? up : text;
}

/** Cifras do compasso para editar, só os nomes separados por espaço. */
export const chordsAsText = (chords: string | undefined) =>
  sorted(parseChordMarks(chords))
    .map((c) => c.text)
    .join(' ');

const sorted = (marks: readonly ChordMark[]) => [...marks].sort((a, b) => a.beat - b.beat);

/** Pares (i, j) da maior sequência comum entre as cifras antigas e as digitadas. */
function kept(old: string[], now: string[]): Map<number, number> {
  const len = Array.from({ length: old.length + 1 }, () =>
    new Array<number>(now.length + 1).fill(0),
  );
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = now.length - 1; j >= 0; j--)
      len[i]![j] =
        old[i] === now[j] ? len[i + 1]![j + 1]! + 1 : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
  const out = new Map<number, number>();
  for (let i = 0, j = 0; i < old.length && j < now.length;) {
    if (old[i] === now[j]) out.set(j++, i++);
    else if (len[i + 1]![j]! >= len[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/**
 * Lê o que foi digitado num compasso. A primeira cifra entra no começo; as outras, separadas por
 * espaço, se espalham pelo compasso. As que já estavam continuam no tempo em que estavam, e
 * "D@3" escolhe o tempo. `at` é o tempo clicado: vale para a primeira cifra nova, se couber.
 */
export function placeChords(
  text: string,
  current: string | undefined,
  time: TimeSig,
  at?: number,
): string {
  const typed = parseTyped(text);
  const old = sorted(parseChordMarks(current));
  const end = time.num + 1;
  const beats: (number | null)[] = typed.map((t) =>
    t.beat !== null && t.beat < end ? t.beat : null,
  );
  const free = typed.map((t) => (t.beat === null ? t.text : '\0'));
  // mesma quantidade: quem mudou de nome continua no lugar
  if (old.length === typed.length) old.forEach((o, i) => (beats[i] ??= o.beat));
  else
    for (const [j, i] of kept(
      old.map((o) => o.text),
      free,
    ))
      beats[j] = old[i]!.beat;

  const before = (i: number) => beats.slice(0, i).findLast((b) => b !== null) ?? null;
  const after = (i: number) => beats.slice(i + 1).find((b) => b !== null) ?? end;
  if (at !== undefined) {
    const i = beats.indexOf(null);
    if (i >= 0 && at > (before(i) ?? 0) && at < after(i)) beats[i] = at;
  }
  for (let i = beats.indexOf(null); i >= 0; i = beats.indexOf(null)) {
    let run = 1;
    while (i + run < beats.length && beats[i + run] === null) run++;
    const from = before(i);
    const to = after(i + run - 1);
    const exact = Array.from({ length: run }, (_, k) =>
      from === null ? 1 + (k * (to - 1)) / run : from + ((k + 1) * (to - from)) / (run + 1),
    );
    // de preferência em tempos inteiros; apertado, em meios ou quartos, sem repetir lugar
    const places =
      [1, 2, 4]
        .map((g) => exact.map((b) => Math.round(b * g) / g))
        .find((list) => list.every((b, k) => b > (list[k - 1] ?? from ?? 0) && b < to)) ?? exact;
    places.forEach((b, k) => (beats[i + k] = b));
  }
  return formatChordMarks(
    sorted(typed.map((t, i) => ({ text: t.text, beat: Math.round(beats[i]! * 1000) / 1000 }))),
  );
}

function parseTyped(text: string): { text: string; beat: number | null }[] {
  return text
    .split(/\s+/)
    .filter((t) => t && !t.startsWith('@'))
    .map((t) => ({
      text: tidyChord(t.replace(/@.*$/, '')),
      beat: /@\d/.test(t) ? parseChordMarks(t)[0]!.beat : null,
    }));
}

export function removeChord(chords: string | undefined, index: number): string {
  return formatChordMarks(sorted(parseChordMarks(chords)).filter((_, i) => i !== index));
}

/** Leva uma cifra um tempo para o lado, sem passar da vizinha nem sair do compasso. */
export function shiftChord(
  chords: string | undefined,
  index: number,
  by: number,
  time: TimeSig,
): string {
  const marks = sorted(parseChordMarks(chords));
  const mark = marks[index];
  if (!mark) return chords ?? '';
  const beat = mark.beat + by;
  if (beat <= (marks[index - 1]?.beat ?? 0.999) || beat >= (marks[index + 1]?.beat ?? time.num + 1))
    return chords ?? '';
  return formatChordMarks(marks.map((m, i) => (i === index ? { ...m, beat } : m)));
}
