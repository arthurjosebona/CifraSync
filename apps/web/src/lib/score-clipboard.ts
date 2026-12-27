/**
 * Copiar e colar no editor de partitura, com as cifras junto. Há dois tipos de cópia: compassos
 * inteiros (todas as pautas e vozes) e um trecho de notas de uma voz. Funções puras.
 */
import {
  beatToTick,
  elementsTicks,
  elementTicks,
  formatChordMarks,
  formatVoices,
  measureContexts,
  parseChordMarks,
  parseVoices,
  tickToBeat,
  timeTicks,
  type ChordMark,
  type Score,
  type ScoreElement,
  type ScoreMeasure,
} from '@cifrasync/core';

import {
  copyElements,
  deleteMeasure,
  getElements,
  insertMeasure,
  pasteElements,
  patchMeasure,
  type Caret,
  type EditResult,
  type Line,
  type NotePos,
} from './score-edit';

/** Compassos seguidos, de `from` a `to` (incluindo os dois). */
export interface Bars {
  from: number;
  to: number;
}

interface CopiedBar {
  /** Notas de cada pauta, na ordem das pautas. */
  parts: { id: string; notes: string; lyrics?: string | string[] }[];
  chords?: string;
  /** Marcações do acompanhamento: trecho, virada, ataques. */
  rhythm?: string;
}

export type Clip =
  | { kind: 'bars'; bars: CopiedBar[] }
  | {
      kind: 'notes';
      elements: ScoreElement[];
      /** Cifras com a distância, em ticks, do começo do trecho. */
      chords: { text: string; at: number }[];
      /** Ritmo dos compassos copiados inteiros, com a distância do começo do trecho. */
      rhythm: { text: string; at: number }[];
    };

/** Área de transferência: vale entre músicas, enquanto o app estiver aberto. */
let clipboard: Clip | null = null;
export const readClipboard = () => clipboard;
export const writeClipboard = (clip: Clip) => {
  clipboard = clip;
};

const EPS = 2;

// ---------------------------------------------------------------------------
// Compassos inteiros
// ---------------------------------------------------------------------------

export function copyBars(score: Score, { from, to }: Bars): Clip {
  return {
    kind: 'bars',
    bars: score.measures.slice(from, to + 1).map((m) => ({
      parts: score.parts.map((p) => ({
        id: p.id,
        notes: m.notes[p.id] ?? '',
        ...(m.lyrics?.[p.id] ? { lyrics: m.lyrics[p.id]! } : {}),
      })),
      ...(m.chords ? { chords: m.chords } : {}),
      ...(m.rhythm ? { rhythm: m.rhythm } : {}),
    })),
  };
}

/** Esvazia as pautas; as cifras e o ritmo só saem quando pedido (recortar). */
export function clearBars(score: Score, { from, to }: Bars, all = false): Score {
  let next = score;
  for (let i = from; i <= to; i++)
    next = patchMeasure(next, i, {
      notes: {},
      lyrics: undefined,
      ...(all ? { chords: undefined, rhythm: undefined } : {}),
    });
  return next;
}

/** Aplica uma mudança a todas as notas dos compassos, em todas as pautas e vozes. */
export function changeBars(
  score: Score,
  { from, to }: Bars,
  change: (e: ScoreElement) => ScoreElement,
): Score {
  let next = score;
  for (let i = from; i <= to; i++) {
    const notes = Object.fromEntries(
      Object.entries(next.measures[i]!.notes).map(([part, text]) => [
        part,
        formatVoices(parseVoices(text).voices.map((v) => v.map(change))),
      ]),
    );
    next = patchMeasure(next, i, { notes });
  }
  return next;
}

export function deleteBars(score: Score, { from, to }: Bars): Score {
  let next = score;
  for (let i = to; i >= from; i--) next = deleteMeasure(next, i);
  return next;
}

export const barsAreEmpty = (score: Score, { from, to }: Bars) =>
  score.measures
    .slice(from, to + 1)
    .every((m) =>
      Object.values(m.notes).every((n) =>
        parseVoices(n).voices.every((v) => v.every((e) => !e.pitches.length)),
      ),
    );

export function clearChords(score: Score, { from, to }: Bars): Score {
  let next = score;
  for (let i = from; i <= to; i++) next = patchMeasure(next, i, { chords: undefined });
  return next;
}

/**
 * Cola por cima, a partir do compasso `at`, criando compassos se passar do fim. Compasso copiado
 * sem cifra ou sem ritmo não apaga os do destino, e a letra só entra onde ainda não há.
 */
export function pasteBars(
  score: Score,
  at: number,
  bars: readonly CopiedBar[],
): { score: Score; bars: Bars; error?: string } {
  const range = { from: at, to: at + bars.length - 1 };
  let next = score;
  while (next.measures.length <= range.to) next = insertMeasure(next, next.measures.length - 1);
  const contexts = measureContexts(next);
  const known = bars[0]?.parts.some((p) => score.parts.some((x) => x.id === p.id));
  for (const [i, bar] of bars.entries()) {
    const index = at + i;
    const m = next.measures[index]!;
    const room = timeTicks(contexts[index]!.time);
    const patch: Partial<ScoreMeasure> & { notes: Record<string, string> } = {
      notes: { ...m.notes },
    };
    for (const [k, copied] of bar.parts.entries()) {
      // de outra música: sem pautas em comum, vale a ordem delas
      const part = known ? score.parts.find((p) => p.id === copied.id) : score.parts[k];
      if (!part) continue;
      if (parseVoices(copied.notes).voices.some((v) => elementsTicks(v) > room + EPS))
        return {
          score,
          bars: range,
          error: `O compasso copiado não cabe no compasso ${index + 1}, que é mais curto.`,
        };
      patch.notes[part.id] = copied.notes;
      if (copied.lyrics && !m.lyrics?.[part.id])
        patch.lyrics = { ...m.lyrics, ...patch.lyrics, [part.id]: copied.lyrics };
    }
    if (bar.chords) patch.chords = bar.chords;
    if (bar.rhythm) patch.rhythm = bar.rhythm;
    next = patchMeasure(next, index, patch);
  }
  return { score: next, bars: range };
}

/** Repete os compassos logo depois deles, empurrando o resto. */
export function duplicateBars(score: Score, bars: Bars): { score: Score; bars: Bars } {
  let next = score;
  const size = bars.to - bars.from + 1;
  for (let i = 0; i < size; i++) next = insertMeasure(next, bars.to + i);
  const clip = copyBars(score, bars);
  const r = pasteBars(next, bars.to + 1, clip.kind === 'bars' ? clip.bars : []);
  return { score: r.score, bars: r.bars };
}

// ---------------------------------------------------------------------------
// Trecho de notas
// ---------------------------------------------------------------------------

/** Notas selecionadas, as cifras que caem sobre elas e o ritmo dos compassos inteiros. */
export function copyNotes(score: Score, line: Line, items: readonly NotePos[]): Clip {
  const elements = copyElements(score, line, items);
  const contexts = measureContexts(score);
  const chords: { text: string; at: number }[] = [];
  const rhythm: { text: string; at: number }[] = [];
  let out = 0;
  for (const measure of [...new Set(items.map((p) => p.measure))].sort((a, b) => a - b)) {
    const els = getElements(score, { ...line, measure });
    const chosen = new Set(items.filter((p) => p.measure === measure).map((p) => p.index));
    // a quiáltera é copiada inteira
    const groups = new Set(els.flatMap((e, i) => (e.tuplet && chosen.has(i) ? [e.tuplet.id] : [])));
    const marks = parseChordMarks(score.measures[measure]!.chords);
    const { time } = contexts[measure]!;
    const text = score.measures[measure]!.rhythm;
    if (text && els.every((e, i) => chosen.has(i) || (e.tuplet && groups.has(e.tuplet.id))))
      rhythm.push({ text, at: out });
    let tick = 0;
    els.forEach((e, i) => {
      const length = elementTicks(e);
      if (chosen.has(i) || (e.tuplet && groups.has(e.tuplet.id))) {
        for (const c of marks) {
          const t = beatToTick(c.beat, time);
          if (t >= tick - EPS && t < tick + length - EPS)
            chords.push({ text: c.text, at: out + Math.max(0, t - tick) });
        }
        out += length;
      }
      tick += length;
    });
  }
  return { kind: 'notes', elements, chords, rhythm };
}

/**
 * Cola as notas como `pasteElements` e põe as cifras copiadas nos tempos correspondentes. O ritmo
 * vale para o compasso todo: só entra quando o compasso copiado cai no começo de outro.
 */
export function pasteNotes(
  score: Score,
  caret: Caret,
  clip: Extract<Clip, { kind: 'notes' }>,
  replace: boolean,
): EditResult {
  const r = pasteElements(score, caret, clip.elements, replace);
  if (r.error || !(clip.chords.length || clip.rhythm.length)) return r;
  const total = elementsTicks(clip.elements);
  // o fim do trecho colado é o cursor devolvido: as cifras se contam dali para trás
  const ends = getElements(r.score, r.caret).slice(0, r.caret.index + 1);
  const contexts = measureContexts(r.score);
  const room = (m: number) => {
    const used = elementsTicks(getElements(r.score, { ...caret, measure: m }));
    return r.score.measures[m]!.partial && used ? used : timeTicks(contexts[m]!.time);
  };
  let measure = r.caret.measure;
  let start = elementsTicks(ends) - total;
  while (start < -EPS && measure > 0) start += room(--measure);
  start = Math.max(0, start);

  let next = r.score;
  let from = 0; // quanto do trecho já passou
  for (let m = measure; from < total - EPS && m < next.measures.length; m++) {
    const { time } = contexts[m]!;
    const begin = m === measure ? start : 0;
    const length = Math.min(total - from, room(m) - begin);
    const kept = parseChordMarks(next.measures[m]!.chords).filter((c) => {
      const t = beatToTick(c.beat, time);
      return t < begin - EPS || t >= begin + length - EPS;
    });
    const added = clip.chords
      .filter((c) => c.at >= from - EPS && c.at < from + length - EPS)
      .map((c): ChordMark => ({
        text: c.text,
        beat: tickToBeat(begin + Math.max(0, c.at - from), time),
      }));
    const groove = begin < EPS && clip.rhythm.find((x) => Math.abs(x.at - from) < EPS);
    next = patchMeasure(next, m, {
      ...(groove ? { rhythm: groove.text } : {}),
      chords: formatChordMarks([...kept, ...added].sort((a, b) => a.beat - b.beat)),
    });
    from += length;
  }
  return { score: next, caret: r.caret };
}
