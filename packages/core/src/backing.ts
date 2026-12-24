/**
 * Acompanhamento: junta um ritmo (style.ts), as cifras e as marcações da partitura e devolve as
 * notas prontas para tocar, em ticks da própria partitura. Como a posição é musical e não em
 * segundos, o BPM, a velocidade e a sincronia do playback valem para ele sem nenhum ajuste.
 */
import { parseChord, type Chord } from './chords';
import { parseKey } from './notes';
import { parseRhythmMarks, type RhythmPart } from './rhythm-marks';
import { measureContexts, parseChordMarks, PPQ, timeTicks, type Score } from './score';
import type { Timeline } from './score-timeline';
import type { Style, StyleRule, StyleSection, StyleTrack, StyleVoice } from './style';

export interface BackingLine {
  id: string;
  /** Canal do ritmo (8 a 15): é por ele que o mix liga, desliga e regula o volume. */
  channel: number;
  voice: StyleVoice;
  /** Ritmo a que pertence: 1 = principal, 2 a 9 = os que entram no meio da música. */
  slot: number;
}

export interface BackingNote {
  line: string;
  start: number;
  duration: number;
  midi: number;
  velocity: number;
}

export interface BackingControl {
  line: string;
  start: number;
  /** Número do controle MIDI, ou a variação de altura em semitons. */
  kind: number | 'bend';
  value: number;
}

export interface Backing {
  lines: BackingLine[];
  notes: BackingNote[];
  controls: BackingControl[];
}

export interface BackingOptions {
  /** Trecho usado enquanto a partitura não marcar outro. */
  part?: 'A' | 'B' | 'C' | 'D';
  /** Virada sozinha no compasso antes de cada seção ou troca de trecho. */
  autoFill?: boolean;
  /**
   * Ritmos para os quais a partitura pode trocar ("style2"). `style: null` = falta o arquivo: o
   * trecho fica em silêncio. Número que não está aqui segue no ritmo principal.
   */
  others?: Record<number, { style: Style | null; part?: BackingOptions['part'] }>;
}

// ---------------------------------------------------------------------------
// Acorde → tabela do ritmo
// ---------------------------------------------------------------------------

/** Notas dos 34 tipos de acorde do formato, em semitons: [3ª, 5ª, 7ª (ou 6ª)]. */
const TYPE_TONES: readonly (readonly [number | null, number, number | null])[] = [
  [4, 7, null],
  [4, 7, 9],
  [4, 7, 11],
  [4, 7, 11],
  [4, 7, null],
  [4, 7, 11],
  [4, 7, 9],
  [4, 8, null],
  [3, 7, null],
  [3, 7, 9],
  [3, 7, 10],
  [3, 6, 10],
  [3, 7, null],
  [3, 7, 10],
  [3, 7, 10],
  [3, 7, 11],
  [3, 7, 11],
  [3, 6, null],
  [3, 6, 9],
  [4, 7, 10],
  [5, 7, 10],
  [4, 6, 10],
  [4, 7, 10],
  [4, 7, 10],
  [4, 7, 10],
  [4, 7, 10],
  [4, 7, 10],
  [4, 7, 10],
  [4, 8, 11],
  [4, 8, 10],
  [null, 7, null],
  [null, 7, null],
  [5, 7, null],
  [2, 7, null],
];

/** Tipo de acorde (0–33) da tabela do formato que mais se parece com a cifra. */
export function styleChordType(c: Chord): number {
  const has = (n: number) => c.extensions.includes(n) || c.add.includes(n);
  const alt = (a: Chord['alterations'][number]) => c.alterations.includes(a);
  if (c.quality === 'power') return 31;
  if (c.quality === 'sus2') return 33;
  if (c.quality === 'sus4') return c.seventh ? 20 : 32;
  if (c.quality === 'dim') return c.seventh ? 18 : 17;
  if (c.quality === 'aug') return c.seventh === '7M' ? 28 : c.seventh ? 29 : 7;
  if (c.quality === 'minor') {
    if (alt('b5')) return c.seventh ? 11 : 17;
    if (c.seventh === '7M') return has(9) ? 16 : 15;
    if (c.seventh) return has(11) ? 14 : has(9) ? 13 : 10;
    if (c.sixth) return 9;
    return has(9) ? 12 : 8;
  }
  if (c.seventh === '7M') return alt('#5') ? 28 : alt('#11') || alt('b5') ? 3 : has(9) ? 5 : 2;
  if (c.seventh) {
    if (alt('#5')) return 29;
    if (alt('b5')) return 21;
    if (alt('b9')) return 25;
    if (alt('#9')) return 27;
    if (alt('#11')) return 23;
    if (alt('b13')) return 26;
    if (has(13)) return 24;
    return has(9) ? 22 : 19;
  }
  if (alt('#5')) return 7;
  if (c.sixth) return has(9) ? 6 : 1;
  return has(9) ? 4 : 0;
}

/** Acorde visto pelo acompanhamento. */
interface Harmony {
  root: number;
  bass: number;
  type: number;
  third: number | null;
  fifth: number;
  /** 7ª ou 6ª; null na tríade. */
  seventh: number | null;
  ninth: number;
  eleventh: number;
  thirteenth: number;
  /** 7ª de passagem quando a cifra não tem 7ª. */
  leading: number;
}

/** Notas da escala do tom. */
function scaleOf(key: string): Set<number> {
  const k = parseKey(key);
  const steps = k?.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return new Set(steps.map((s) => (s + (k?.tonic.pc ?? 0)) % 12));
}

function harmonyOf(c: Chord, scale: Set<number>): Harmony {
  const root = c.root.pc;
  const type = styleChordType(c);
  const [third, fifth] = TYPE_TONES[type]!;
  return {
    root,
    bass: (c.bass ?? c.root).pc,
    type,
    third,
    fifth,
    seventh: c.seventh
      ? c.seventh === '7'
        ? 10
        : c.seventh === '7M'
          ? 11
          : 9
      : c.sixth
        ? 9
        : null,
    ninth: c.alterations.includes('b9') ? 1 : c.alterations.includes('#9') ? 3 : 2,
    eleventh: c.alterations.includes('#11') ? 6 : 5,
    // no acorde menor, a 6ª de passagem é a que pertence ao tom (Lá menor em Sol: fá#)
    thirteenth:
      c.alterations.includes('b13') ||
      (third === 3 && !c.sixth && !scale.has((root + 9) % 12) && scale.has((root + 8) % 12))
        ? 8
        : 9,
    leading: third === 3 || !scale.has((root + 11) % 12) ? 10 : 11,
  };
}

const mod12 = (n: number) => ((n % 12) + 12) % 12;
/** Menor caminho de uma altura a outra, de −6 a 5 semitons. */
const nearest = (from: number, to: number) => mod12(to - from + 6) - 6;

function chordTones(h: Harmony): number[] {
  return [0, h.third, h.fifth, h.seventh].filter((x): x is number => x !== null);
}

/** Nota do acorde de origem (em relação à fundamental) → nota equivalente no acorde novo. */
function mapDegree(rel: number, track: StyleTrack, rule: StyleRule, h: Harmony, short: boolean) {
  const [third, fifth, seventh] = TYPE_TONES[track.sourceType]!;
  const strict = rule.ntt === 'chord';
  const stable = () => {
    const tones = chordTones(h);
    return tones.reduce((a, b) => (Math.abs(nearest(rel, b)) < Math.abs(nearest(rel, a)) ? b : a));
  };
  switch (rule.ntt) {
    case 'bypass':
      return rel;
    case 'melodicMinor':
    case 'harmonicMinor':
    case 'naturalMinor':
    case 'dorian': {
      const minor = h.third === 3;
      if (rel === 3 || rel === 4) return minor ? 3 : h.third === null ? rel : h.third;
      if ((rel === 8 || rel === 9) && (rule.ntt === 'harmonicMinor' || rule.ntt === 'naturalMinor'))
        return minor ? 8 : 9;
      if ((rel === 10 || rel === 11) && (rule.ntt === 'naturalMinor' || rule.ntt === 'dorian'))
        return minor || h.seventh === 10 ? 10 : rel;
      if (rel === 7 && rule.fifth) return h.fifth;
      return rel;
    }
  }
  if (rel === 0) return 0;
  if (rel === third) return h.third ?? (strict ? h.fifth : 0);
  if (rel === fifth) return h.fifth;
  if (rel === seventh || (seventh === null && (rel === 10 || rel === 11))) {
    if (h.seventh !== null) return h.seventh;
    // na tríade, a 7ª do ritmo viraria um acorde que não foi cifrado
    return strict || !short ? 12 : h.leading;
  }
  if (strict) return stable();
  if (rel === 1 || rel === 6) return rel; // passagem cromática
  if (rel === 2) return h.third === 2 ? 2 : h.ninth;
  if (rel === 5) return h.eleventh;
  if (rel === 8 || rel === 9) return h.thirteenth;
  return rel;
}

/**
 * Região fixa: as notas do ritmo vão para as notas do acorde novo andando o mínimo possível,
 * sem perder a 3ª e a 7ª.
 */
function voiceLeading(track: StyleTrack, zone: StyleRule, h: Harmony): Map<number, number> {
  const pcs = [...new Set(track.notes.map((n) => mod12(n.midi)))];
  const [third, fifth, seventh] = TYPE_TONES[track.sourceType]!;
  const isTone = (pc: number) => {
    const rel = mod12(pc - track.sourceRoot);
    return rel === 0 || rel === third || rel === fifth || rel === seventh;
  };
  const from = pcs.filter(isTone).slice(0, 4);
  const to = chordTones(h).map((t) => mod12(t + h.root));
  const essential = [h.third, h.seventh]
    .filter((x): x is number => x !== null)
    .map((x) => mod12(x + h.root));
  let best: { cost: number; to: number[] } | null = null;
  const search = (picked: number[], cost: number) => {
    if (best && cost >= best.cost) return;
    if (picked.length === from.length) {
      const missing = essential.filter((e) => !picked.includes(e)).length;
      const total = cost + (from.length > 1 ? missing * 3 : 0);
      if (!best || total < best.cost) best = { cost: total, to: picked };
      return;
    }
    const src = from[picked.length]!;
    for (const t of to) {
      // repetir uma nota só quando o acorde tem menos notas que o ritmo
      const repeated = picked.includes(t) ? (from.length > to.length ? 1 : 6) : 0;
      search([...picked, t], cost + Math.abs(nearest(src, t)) + repeated);
    }
  };
  search([], 0);
  const out = new Map<number, number>();
  from.forEach((pc, i) => out.set(pc, (best as { to: number[] } | null)?.to[i] ?? pc));
  for (const pc of pcs)
    if (!out.has(pc)) {
      const rel = mapDegree(
        mod12(pc - track.sourceRoot),
        track,
        { ...zone, ntt: zone.ntt === 'chord' ? 'chord' : 'melody' },
        h,
        true,
      );
      out.set(pc, mod12(rel + h.root));
    }
  return out;
}

/** Altura de uma nota do ritmo no acorde `h`. */
function transposeNote(
  midi: number,
  duration: number,
  track: StyleTrack,
  h: Harmony,
  leading: () => Map<number, number>,
): number {
  const z = track.zones;
  const rule = !z ? track.rule : midi < z.from ? z.low : midi > z.to ? z.high : track.rule;
  let out: number;
  if (rule.fixed && rule.ntt === 'bypass') out = midi;
  else if (rule.fixed && !rule.bass && track.channel !== 10)
    out = midi + nearest(mod12(midi), leading().get(mod12(midi)) ?? mod12(midi));
  else {
    const rel = mod12(midi - track.sourceRoot);
    const mapped = mapDegree(rel, track, rule, h, duration < PPQ / 2);
    // com baixo na cifra (G/B), a fundamental do ritmo vira o baixo pedido
    const bass = rule.bass || track.channel === 10;
    const target = bass && rel === 0 ? h.bass : mod12(h.root + mapped);
    let shift = mod12(h.root - track.sourceRoot);
    if (h.root > rule.highKey) shift -= 12;
    const base = midi + shift;
    out = base + nearest(mod12(base), target);
    if (rule.fixed) while (out - midi > 6) out -= 12;
  }
  while (out < rule.low) out += 12;
  while (out > rule.high && out - 12 >= rule.low) out -= 12;
  return Math.max(0, Math.min(127, out));
}

// ---------------------------------------------------------------------------
// Partitura → acordes e trechos
// ---------------------------------------------------------------------------

/** Acorde que entra em cada posição; null = sem acorde ("N.C."). */
interface HarmonyAt {
  tick: number;
  harmony: Harmony | null;
}

function harmonies(score: Score, timeline: Timeline): HarmonyAt[] {
  const out: HarmonyAt[] = [];
  const scales = measureContexts(score).map((c) => scaleOf(c.key));
  for (const bar of timeline.bars) {
    const unit = (PPQ * 4) / bar.time.den;
    for (const mark of parseChordMarks(score.measures[bar.measure]!.chords)) {
      const at = Math.round((mark.beat - 1) * unit);
      if (at >= bar.length) continue;
      const chord = parseChord(mark.text);
      const silent = /^n\.?\s*c\.?$/i.test(mark.text);
      // cifra que o app não entende não derruba o acompanhamento: fica no acorde anterior
      if (chord || silent)
        out.push({
          tick: bar.start + at,
          harmony: chord ? harmonyOf(chord, scales[bar.measure]!) : null,
        });
    }
  }
  return out.sort((a, b) => a.tick - b.tick);
}

/** Índice do último item que começou até `tick` (−1 antes do primeiro). */
function lastAt(list: readonly { tick: number }[], tick: number): number {
  let lo = -1;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid]!.tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Pedaço contínuo de um trecho do ritmo sobre a partitura. */
interface Segment {
  slot: number;
  section: StyleSection;
  offset: number;
  start: number;
  length: number;
}

/** Parada do ritmo: silêncio, ataque curto ou acorde sustentado. */
interface Break {
  start: number;
  end: number;
  action: 'stop' | 'hit' | 'hold';
  crash: boolean;
  slot: number;
  section: StyleSection | null;
}

const letterOf = (p: string) => (p.length === 1 ? p : null);

function sectionFor(style: Style, part: RhythmPart): StyleSection | null {
  const pick = (kind: string, wanted: string) => {
    const names = ['A', 'B', 'C', 'D'];
    // o ritmo não tem todas as variações: usa a mais próxima abaixo, depois acima
    const from = names.indexOf(wanted);
    for (const n of [...names.slice(0, from + 1).reverse(), ...names.slice(from + 1)])
      if (style.sections[`${kind} ${n}`]) return style.sections[`${kind} ${n}`]!;
    return null;
  };
  if (part.length === 1) return pick('Main', part);
  const n = ['A', 'B', 'C'][Math.max(0, Number(/\d/.exec(part)?.[0] ?? 1) - 1)]!;
  return pick(part.startsWith('intro') ? 'Intro' : 'Ending', n);
}

function fillFor(style: Style, kind: 'fill' | 'break', to: string): StyleSection | null {
  const s = style.sections;
  const all = Object.keys(s).filter((n) => /^Fill In ([A-D])\1$/.test(n));
  const fill = s[`Fill In ${to}${to}`] ?? s[all.at(-1) ?? ''] ?? null;
  return kind === 'break' ? (s['Fill In BA'] ?? fill) : fill;
}

/** Ritmo de cada compasso escrito. Como a fórmula, vale pela posição na folha, até nas repetições. */
export function rhythmSlots(score: Score): number[] {
  let slot = 1;
  return score.measures.map((m) => (slot = parseRhythmMarks(m.rhythm).slot ?? slot));
}

type Slots = Map<number, { style: Style | null; part: 'A' | 'B' | 'C' | 'D' }>;

function slotsOf(main: Style | null, options: BackingOptions): Slots {
  const out: Slots = new Map([[1, { style: main, part: options.part ?? 'A' }]]);
  for (const [n, o] of Object.entries(options.others ?? {}))
    out.set(Number(n), { style: o.style, part: o.part ?? 'A' });
  return out;
}

function plan(slots: Slots, score: Score, timeline: Timeline, options: BackingOptions) {
  const segments: Segment[] = [];
  const breaks: Break[] = [];
  const crashes: { slot: number; start: number }[] = [];
  const chords = harmonies(score, timeline);
  const bySheet = rhythmSlots(score).map((n) => (slots.has(n) ? n : 1));
  let slot = bySheet[timeline.bars[0]?.measure ?? 0] ?? 1;
  let base = slots.get(slot)!.part;
  let part: RhythmPart = base;
  /** Posição dentro do trecho atual. */
  let pos = 0;
  let count = 0;

  timeline.bars.forEach((bar, i) => {
    const measure = score.measures[bar.measure]!;
    const marks = parseRhythmMarks(measure.rhythm);
    const nominal = timeTicks(bar.time);
    // anacruse: o ritmo entra no compasso cheio
    if (i === 0 && bar.length < nominal && !measure.rhythm) return;
    if (bySheet[bar.measure] !== slot) {
      // ritmo novo: começa do primeiro compasso dele
      slot = bySheet[bar.measure]!;
      base = slots.get(slot)!.part;
      part = base;
      pos = 0;
      count = 0;
    }
    if (marks.part) {
      part = marks.part;
      pos = 0;
      count = 0;
    }
    const { style } = slots.get(slot)!;
    if (!style) return;
    const styleBar = timeTicks(style.time);
    let section = sectionFor(style, part);
    if (letterOf(part) === null && section && pos >= section.length) {
      // a introdução acabou: segue no trecho principal. Depois do final, silêncio
      if (part.startsWith('ending')) return;
      part = base;
      pos = 0;
      count = 0;
      section = sectionFor(style, part);
    }
    const nextBar = timeline.bars[i + 1];
    const next = nextBar && score.measures[nextBar.measure]!;
    const switches = !!nextBar && bySheet[nextBar.measure] !== slot;
    const nextPart = next ? parseRhythmMarks(next.rhythm).part : undefined;
    const current = letterOf(part);
    const auto =
      !!options.autoFill &&
      !!current &&
      !!next &&
      !marks.events.length &&
      (!!next.section ||
        switches ||
        (!!nextPart && nextPart !== part && !nextPart.startsWith('intro')));
    const fillKind = marks.fill ?? (auto ? 'fill' : null);
    const fill =
      fillKind &&
      fillFor(style, fillKind, (!switches && letterOf(nextPart ?? '')) || current || base);

    /** Compassos que se encaixam (2/4 num ritmo 4/4) seguem em frente; os outros recomeçam. */
    const fits = styleBar % nominal === 0 || nominal % styleBar === 0;
    // depois de um compasso incompleto, o cheio volta a começar junto com um compasso do ritmo
    const grid = Math.min(nominal, styleBar);
    if (fits && bar.length >= nominal) pos = Math.ceil(pos / grid) * grid;
    if (fill) {
      const offset = fits && nominal < styleBar ? styleBar - nominal : 0;
      push(segments, slot, fill, offset, bar.start, bar.length, false);
      pos = 0;
      count = 0;
    } else if (section) {
      const loop = letterOf(part) !== null;
      const offset = fits ? pos : (count * styleBar) % section.length;
      push(segments, slot, section, offset, bar.start, bar.length, loop, fits ? 0 : styleBar);
      pos += bar.length;
      count++;
    }

    // pausas, ataques e pratos
    const unit = (PPQ * 4) / bar.time.den;
    const at = (beat: number) => bar.start + Math.round((beat - 1) * unit);
    const end = bar.start + bar.length;
    const events = marks.events.filter((e) => at(e.beat) < end);
    for (const e of events) if (e.action === 'crash') crashes.push({ slot, start: at(e.beat) });
    const cuts = events.filter((e) => e.action !== 'crash');
    cuts.forEach((e, k) => {
      if (e.action === 'go' || e.action === 'crash') return;
      const from = at(e.beat);
      const to = cuts[k + 1] ? at(cuts[k + 1]!.beat) : end;
      const { action, crash } = e;
      addBreak(breaks, chords, { start: from, end: to, action, crash, slot, section });
    });
  });
  return { segments, breaks, crashes, chords };
}

function push(
  out: Segment[],
  slot: number,
  section: StyleSection,
  offset: number,
  start: number,
  length: number,
  loop: boolean,
  wrapAt = 0,
) {
  let done = 0;
  let at = section.length ? offset % section.length : 0;
  if (!loop && offset >= section.length) return;
  while (done < length) {
    // compasso maior que o do ritmo (e que não encaixa): repete o mesmo compasso do ritmo
    const limit = wrapAt ? offset + wrapAt : section.length;
    const n = Math.min(length - done, limit - at);
    if (n <= 0) return;
    const last = out.at(-1);
    if (
      last?.section === section &&
      last.slot === slot &&
      last.start + last.length === start + done &&
      last.offset + last.length === at
    )
      last.length += n;
    else out.push({ slot, section, offset: at, start: start + done, length: n });
    done += n;
    at = wrapAt ? offset : 0;
    if (!loop && !wrapAt && done < length) return;
  }
}

/** Divide a parada nas trocas de acorde; "manter" seguido no mesmo acorde não ataca de novo. */
function addBreak(out: Break[], chords: HarmonyAt[], b: Break) {
  const last = out.at(-1);
  const first = chords[lastAt(chords, b.start)];
  const changed = first && first.tick === b.start && !same(chords, first);
  if (
    b.action === 'hold' &&
    last?.action === 'hold' &&
    last.end === b.start &&
    last.slot === b.slot &&
    !changed &&
    !b.crash
  )
    last.end = b.end;
  else out.push({ ...b });
  if (b.action === 'stop') return;
  for (const c of chords) {
    if (c.tick <= b.start || c.tick >= b.end || same(chords, c)) continue;
    const cur = out.at(-1)!;
    const end = cur.end;
    cur.end = c.tick;
    out.push({ ...cur, start: c.tick, end, crash: false });
  }
}

function same(chords: HarmonyAt[], c: HarmonyAt): boolean {
  const before = chords[chords.indexOf(c) - 1];
  return !!before && JSON.stringify(before.harmony) === JSON.stringify(c.harmony);
}

// ---------------------------------------------------------------------------
// Notas
// ---------------------------------------------------------------------------

const KICK = 36;
const SNARE = 38;
const CRASH = 49;
/** Nota que entra um pouco antes da troca de acorde já é do acorde novo. */
const ANTICIPATION = PPQ / 4;

/** Teclas graves dos kits Yamaha (XG) → as do General MIDI 2; −1 = não tem equivalente. */
const XG_DRUMS: Record<number, number> = {
  13: 86,
  14: 87,
  15: 27,
  16: 28,
  17: 29,
  18: 30,
  19: 37,
  20: 32,
  21: 33,
  22: 34,
  23: 33,
  24: 33,
  25: 38,
  26: -1,
  27: 38,
  28: -1,
  29: 38,
  30: 85,
  31: 38,
  32: 31,
  33: 35,
  34: 38,
};
/** As mesmas teclas no kit de vassourinhas, que tem os toques próprios. */
const XG_BRUSH: Record<number, number> = { ...XG_DRUMS, 26: 40, 27: 39, 28: 40 };

function drumKey(midi: number, program: number): number {
  return (program === 40 ? XG_BRUSH : XG_DRUMS)[midi] ?? (midi < 13 ? -1 : midi);
}

const lineId = (slot: number, channel: number, v: StyleVoice) =>
  `ritmo${slot > 1 ? slot : ''}:${channel}:${v.drum ? 'k' : 'p'}${v.program}${v.mega ? 'm' : ''}`;

/** MegaVoice guarda articulações na intensidade e ruídos de corda nas notas agudas. */
function plainVelocity(velocity: number): number {
  if (velocity <= 20) return 60;
  if (velocity <= 40) return 80;
  if (velocity <= 60) return 100;
  if (velocity <= 75) return 35;
  return velocity <= 90 ? 70 : 90;
}

export function buildBacking(
  style: Style | null,
  score: Score,
  timeline: Timeline,
  options: BackingOptions = {},
): Backing {
  const slots = slotsOf(style, options);
  const { segments, breaks, crashes, chords } = plan(slots, score, timeline, options);
  const lines = new Map<string, BackingLine>();
  const notes: BackingNote[] = [];
  const controls: BackingControl[] = [];
  const lineOf = (slot: number, t: StyleTrack) => {
    const id = lineId(slot, t.channel, t.voice);
    if (!lines.has(id)) lines.set(id, { id, channel: t.channel, voice: t.voice, slot });
    return id;
  };
  const leadings = new Map<string, Map<number, number>>();
  const trackIds = new Map<StyleTrack, number>();
  const pitch = (t: StyleTrack, midi: number, duration: number, h: Harmony) =>
    transposeNote(midi, duration, t, h, () => {
      if (!trackIds.has(t)) trackIds.set(t, trackIds.size);
      const key = `${trackIds.get(t)}|${h.root}|${h.type}|${h.seventh}`;
      let map = leadings.get(key);
      if (!map) leadings.set(key, (map = voiceLeading(t, t.rule, h)));
      return map;
    });
  const plays = (t: StyleTrack, h: Harmony) =>
    ((t.roots >> h.root) & 1) === 1 && (t.chordTypes[h.type] ?? true);
  /** Parada em vigor, ou a próxima, a partir de um instante. */
  const breakAfter = (tick: number) => breaks.find((b) => b.end > tick);

  // ritmos gravados baixos ficam na mesma altura dos outros
  const loudest = new Map(
    [...slots].map(([slot, s]) => [
      slot,
      Math.max(
        1,
        ...Object.values(s.style?.sections ?? {}).flatMap((x) =>
          x.tracks.flatMap((t) => t.controls.filter((c) => c.kind === 7).map((c) => c.value)),
        ),
      ),
    ]),
  );

  for (const seg of segments) {
    const volume = (v: number) => Math.min(127, Math.round((v * 110) / loudest.get(seg.slot)!));
    for (const t of seg.section.tracks) {
      const line = lineOf(seg.slot, t);
      const to = seg.offset + seg.length;
      // cada pedaço começa do zero: nenhum efeito do trecho anterior sobra
      const initial = new Map<number | 'bend', number>([
        ['bend', 0],
        [1, 0],
        [7, volume(100)],
        [10, 64],
        [11, 127],
        [64, 0],
      ]);
      for (const c of t.controls) {
        if (c.tick >= to) break;
        const value = c.kind === 7 ? volume(c.value) : c.value;
        if (c.tick <= seg.offset) initial.set(c.kind, value);
        else controls.push({ line, start: seg.start + c.tick - seg.offset, kind: c.kind, value });
      }
      for (const [kind, value] of initial) controls.push({ line, start: seg.start, kind, value });

      for (const n of t.notes) {
        if (n.tick < seg.offset || n.tick >= to) continue;
        if (t.voice.mega && n.midi >= 96) continue;
        const start = seg.start + n.tick - seg.offset;
        let end = Math.min(start + n.duration, seg.start + seg.length);
        const stop = breakAfter(start);
        if (stop && stop.start <= start) continue;
        if (stop) end = Math.min(end, stop.start);
        const velocity = t.voice.mega ? plainVelocity(n.velocity) : n.velocity;
        const add = (from: number, until: number, midi: number) => {
          if (until > from)
            notes.push({ line, start: from, duration: until - from, midi, velocity });
        };
        if (t.voice.drum) {
          const key = drumKey(n.midi, t.voice.program);
          if (key > 0) add(start, end, key);
          continue;
        }
        let k = lastAt(chords, start);
        const upcoming = chords[k + 1];
        if (upcoming && upcoming.tick - start <= ANTICIPATION && end > upcoming.tick) k++;
        let from = start;
        let last: number | null = null;
        // a nota atravessa trocas de acorde: para, ou continua na altura certa do acorde novo
        for (; from < end; k++) {
          const until = Math.min(end, chords[k + 1]?.tick ?? end);
          const h = chords[k]?.harmony ?? null;
          const midi: number | null =
            h && plays(t, h)
              ? last !== null && t.rule.onChange === 'root'
                ? pitch(t, n.midi - mod12(n.midi - t.sourceRoot), n.duration, h)
                : pitch(t, n.midi, n.duration, h)
              : null;
          if (midi !== null) {
            if (midi === last) notes.at(-1)!.duration += until - from;
            else add(from, until, midi);
          }
          last = midi;
          from = Math.max(from, until);
          if (t.rule.onChange === 'stop') break;
        }
      }
    }
  }

  const drums = (section: StyleSection | null) =>
    section?.tracks.find((t) => t.channel === 9 && t.voice.drum) ??
    section?.tracks.find((t) => t.voice.drum);
  for (const b of breaks) {
    if (b.action === 'stop') continue;
    const length = b.action === 'hold' ? b.end - b.start : Math.min(b.end - b.start, PPQ * 0.4);
    const kit = drums(b.section);
    if (kit) {
      const line = lineOf(b.slot, kit);
      const strike = b.crash ? [KICK, CRASH] : b.action === 'hit' ? [KICK, SNARE] : [KICK];
      for (const midi of strike)
        notes.push({ line, start: b.start, duration: length, midi, velocity: 110 });
    }
    const h = chords[lastAt(chords, b.start)]?.harmony;
    if (!h) continue;
    for (const t of b.section?.tracks ?? []) {
      // frases são melodias: num ataque só soam o baixo e os acordes
      if (t.voice.drum || t.channel > 13 || !plays(t, h)) continue;
      const usable = t.notes.filter((n) => !(t.voice.mega && n.midi >= 96));
      const first = usable[0];
      if (!first) continue;
      const together =
        t.channel === 10
          ? [t.sourceRoot + 12 * Math.round((first.midi - t.sourceRoot) / 12)]
          : usable.filter((n) => n.tick - first.tick < PPQ / 8).map((n) => n.midi);
      const midis = new Set(together.map((m) => pitch(t, m, PPQ, h)));
      for (const midi of midis)
        notes.push({
          line: lineOf(b.slot, t),
          start: b.start,
          duration: length,
          midi,
          velocity: 105,
        });
    }
  }
  for (const { slot, start } of crashes) {
    const kit = drums(sectionFor(slots.get(slot)!.style!, 'A'));
    if (kit)
      notes.push({ line: lineOf(slot, kit), start, duration: PPQ, midi: CRASH, velocity: 110 });
  }

  notes.sort((a, b) => a.start - b.start);
  controls.sort((a, b) => a.start - b.start);
  return { lines: [...lines.values()], notes, controls };
}
