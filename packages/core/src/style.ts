/**
 * Leitor de arquivos de ritmo de teclados Yamaha (.sty, .prs, .sst…): um MIDI com marcadores de
 * trecho ("Main A", "Fill In AA") seguido do bloco CASM, que diz como cada canal acompanha os
 * acordes. Aceita as duas gerações do formato (SFF1 e SFF2).
 */
import { PPQ, type TimeSig } from './score';

/** Som pedido pelo ritmo, na numeração General MIDI (programa de 0 a 127). */
export interface StyleVoice {
  drum: boolean;
  program: number;
  /** Som "MegaVoice": a intensidade e as notas agudas são articulações, não notas. */
  mega?: boolean;
}

export type Ntt =
  'bypass' | 'melody' | 'chord' | 'melodicMinor' | 'harmonicMinor' | 'naturalMinor' | 'dorian';

/** Como as notas de um canal seguem o acorde. */
export interface StyleRule {
  /** true = as notas ficam na mesma região (acordes); false = andam junto com a fundamental. */
  fixed: boolean;
  ntt: Ntt;
  /** Variações que também acompanham a 5ª alterada do acorde. */
  fifth: boolean;
  /** Segue o baixo do acorde (G/B toca si). */
  bass: boolean;
  /** Última fundamental (0–11) que sobe; as seguintes descem uma oitava. */
  highKey: number;
  low: number;
  high: number;
  /** O que fazer com a nota que ainda soa quando o acorde muda. */
  onChange: 'stop' | 'follow' | 'root';
}

export interface StyleNote {
  /** Posição dentro do trecho, em ticks da partitura. */
  tick: number;
  duration: number;
  midi: number;
  velocity: number;
}

export interface StyleControl {
  tick: number;
  /** Número do controle MIDI, ou a variação de altura em semitons. */
  kind: number | 'bend';
  value: number;
}

export interface StyleTrack {
  /** Canal de destino, de 8 a 15: o papel no acompanhamento (ver STYLE_CHANNELS). */
  channel: number;
  name: string;
  voice: StyleVoice;
  /** Acorde em que o trecho foi gravado. */
  sourceRoot: number;
  sourceType: number;
  /** Bit n ligado = toca com a fundamental n (0 = dó). */
  roots: number;
  /** Tipos de acorde (0–33) com que o canal toca. */
  chordTypes: boolean[];
  rule: StyleRule;
  /** Regras próprias para notas abaixo e acima da faixa central (SFF2). */
  zones?: { from: number; to: number; low: StyleRule; high: StyleRule };
  notes: StyleNote[];
  controls: StyleControl[];
}

export interface StyleSection {
  name: string;
  /** Em ticks da partitura; sempre compassos inteiros. */
  length: number;
  tracks: StyleTrack[];
}

export interface Style {
  /** Nome gravado dentro do arquivo. */
  name: string;
  time: TimeSig;
  bpm: number;
  sections: Record<string, StyleSection>;
}

/** Papéis fixos dos canais 9 a 16 de um ritmo. */
export const STYLE_CHANNELS: readonly { channel: number; name: string }[] = [
  { channel: 9, name: 'Bateria' },
  { channel: 8, name: 'Percussão' },
  { channel: 10, name: 'Baixo' },
  { channel: 11, name: 'Acorde 1' },
  { channel: 12, name: 'Acorde 2' },
  { channel: 13, name: 'Base' },
  { channel: 14, name: 'Frase 1' },
  { channel: 15, name: 'Frase 2' },
];

export class StyleError extends Error {}

const SECTION = /^(Main [A-D]|Fill In [A-D]{2}|Intro [A-D]|Ending [A-D])$/;
/** Volume, posição no estéreo, expressão, pedal, modulação, reverberação e chorus. */
const CONTROLS = new Set([1, 7, 10, 11, 64, 91, 93]);
const DEFAULT_TYPES = Array.from({ length: 34 }, () => true);

const NTT2: readonly { ntt: Ntt; fifth: boolean }[] = [
  { ntt: 'bypass', fifth: false },
  { ntt: 'melody', fifth: false },
  { ntt: 'chord', fifth: false },
  { ntt: 'melodicMinor', fifth: false },
  { ntt: 'melodicMinor', fifth: true },
  { ntt: 'harmonicMinor', fifth: false },
  { ntt: 'harmonicMinor', fifth: true },
  { ntt: 'naturalMinor', fifth: false },
  { ntt: 'naturalMinor', fifth: true },
  { ntt: 'dorian', fifth: false },
  { ntt: 'dorian', fifth: true },
];

class Reader {
  constructor(
    readonly data: Uint8Array,
    public pos = 0,
    readonly end = data.length,
  ) {}
  get left() {
    return this.end - this.pos;
  }
  u8(): number {
    if (this.pos >= this.end) throw new StyleError('O arquivo de ritmo está incompleto.');
    return this.data[this.pos++]!;
  }
  u16() {
    return this.u8() * 256 + this.u8();
  }
  u32() {
    return this.u16() * 65536 + this.u16();
  }
  text(n: number): string {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  varlen(): number {
    let v = 0;
    let c: number;
    do {
      c = this.u8();
      v = v * 128 + (c & 127);
    } while (c & 128);
    return v;
  }
  sub(n: number): Reader {
    const r = new Reader(this.data, this.pos, Math.min(this.end, this.pos + n));
    this.pos = r.end;
    return r;
  }
}

interface MidiEvent {
  tick: number;
  channel: number;
  kind: 'on' | 'off' | 'cc' | 'pc' | 'bend';
  a: number;
  b: number;
}

interface RawSection {
  name: string;
  start: number;
  events: MidiEvent[];
}

interface Channel {
  source: number;
  channel: number;
  name: string;
  roots: number;
  chordTypes: boolean[];
  sourceRoot: number;
  sourceType: number;
  rule: StyleRule;
  zones?: StyleTrack['zones'];
}

function readRule(r: Reader, sff1: boolean): StyleRule {
  const ntr = r.u8();
  const raw = r.u8();
  let index = raw & 0x7f;
  let bass = (raw & 0x80) !== 0;
  if (ntr === 2)
    index = 2; // regras de violão: seguem como acorde
  // na primeira geração, 3 é "baixo" e 4 é "menor melódica"
  else if (sff1 && index === 3) {
    bass = true;
    index = 1;
  } else if (sff1 && index === 4) index = 3;
  const highKey = r.u8() % 12;
  const low = r.u8();
  const high = r.u8();
  const rtr = r.u8();
  return {
    fixed: ntr !== 0,
    ...(NTT2[index] ?? NTT2[1]!),
    bass,
    highKey,
    low,
    high: high > low ? high : 127,
    onChange: rtr === 0 ? 'stop' : rtr === 2 || rtr === 4 ? 'root' : 'follow',
  };
}

function readChannel(r: Reader, sff1: boolean): Channel {
  const source = r.u8();
  const name = r
    .text(8)
    .replace(/[^\x20-\x7e]/g, ' ')
    .trim();
  const channel = r.u8();
  r.u8(); // editável no teclado
  const roots = r.u16() & 0xfff;
  const bytes = Array.from({ length: 5 }, () => r.u8());
  const chordTypes = DEFAULT_TYPES.map((_, n) => ((bytes[4 - (n >> 3)]! >> (n & 7)) & 1) === 1);
  const sourceRoot = r.u8() % 12;
  const type = r.u8();
  const base = {
    source,
    name,
    channel,
    roots,
    chordTypes,
    sourceRoot,
    sourceType: type < 34 ? type : 2,
  };
  if (sff1) return { ...base, rule: readRule(r, true) };
  const from = r.u8();
  const to = r.u8();
  const low = readRule(r, false);
  const rule = readRule(r, false);
  const high = readRule(r, false);
  return {
    ...base,
    rule,
    ...(from > 0 || to < 127 ? { zones: { from, to, low, high } } : {}),
  };
}

/** Bloco CASM: regras de cada canal, por trecho. */
function readCasm(r: Reader): Map<string, Map<number, Channel>> {
  const out = new Map<string, Map<number, Channel>>();
  while (r.left >= 8) {
    const id = r.text(4);
    const seg = r.sub(r.u32());
    if (id !== 'CSEG') continue;
    let names: string[] = [];
    const channels = new Map<number, Channel>();
    while (seg.left >= 8) {
      const kind = seg.text(4);
      const body = seg.sub(seg.u32());
      if (kind === 'Sdec')
        names = body
          .text(body.left)
          .split(',')
          .map((s) => s.trim());
      else if (kind === 'Ctab' || kind === 'Ctb2') {
        const c = readChannel(body, kind === 'Ctab');
        channels.set(c.source, c);
      } else if (kind === 'Cntt') {
        // refina a regra de um canal já lido
        const c = channels.get(body.u8());
        const v = body.u8();
        const better = NTT2[v & 0x7f];
        if (c && better) c.rule = { ...c.rule, ...better, bass: (v & 0x80) !== 0 };
      }
    }
    for (const n of names) {
      const all = out.get(n) ?? new Map<number, Channel>();
      for (const [k, c] of channels) all.set(k, c);
      out.set(n, all);
    }
  }
  return out;
}

function readTrack(r: Reader) {
  const sections: RawSection[] = [{ name: '', start: 0, events: [] }];
  let tick = 0;
  let status = 0;
  let name = '';
  let tempo = 0;
  let time: TimeSig | null = null;
  while (r.left > 0) {
    tick += r.varlen();
    let first = r.u8();
    let data: number | null = null;
    if (first < 128) {
      data = first;
      first = status;
    } else if (first < 240) status = first;
    if (first === 0xff) {
      const type = r.u8();
      const body = r.sub(r.varlen());
      if (type === 3 && !name) name = body.text(body.left).trim();
      else if (type === 6) {
        const label = body.text(body.left).trim();
        if (label !== 'SFF1' && label !== 'SFF2')
          sections.push({ name: label, start: tick, events: [] });
      } else if (type === 0x51 && !tempo) tempo = body.u8() * 65536 + body.u16();
      else if (type === 0x58 && !time) time = { num: body.u8(), den: 2 ** body.u8() };
      else if (type === 0x2f) break;
      continue;
    }
    if (first === 0xf0 || first === 0xf7) {
      r.sub(r.varlen());
      continue;
    }
    const type = first >> 4;
    if (type < 8) throw new StyleError('O arquivo de ritmo está danificado.');
    const a = data ?? r.u8();
    const b = type === 12 || type === 13 ? 0 : r.u8();
    const kind =
      type === 9 && b > 0
        ? 'on'
        : type === 8 || type === 9
          ? 'off'
          : type === 11
            ? 'cc'
            : type === 12
              ? 'pc'
              : type === 14
                ? 'bend'
                : null;
    if (kind) sections.at(-1)!.events.push({ tick, channel: first & 15, kind, a, b });
  }
  return { sections, end: tick, name, tempo, time };
}

/** Ajustes de um canal: os do começo do arquivo e os do próprio trecho. */
interface Setup {
  msb: number;
  lsb: number;
  program: number | null;
  controls: Map<number, number>;
}

function setupOf(events: MidiEvent[], channel: number): Setup {
  const s: Setup = { msb: 0, lsb: 0, program: null, controls: new Map() };
  for (const e of events) {
    if (e.channel !== channel) continue;
    if (e.kind === 'cc') {
      if (e.a === 0 && s.program === null) s.msb = e.b;
      else if (e.a === 32 && s.program === null) s.lsb = e.b;
      else if (CONTROLS.has(e.a)) s.controls.set(e.a, e.b);
      // troca de som no meio do trecho é rara: vale a primeira
    } else if (e.kind === 'pc') s.program ??= e.a;
  }
  return s;
}

const GM_DEFAULT: Record<number, number> = { 10: 33, 11: 25, 12: 0, 13: 48, 14: 61, 15: 1 };

/** Sons próprios da Yamaha (banco 8) → o General MIDI mais parecido. */
const PANEL_GUITARS = [24, 25, 25, 27, 27, 30, 26, 29];
function panelProgram(p: number): number {
  if (p < 24) return p < 16 ? PANEL_GUITARS[p % 8]! : p + 16;
  if (p >= 64 && p < 72) return 56;
  if (p >= 72 && p < 80) return 57;
  if (p >= 80 && p < 88) return p === 83 ? 65 : p === 84 ? 64 : 66;
  return p;
}

function voiceOf(s: Setup, channel: number, name: string): StyleVoice {
  const { program, msb, lsb } = s;
  if (program === null)
    return { drum: channel < 10, program: channel < 10 ? 0 : (GM_DEFAULT[channel] ?? 0) };
  if (msb >= 126)
    return { drum: true, program: /brush/i.test(name) ? 40 : msb === 127 ? program : 0 };
  if (msb !== 8) return { drum: false, program };
  const mega = program < 24 && lsb < 32;
  return { drum: false, program: panelProgram(program), ...(mega ? { mega } : {}) };
}

function readSectionTrack(
  c: Channel,
  sec: RawSection,
  length: number,
  scale: number,
  init: MidiEvent[],
): StyleTrack | null {
  const notes: StyleNote[] = [];
  const controls: StyleControl[] = [];
  const open = new Map<number, StyleNote>();
  const at = (tick: number) => Math.round((tick - sec.start) * scale);
  // o ajuste inicial pode vir no canal de origem ou no de destino
  const own = setupOf(init, c.source);
  const start = own.program !== null ? own : setupOf(init, c.channel);
  let range = 2;
  let rpn = -1;
  for (const e of sec.events) {
    if (e.channel !== c.source) continue;
    const tick = at(e.tick);
    if (e.kind === 'on' || e.kind === 'off') {
      const held = open.get(e.a);
      if (held) {
        held.duration = Math.max(1, tick - held.tick);
        open.delete(e.a);
      }
      if (e.kind === 'on' && tick < length) {
        const n = { tick, duration: length - tick, midi: e.a, velocity: e.b };
        notes.push(n);
        open.set(e.a, n);
      }
    } else if (e.kind === 'bend') {
      const semitones = (((e.b * 128 + e.a - 8192) / 8192) * range * 1000) | 0;
      controls.push({ tick, kind: 'bend', value: semitones / 1000 });
    } else if (e.kind === 'cc') {
      if (e.a === 101) rpn = e.b * 128;
      else if (e.a === 100) rpn = (rpn < 0 ? 0 : rpn) + e.b;
      else if (e.a === 6 && rpn === 0) range = Math.max(1, Math.min(24, e.b));
      else if (CONTROLS.has(e.a)) controls.push({ tick, kind: e.a, value: e.b });
    }
  }
  if (!notes.length) return null;
  const local = setupOf(sec.events, c.source);
  const voice = voiceOf(local.program !== null ? local : start, c.channel, c.name);
  // o que veio do começo do arquivo vale desde o tick 0, se o trecho não disser outra coisa
  for (const [kind, value] of start.controls)
    if (!controls.some((x) => x.kind === kind && x.tick === 0))
      controls.push({ tick: 0, kind, value });
  controls.sort((a, b) => a.tick - b.tick);
  const { source: _source, ...rest } = c;
  return { ...rest, voice, notes, controls };
}

const PLAIN: StyleRule = {
  fixed: true,
  ntt: 'bypass',
  fifth: false,
  bass: false,
  highKey: 6,
  low: 0,
  high: 127,
  onChange: 'follow',
};

/** Arquivo sem regras para o canal: bateria toca como está; os outros seguem o acorde. */
function plainChannel(channel: number): Channel {
  const bass = channel === 10;
  return {
    source: channel,
    channel,
    name: '',
    roots: 0xfff,
    chordTypes: DEFAULT_TYPES,
    sourceRoot: 0,
    sourceType: 2,
    rule: channel < 10 ? PLAIN : { ...PLAIN, fixed: !bass, bass, ntt: bass ? 'melody' : 'chord' },
  };
}

export function parseStyle(input: ArrayBuffer | Uint8Array): Style {
  const r = new Reader(input instanceof Uint8Array ? input : new Uint8Array(input));
  if (r.left < 22 || r.text(4) !== 'MThd')
    throw new StyleError('Este arquivo não é um ritmo de teclado Yamaha.');
  const header = r.sub(r.u32());
  header.u16();
  header.u16();
  const division = header.u16();
  if (!division || division >= 0x8000)
    throw new StyleError('Este arquivo usa uma marcação de tempo que o app não lê.');
  if (r.text(4) !== 'MTrk') throw new StyleError('O arquivo de ritmo está danificado.');
  const track = readTrack(r.sub(r.u32()));

  // alguns arquivos têm o bloco CASM um byte fora do lugar: procura por ele
  let casm = new Map<string, Map<number, Channel>>();
  const text = (p: number) => String.fromCharCode(...r.data.subarray(p, p + 4));
  for (let p = Math.max(0, r.pos - 2); p + 8 <= r.data.length; p++)
    if (r.data[p] === 0x43 && text(p) === 'CASM') {
      const c = new Reader(r.data, p + 4);
      casm = readCasm(c.sub(c.u32()));
      break;
    }

  const time = track.time ?? { num: 4, den: 4 };
  const scale = PPQ / division;
  const bar = (PPQ * 4 * time.num) / time.den;
  const init = track.sections.filter((s) => s.name === '' || s.name === 'SInt');
  const initEvents = init.flatMap((s) => s.events);
  const sections: Record<string, StyleSection> = {};
  track.sections.forEach((sec, i) => {
    if (!SECTION.test(sec.name) || sections[sec.name]) return;
    const end = track.sections[i + 1]?.start ?? track.end;
    const bars = Math.max(1, Math.round(((end - sec.start) * scale) / bar));
    const length = bars * bar;
    const channels = new Map(casm.get(sec.name));
    const known = channels.size > 0;
    // sem regras no arquivo inteiro, os canais têm o papel padrão; com elas, só a bateria escapa
    for (let ch = 8; ch < (casm.size && known ? 10 : 16); ch++)
      if (!channels.has(ch)) channels.set(ch, plainChannel(ch));
    const tracks = [...channels.values()]
      .filter((c) => c.channel >= 8 && c.channel < 16)
      .map((c) => readSectionTrack(c, sec, length, scale, initEvents))
      .filter((t): t is StyleTrack => t !== null);
    sections[sec.name] = { name: sec.name, length, tracks };
  });
  if (!Object.keys(sections).some((n) => n.startsWith('Main')))
    throw new StyleError('O arquivo não tem nenhum trecho principal ("Main A").');
  return {
    name: track.name.replace(/[^\x20-\xff]/g, '').trim(),
    time,
    bpm: track.tempo ? Math.round(6e7 / track.tempo) : 100,
    sections,
  };
}
