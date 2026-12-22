/** Operações do editor de partitura: funções puras, sempre devolvem uma partitura nova. */
import {
  elementsTicks,
  elementTicks,
  formatVoices,
  measureContexts,
  noteName,
  parseKey,
  parsePitch,
  parseVoices,
  PITCH_LETTERS,
  pitchToStep,
  spellingForKey,
  timeTicks,
  type NoteBase,
  type Pitch,
  type PitchLetter,
  type Score,
  type ScoreElement,
  type ScoreMeasure,
  type ScorePart,
} from '@cifrasync/core';

/** Posição no texto musical. `index` é o elemento selecionado; −1 = antes do primeiro. */
export interface Caret {
  measure: number;
  part: string;
  voice: number;
  index: number;
}

export interface EditResult {
  score: Score;
  caret: Caret;
  /** Preenchido quando nada mudou, com o motivo para mostrar. */
  error?: string;
}

const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

/** Acidente que a armadura dá a uma letra (em G, F → 1). */
export function keyAccidental(keyName: string, letter: PitchLetter): number {
  const key = parseKey(keyName);
  if (!key) return 0;
  const tonic = PITCH_LETTERS.indexOf(key.tonic.name[0] as PitchLetter);
  const i = PITCH_LETTERS.indexOf(letter);
  const degree = (i - tonic + 7) % 7;
  const pc = key.tonic.pc + (key.minor ? MINOR : MAJOR)[degree]!;
  return ((((pc - NATURAL[i]!) % 12) + 18) % 12) - 6;
}

/** Nota da letra digitada na oitava mais próxima da anterior, já com a armadura. */
export function pitchFromLetter(letter: PitchLetter, key: string, near: Pitch | null): Pitch {
  const target = near ? pitchToStep(near) : 4 * 7 + 6;
  const i = PITCH_LETTERS.indexOf(letter);
  const octave = Math.max(0, Math.min(8, Math.round((target - i) / 7)));
  return { letter, acc: keyAccidental(key, letter), octave };
}

export function pitchFromMidi(midi: number, keyName: string): Pitch {
  const key = parseKey(keyName);
  const name = noteName(midi % 12, key ? spellingForKey(key) : 'default');
  return parsePitch(`${name}${Math.floor(midi / 12) - 1}`)!;
}

export function getElements(score: Score, c: Pick<Caret, 'measure' | 'part' | 'voice'>) {
  return parseVoices(score.measures[c.measure]?.notes[c.part]).voices[c.voice] ?? [];
}

export function patchMeasure(score: Score, index: number, patch: Partial<ScoreMeasure>): Score {
  const measures = score.measures.map((m, i) => {
    if (i !== index) return m;
    const next: Record<string, unknown> = { ...m, ...patch };
    for (const [k, v] of Object.entries(next))
      if (v === undefined || v === false || v === '') delete next[k];
    return next as unknown as ScoreMeasure;
  });
  return { ...score, measures };
}

function setElements(
  score: Score,
  c: Pick<Caret, 'measure' | 'part' | 'voice'>,
  elements: ScoreElement[],
): Score {
  const m = score.measures[c.measure]!;
  const { voices } = parseVoices(m.notes[c.part]);
  while (voices.length <= c.voice) voices.push([]);
  voices[c.voice] = elements;
  return patchMeasure(score, c.measure, {
    notes: { ...m.notes, [c.part]: formatVoices(voices) },
  });
}

const capacity = (score: Score, measure: number) =>
  timeTicks(measureContexts(score)[measure]!.time);

const EPS = 2;
const FULL = 'Compasso cheio. Apague uma nota ou use “Editar” para trocar a que está selecionada.';
const NO_FIT = 'Essa figura não cabe no que falta deste compasso. Use uma mais curta.';

function insertMany(score: Score, caret: Caret, items: ScoreElement[]): EditResult {
  const els = getElements(score, caret);
  const used = elementsTicks(els);
  const cap = capacity(score, caret.measure);
  let at = Math.min(caret.index, els.length - 1) + 1;
  if (used + elementsTicks(items) > cap + EPS) {
    if (used < cap - EPS) return { score, caret, error: NO_FIT };
    if (at < els.length) return { score, caret, error: FULL };
    // compasso completo e cursor no fim: continua no próximo (criando, se for o último)
    const next =
      caret.measure + 1 < score.measures.length ? score : insertMeasure(score, caret.measure);
    const nextCaret = { ...caret, measure: caret.measure + 1, index: -1 };
    if (elementsTicks(items) > capacity(next, nextCaret.measure) + EPS)
      return { score, caret, error: NO_FIT };
    const r = insertMany(next, nextCaret, items);
    return r.error ? { score, caret, error: r.error } : r;
  }
  // nunca no meio de uma quiáltera
  while (
    at > 0 &&
    at < els.length &&
    els[at]!.tuplet &&
    els[at]!.tuplet!.id === els[at - 1]!.tuplet?.id
  )
    at++;
  const out = [...els.slice(0, at), ...items, ...els.slice(at)];
  return {
    score: setElements(score, caret, out),
    caret: { ...caret, index: at + items.length - 1 },
  };
}

/** Insere uma nota ou pausa depois do cursor; numa quiáltera, preenche a próxima pausa dela. */
export function insertElement(
  score: Score,
  caret: Caret,
  el: { pitches: Pitch[]; base: NoteBase; dots: number },
): EditResult {
  const els = getElements(score, caret);
  const next = els[caret.index + 1];
  if (next?.tuplet && !next.pitches.length) {
    const index = caret.index + 1;
    return {
      score: setElements(
        score,
        caret,
        els.map((e, i) => (i === index ? { ...e, pitches: el.pitches } : e)),
      ),
      caret: { ...caret, index },
    };
  }
  return insertMany(score, caret, [{ ...el, tie: false }]);
}

/** Insere uma quiáltera vazia (pausas); as próximas notas digitadas a preenchem. */
export function insertTuplet(score: Score, caret: Caret, base: NoteBase, num = 3): EditResult {
  const id = 1 + Math.max(0, ...getElements(score, caret).map((e) => e.tuplet?.id ?? 0));
  const tuplet = { id, num, den: num === 3 ? 2 : 4 };
  const items = Array.from({ length: num }, () => ({
    pitches: [],
    base,
    dots: 0,
    tie: false,
    tuplet,
  }));
  const r = insertMany(score, caret, items);
  return r.error ? r : { ...r, caret: { ...r.caret, index: r.caret.index - num } };
}

export function updateElement(
  score: Score,
  caret: Caret,
  change: (e: ScoreElement) => ScoreElement,
): EditResult {
  const els = getElements(score, caret);
  const current = els[caret.index];
  if (!current) return { score, caret, error: 'Selecione uma nota primeiro.' };
  const next = change(current);
  const grow = elementTicks(next) - elementTicks(current);
  if (grow > 0 && elementsTicks(els) + grow > capacity(score, caret.measure) + EPS)
    return { score, caret, error: NO_FIT };
  return {
    score: setElements(
      score,
      caret,
      els.map((e, i) => (i === caret.index ? next : e)),
    ),
    caret,
  };
}

/** Apaga o elemento selecionado. Dentro de quiáltera vira pausa; toda em pausa, sai inteira. */
export function removeElement(score: Score, caret: Caret): EditResult {
  const els = getElements(score, caret);
  const e = els[caret.index];
  if (!e) return { score, caret: moveCaret(score, caret, -1) };
  if (!e.tuplet)
    return {
      score: setElements(
        score,
        caret,
        els.filter((_, i) => i !== caret.index),
      ),
      caret: { ...caret, index: caret.index - 1 },
    };
  const inGroup = (x: ScoreElement) => x.tuplet?.id === e.tuplet!.id;
  if (els.filter(inGroup).every((x) => !x.pitches.length)) {
    const first = els.findIndex(inGroup);
    return {
      score: setElements(
        score,
        caret,
        els.filter((x) => !inGroup(x)),
      ),
      caret: { ...caret, index: first - 1 },
    };
  }
  return {
    score: setElements(
      score,
      caret,
      els.map((x, i) => (i === caret.index ? { ...x, pitches: [], tie: false } : x)),
    ),
    caret: { ...caret, index: caret.index - 1 },
  };
}

export function moveCaret(score: Score, c: Caret, dir: 1 | -1): Caret {
  const index = c.index + dir;
  if (dir > 0 && index >= getElements(score, c).length) {
    if (c.measure + 1 >= score.measures.length) return c;
    const next = { ...c, measure: c.measure + 1, index: 0 };
    return getElements(score, next).length ? next : { ...next, index: -1 };
  }
  if (dir < 0 && index < 0) {
    if (c.measure === 0) return { ...c, index: -1 };
    const prev = { ...c, measure: c.measure - 1 };
    return { ...prev, index: getElements(score, prev).length - 1 };
  }
  return { ...c, index };
}

// ---------------------------------------------------------------------------
// Compassos e partes
// ---------------------------------------------------------------------------

export function insertMeasure(score: Score, after: number, copy = false): Score {
  const src = score.measures[after];
  const measure: ScoreMeasure =
    copy && src
      ? {
          notes: { ...src.notes },
          ...(src.chords ? { chords: src.chords } : {}),
          ...(src.lyrics ? { lyrics: { ...src.lyrics } } : {}),
        }
      : { notes: {} };
  return {
    ...score,
    measures: [...score.measures.slice(0, after + 1), measure, ...score.measures.slice(after + 1)],
  };
}

/** Remove um compasso; mudanças de fórmula, tom e BPM que ele trazia passam para o seguinte. */
export function deleteMeasure(score: Score, index: number): Score {
  if (score.measures.length < 2) return { ...score, measures: [{ notes: {} }] };
  const { time, key, bpm } = score.measures[index]!;
  const measures = score.measures.filter((_, i) => i !== index);
  const next = measures[index];
  if (next)
    measures[index] = {
      ...(time ? { time } : {}),
      ...(key ? { key } : {}),
      ...(bpm ? { bpm } : {}),
      ...next,
    };
  return { ...score, measures };
}

export function addPart(score: Score, part: Omit<ScorePart, 'id'>): Score {
  let n = score.parts.length + 1;
  while (score.parts.some((p) => p.id === `parte${n}`)) n++;
  return { ...score, parts: [...score.parts, { id: `parte${n}`, ...part }] };
}

export function removePart(score: Score, id: string): Score {
  const drop = <T>(r: Record<string, T>) =>
    Object.fromEntries(Object.entries(r).filter(([k]) => k !== id));
  return {
    ...score,
    parts: score.parts.filter((p) => p.id !== id),
    measures: score.measures.map((m) => {
      const lyrics = m.lyrics && drop(m.lyrics);
      const { lyrics: _l, ...rest } = m;
      return {
        ...rest,
        notes: drop(m.notes),
        ...(lyrics && Object.keys(lyrics).length ? { lyrics } : {}),
      };
    }),
  };
}
