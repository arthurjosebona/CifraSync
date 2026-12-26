/** Operações do editor de partitura: funções puras, sempre devolvem uma partitura nova. */
import {
  elementsTicks,
  elementTicks,
  formatRhythmMarks,
  formatVoices,
  measureContexts,
  NOTE_BASES,
  noteName,
  parseKey,
  parsePitch,
  parseRhythmMarks,
  parseVoices,
  PITCH_LETTERS,
  pitchToMidi,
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
  type TimeSig,
} from '@cifrasync/core';

import { spellTicks } from './score-rhythm';

/** Posição no texto musical. `index` é o elemento selecionado; −1 = antes do primeiro. */
export interface Caret {
  measure: number;
  part: string;
  voice: number;
  index: number;
}

/** Linha melódica: uma voz de uma pauta. */
export type Line = Pick<Caret, 'part' | 'voice'>;
/** Elemento dentro de uma linha. */
export type NotePos = Pick<Caret, 'measure' | 'index'>;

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

export function setElements(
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
const NO_FIT = 'Essa figura não cabe no que falta deste compasso. Use uma mais curta.';
const NO_FIT_TUPLET = 'Essa figura não cabe no que falta da quiáltera. Use uma mais curta.';

/** Pausas que ocupam a sobra de uma figura consumida em parte. */
function restsFor(pos: number, ticks: number, time: TimeSig): ScoreElement[] {
  const figures = spellTicks(pos, ticks, time, true) ?? [];
  return figures.map((f) => ({ ...f, pitches: [], tie: false }));
}

/** Tira `ticks` do começo dos blocos. Do que só foi alcançado em parte, a sobra vira pausa. */
function consume(
  following: ScoreElement[][],
  ticks: number,
  rests: (left: number) => ScoreElement[],
): ScoreElement[][] {
  let left = ticks;
  let i = 0;
  for (; i < following.length && left > EPS; i++) left -= elementsTicks(following[i]!);
  return [...(left < -EPS ? rests(-left).map((e) => [e]) : []), ...following.slice(i)];
}

/** A nota que esta ligava foi consumida: a ligadura não pode sobrar solta. */
function looseTie(item: ScoreElement, next: ScoreElement | undefined): ScoreElement {
  if (!item.tie || next?.pitches.some((p) => item.pitches.some((q) => samePitch(p, q))))
    return item;
  return { ...item, tie: false };
}
const samePitch = (a: Pitch, b: Pitch) => pitchToMidi(a) === pitchToMidi(b);

/**
 * Põe um bloco (figura ou quiáltera) entre o que vem antes e o que vem depois. Usa primeiro o
 * espaço livre do compasso; se faltar, consome o que vem depois. O que vem antes nunca muda.
 * `null` se o bloco passa do fim do compasso.
 */
function place(
  before: ScoreElement[],
  block: ScoreElement[],
  after: ScoreElement[],
  cap: number,
  time: TimeSig,
): { block: ScoreElement[]; after: ScoreElement[] } | null {
  const end = elementsTicks(before) + elementsTicks(block);
  if (end > cap + EPS) return null;
  const over = end + elementsTicks(after) - cap;
  if (over <= EPS) return { block, after };
  const rest = consume(blocks(after), over, (left) => restsFor(end, left, time)).flat();
  return { block: [...block.slice(0, -1), looseTie(block.at(-1)!, rest[0])], after: rest };
}

function insertMany(score: Score, caret: Caret, items: ScoreElement[]): EditResult {
  const els = getElements(score, caret);
  const cap = capacity(score, caret.measure);
  let at = Math.min(caret.index, els.length - 1) + 1;
  // nunca no meio de uma quiáltera
  while (
    at > 0 &&
    at < els.length &&
    els[at]!.tuplet &&
    els[at]!.tuplet!.id === els[at - 1]!.tuplet?.id
  )
    at++;
  const before = els.slice(0, at);
  if (at === els.length && elementsTicks(before) >= cap - EPS) {
    // compasso completo e cursor no fim: continua no próximo (criando, se for o último)
    const next =
      caret.measure + 1 < score.measures.length ? score : insertMeasure(score, caret.measure);
    const nextCaret = { ...caret, measure: caret.measure + 1, index: -1 };
    if (elementsTicks(items) > capacity(next, nextCaret.measure) + EPS)
      return { score, caret, error: NO_FIT };
    const r = insertMany(next, nextCaret, items);
    return r.error ? { score, caret, error: r.error } : r;
  }
  const { time } = measureContexts(score)[caret.measure]!;
  const placed = place(before, items, els.slice(at), cap, time);
  if (!placed) return { score, caret, error: NO_FIT };
  return {
    score: setElements(score, caret, [...before, ...placed.block, ...placed.after]),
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

/** Duração escrita da quiáltera inteira (em figuras comuns), mesmo que falte algo nela. */
function tupletSpace(els: readonly ScoreElement[], num: number): number {
  const written = els.reduce((n, e) => n + elementTicks({ base: e.base, dots: e.dots }), 0);
  const unit = [...NOTE_BASES]
    .map((base) => elementTicks({ base, dots: 0 }))
    .sort((a, b) => a - b)
    .find((t) => t * num >= written - EPS);
  return Math.max(written, (unit ?? 0) * num);
}

/** Muda figuras dentro da quiáltera: uma maior consome as seguintes dela, nunca as de fora. */
function changeTuplet(
  group: ScoreElement[],
  picked: ReadonlySet<ScoreElement>,
  change: (e: ScoreElement) => ScoreElement,
  time: TimeSig,
): ScoreElement[] | null {
  if (group.every((e) => picked.has(e))) return group.map(change);
  const tuplet = group[0]!.tuplet!;
  const plain = (els: readonly ScoreElement[]) =>
    els.map(({ tuplet: _t, ...e }): ScoreElement => e);
  let out = group;
  for (let i = 0; i < out.length; i++) {
    const current = out[i]!;
    if (!picked.has(current)) continue;
    const next = change(current);
    if (elementTicks(next) <= elementTicks(current)) {
      out = [...out.slice(0, i), next, ...out.slice(i + 1)];
      continue;
    }
    const before = out.slice(0, i);
    const after = out.slice(i + 1);
    const space = tupletSpace(out, tuplet.num);
    const end = elementsTicks(plain([...before, next]));
    if (end > space + EPS) return null;
    // conta em figuras comuns; as que sobram inteiras continuam as mesmas
    let over = end + elementsTicks(plain(after)) - space;
    if (over <= EPS) {
      out = [...before, next, ...after];
      continue;
    }
    let k = 0;
    for (; k < after.length && over > EPS; k++) over -= elementsTicks(plain([after[k]!]));
    const rests = over < -EPS ? restsFor(end, -over, time).map((e) => ({ ...e, tuplet })) : [];
    const rest = [...rests, ...after.slice(k)];
    out = [...before, looseTie(next, rest[0]), ...rest];
  }
  return out;
}

/** Muda as figuras escolhidas de um compasso, da esquerda para a direita. */
function changeFigures(
  els: ScoreElement[],
  picked: ReadonlySet<ScoreElement>,
  change: (e: ScoreElement) => ScoreElement,
  cap: number,
  time: TimeSig,
): ScoreElement[] | string {
  let before: ScoreElement[] = [];
  let queue = blocks(els);
  while (queue.length) {
    const [block, ...rest] = queue as [ScoreElement[], ...ScoreElement[][]];
    queue = rest;
    if (!block.some((e) => picked.has(e))) {
      before = [...before, ...block];
      continue;
    }
    const next = block[0]!.tuplet ? changeTuplet(block, picked, change, time) : block.map(change);
    if (!next) return NO_FIT_TUPLET;
    // só quem cresce consome: compasso importado com notas demais não perde nada à toa
    if (elementsTicks(next) <= elementsTicks(block) + EPS) {
      before = [...before, ...next];
      continue;
    }
    const placed = place(before, next, queue.flat(), cap, time);
    if (!placed) return NO_FIT;
    before = [...before, ...placed.block];
    queue = blocks(placed.after);
  }
  return before;
}

export function updateElement(
  score: Score,
  caret: Caret,
  change: (e: ScoreElement) => ScoreElement,
): EditResult {
  if (!getElements(score, caret)[caret.index])
    return { score, caret, error: 'Selecione uma nota primeiro.' };
  return updateElements(score, caret, [caret], change);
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

// ---------------------------------------------------------------------------
// Seleção de várias notas, copiar e colar
// ---------------------------------------------------------------------------

export const samePos = (a: NotePos, b: NotePos) => a.measure === b.measure && a.index === b.index;
const order = (a: NotePos, b: NotePos) => a.measure - b.measure || a.index - b.index;

/** Todos os elementos entre dois pontos da linha, incluindo os dois. */
export function rangeBetween(score: Score, line: Line, a: NotePos, b: NotePos): NotePos[] {
  const [from, to] = order(a, b) <= 0 ? [a, b] : [b, a];
  const out: NotePos[] = [];
  for (let measure = from.measure; measure <= to.measure; measure++) {
    const count = getElements(score, { ...line, measure }).length;
    const start = measure === from.measure ? Math.max(0, from.index) : 0;
    const end = measure === to.measure ? Math.min(to.index, count - 1) : count - 1;
    for (let index = start; index <= end; index++) out.push({ measure, index });
  }
  return out;
}

/** Troca os elementos de cada compasso que tem algo selecionado. */
function mapSelected(
  score: Score,
  line: Line,
  items: readonly NotePos[],
  change: (els: ScoreElement[], picked: (i: number) => boolean) => ScoreElement[],
): Score {
  let next = score;
  for (const measure of new Set(items.map((p) => p.measure))) {
    const chosen = new Set(items.filter((p) => p.measure === measure).map((p) => p.index));
    const at = { ...line, measure };
    next = setElements(
      next,
      at,
      change(getElements(score, at), (i) => chosen.has(i)),
    );
  }
  return next;
}

/** Muda as figuras selecionadas. A que cresce sem espaço livre consome as que vêm depois dela. */
export function updateElements(
  score: Score,
  caret: Caret,
  items: readonly NotePos[],
  change: (e: ScoreElement) => ScoreElement,
): EditResult {
  if (!items.length) return { score, caret, error: 'Selecione uma nota primeiro.' };
  const contexts = measureContexts(score);
  let next = score;
  for (const measure of new Set(items.map((p) => p.measure))) {
    const at = { ...caret, measure };
    const els = getElements(score, at);
    const picked = new Set(
      items.flatMap((p) => (p.measure === measure && els[p.index] ? [els[p.index]!] : [])),
    );
    const { time } = contexts[measure]!;
    const changed = changeFigures(els, picked, change, timeTicks(time), time);
    if (typeof changed === 'string') return { score, caret, error: changed };
    next = setElements(next, at, changed);
  }
  // o elemento do cursor pode ter sido consumido
  const index = Math.min(caret.index, getElements(next, caret).length - 1);
  return { score: next, caret: { ...caret, index } };
}

/** Apaga fechando o espaço. Quiáltera só sai inteira; em parte, vira pausa. */
export function removeElements(score: Score, caret: Caret, items: readonly NotePos[]): EditResult {
  const first = [...items].sort(order)[0];
  if (!first) return { score, caret };
  const next = mapSelected(score, caret, items, (els, picked) => {
    const whole = (id: number) => els.every((e, i) => e.tuplet?.id !== id || picked(i));
    return els.flatMap((e, i) => {
      if (!picked(i)) return [e];
      return e.tuplet && !whole(e.tuplet.id) ? [{ ...e, pitches: [], tie: false }] : [];
    });
  });
  return { score: next, caret: { ...caret, measure: first.measure, index: first.index - 1 } };
}

/** Troca por pausas, sem tirar o resto do lugar. Se já era tudo pausa, apaga de vez. */
export function silenceElements(score: Score, caret: Caret, items: readonly NotePos[]): EditResult {
  const first = [...items].sort(order)[0];
  if (!first) return { score, caret };
  const sounding = items.some(
    (p) => getElements(score, { ...caret, measure: p.measure })[p.index]?.pitches.length,
  );
  if (!sounding) return removeElements(score, caret, items);
  const next = mapSelected(score, caret, items, (els, picked) =>
    els.map((e, i) => (picked(i) ? { ...e, pitches: [], tie: false } : e)),
  );
  return { score: next, caret: { ...caret, ...first } };
}

/** Notas selecionadas, em sequência. Quiáltera vai inteira, com pausa no que ficou de fora. */
export function copyElements(score: Score, line: Line, items: readonly NotePos[]): ScoreElement[] {
  const out: ScoreElement[] = [];
  const measures = [...new Set(items.map((p) => p.measure))].sort((a, b) => a - b);
  for (const measure of measures) {
    const els = getElements(score, { ...line, measure });
    const chosen = new Set(items.filter((p) => p.measure === measure).map((p) => p.index));
    const groups = new Set(els.flatMap((e, i) => (e.tuplet && chosen.has(i) ? [e.tuplet.id] : [])));
    els.forEach((e, i) => {
      const tuplet = e.tuplet && { ...e.tuplet, id: measure * 1000 + e.tuplet.id };
      if (chosen.has(i)) out.push({ ...e, ...(tuplet ? { tuplet } : {}) });
      else if (tuplet && groups.has(e.tuplet!.id))
        out.push({ ...e, pitches: [], tie: false, tuplet });
    });
  }
  const last = out.at(-1);
  if (last) out[out.length - 1] = { ...last, tie: false };
  return out;
}

/** Junta cada quiáltera num bloco só. */
function blocks(els: readonly ScoreElement[]): ScoreElement[][] {
  const out: ScoreElement[][] = [];
  els.forEach((e, i) => {
    if (e.tuplet && e.tuplet.id === els[i - 1]?.tuplet?.id) out.at(-1)!.push(e);
    else out.push([e]);
  });
  return out;
}

const numberTuplets = (list: ScoreElement[][]) =>
  list.flatMap((b, id) => b.map((e) => (e.tuplet ? { ...e, tuplet: { ...e.tuplet, id } } : e)));

/**
 * Cola por cima, a partir do elemento do cursor (`replace`) ou logo depois dele. O que vem
 * depois do trecho colado não sai do lugar; o que passa da barra continua ligado no próximo.
 */
export function pasteElements(
  score: Score,
  caret: Caret,
  clip: readonly ScoreElement[],
  replace: boolean,
): EditResult {
  if (!clip.length) return { score, caret, error: 'Nada copiado ainda.' };
  const fail = (error: string): EditResult => ({ score, caret, error });
  const start = getElements(score, caret);
  let at = Math.max(0, Math.min(replace ? caret.index : caret.index + 1, start.length));
  const inside = () =>
    at > 0 && start[at]?.tuplet && start[at]!.tuplet!.id === start[at - 1]!.tuplet?.id;
  while (inside()) at += replace ? -1 : 1;

  let next = score;
  let measure = caret.measure;
  let pos = elementsTicks(start.slice(0, at));
  const room = (m: number) => {
    const used = elementsTicks(getElements(next, { ...caret, measure: m }));
    return next.measures[m]!.partial && used ? used : capacity(next, m);
  };
  const writes: { measure: number; from: number; to: number; items: ScoreElement[][] }[] = [];
  const put = (block: ScoreElement[], ticks: number) => {
    let w = writes.at(-1);
    if (w?.measure !== measure) writes.push((w = { measure, from: pos, to: pos, items: [] }));
    w.items.push(block);
    pos += ticks;
    w.to = pos;
  };
  const nextBar = () => {
    if (measure + 1 >= next.measures.length) next = insertMeasure(next, measure);
    measure++;
    pos = 0;
  };

  for (const block of blocks(clip)) {
    let left = elementsTicks(block);
    if (pos >= room(measure) - EPS) nextBar();
    if (pos + left <= room(measure) + EPS) {
      put(block, left);
      continue;
    }
    if (block[0]!.tuplet)
      return fail('A quiáltera copiada não cabe dividida entre dois compassos.');
    const e = block[0]!;
    while (left > EPS) {
      if (pos >= room(measure) - EPS) nextBar();
      const piece = Math.min(left, room(measure) - pos);
      const { time } = measureContexts(next)[measure]!;
      const figures = spellTicks(pos, piece, time, !e.pitches.length);
      if (!figures) return fail(NO_FIT);
      left -= piece;
      figures.forEach((f, i) => {
        const last = left <= EPS && i === figures.length - 1;
        put(
          [{ ...f, pitches: e.pitches, tie: !!e.pitches.length && (!last || e.tie) }],
          elementTicks(f),
        );
      });
    }
  }

  let index = -1;
  for (const w of writes) {
    const line = { ...caret, measure: w.measure };
    const before: ScoreElement[][] = [];
    const after: ScoreElement[][] = [];
    let t = 0;
    for (const b of blocks(getElements(next, line))) {
      const from = t;
      t += elementsTicks(b);
      if (t <= w.from + EPS) before.push(b);
      else if (from >= w.to - EPS) after.push(b);
      else if (t > w.to + EPS) {
        // nota coberta só em parte: a sobra vira pausa
        const { time } = measureContexts(next)[w.measure]!;
        const rests = spellTicks(w.to, t - w.to, time, true);
        if (!rests) return fail(NO_FIT);
        after.push(...rests.map((f) => [{ ...f, pitches: [], tie: false }]));
      }
    }
    next = setElements(next, line, numberTuplets([...before, ...w.items, ...after]));
    index = before.flat().length + w.items.flat().length - 1;
  }
  return { score: next, caret: { ...caret, measure, index } };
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

/** Remove um compasso; mudanças de fórmula, tom, BPM e trecho do ritmo que ele trazia passam para o seguinte. */
export function deleteMeasure(score: Score, index: number): Score {
  if (score.measures.length < 2) return { ...score, measures: [{ notes: {} }] };
  const { time, key, bpm, rhythm } = score.measures[index]!;
  const measures = score.measures.filter((_, i) => i !== index);
  const next = measures[index];
  const { part, slot } = parseRhythmMarks(rhythm);
  const nextMarks = parseRhythmMarks(next?.rhythm);
  if (next)
    measures[index] = {
      ...(time ? { time } : {}),
      ...(key ? { key } : {}),
      ...(bpm ? { bpm } : {}),
      ...next,
      ...((part && !nextMarks.part) || (slot && !nextMarks.slot)
        ? {
            rhythm: formatRhythmMarks({
              ...(slot ? { slot } : {}),
              // o trecho é do ritmo que saía: não passa para outro ritmo
              ...(part && !nextMarks.slot ? { part } : {}),
              ...nextMarks,
            }),
          }
        : {}),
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
