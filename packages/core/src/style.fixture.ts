/** Monta um arquivo de ritmo (SFF1) pequeno em memória, para os testes. */
export interface FixtureNote {
  ch: number;
  at: number;
  dur: number;
  midi: number;
  vel?: number;
}
export interface FixtureChannel {
  src: number;
  dst: number;
  name: string;
  /** Regra de transposição: 0 = pela fundamental, 1 = região fixa. */
  ntr: number;
  /** 0 = como está, 1 = melodia, 2 = acorde, 3 = baixo. */
  ntt: number;
  rtr?: number;
  chordTypes?: number[];
}

const DIV = 480;
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (id: string, body: number[]) => [...ascii(id), ...u32(body.length), ...body];
const varlen = (n: number): number[] =>
  n < 128 ? [n] : [...varlen(n >> 7).map((b) => b | 128), n & 127];

export function buildStyleFile(o: {
  time?: [number, number];
  /** Trechos na ordem, com o tamanho em semínimas e as notas (posições em semínimas). */
  sections: { name: string; beats: number; notes: FixtureNote[] }[];
  channels: FixtureChannel[];
  /** Canal de destino → [banco, programa]. */
  voices?: Record<number, [number, number]>;
}): Uint8Array {
  const [num, den] = o.time ?? [4, 4];
  const events: { t: number; order: number; bytes: number[] }[] = [];
  const meta = (t: number, type: number, body: number[]) =>
    events.push({ t, order: 0, bytes: [0xff, type, body.length, ...body] });
  meta(0, 0x58, [num, Math.log2(den), 24, 8]);
  meta(0, 0x51, [0x07, 0xa1, 0x20]);
  meta(0, 3, ascii('Teste'));
  meta(0, 6, ascii('SFF1'));
  meta(0, 6, ascii('SInt'));
  for (const [ch, [bank, program]] of Object.entries(o.voices ?? {})) {
    events.push({ t: 0, order: 1, bytes: [0xb0 | Number(ch), 0, bank] });
    events.push({ t: 0, order: 1, bytes: [0xc0 | Number(ch), program] });
  }
  let start = num * DIV * (4 / den);
  for (const s of o.sections) {
    meta(start, 6, ascii(s.name));
    for (const n of s.notes) {
      const t = start + n.at * DIV;
      events.push({ t, order: 3, bytes: [0x90 | n.ch, n.midi, n.vel ?? 100] });
      events.push({ t: t + n.dur * DIV, order: 2, bytes: [0x80 | n.ch, n.midi, 0] });
    }
    start += s.beats * DIV;
  }
  meta(start, 0x2f, []);
  const sorted = events.map((e, i) => ({ ...e, i }));
  // a troca de trecho vem depois dos fins de nota e antes dos começos
  const rank = (e: (typeof sorted)[number]) => (e.order === 2 ? -1 : e.order);
  sorted.sort((a, b) => a.t - b.t || rank(a) - rank(b) || a.i - b.i);
  let last = 0;
  const track = sorted.flatMap((e) => {
    const d = varlen(e.t - last);
    last = e.t;
    return [...d, ...e.bytes];
  });
  const ctabs = o.channels.flatMap((c) => {
    let mask = 0n;
    for (const n of c.chordTypes ?? Array.from({ length: 34 }, (_, i) => i))
      mask |= 1n << BigInt(n);
    const bits = [4, 3, 2, 1, 0].map((i) => Number((mask >> BigInt(i * 8)) & 255n));
    return chunk('Ctab', [
      c.src,
      ...ascii(c.name.padEnd(8).slice(0, 8)),
      c.dst,
      0,
      0x0f,
      0xff,
      ...bits,
      0,
      2,
      c.ntr,
      c.ntt,
      6,
      0,
      127,
      c.rtr ?? 1,
      0,
    ]);
  });
  const names = ascii(o.sections.map((s) => s.name).join(','));
  return Uint8Array.from([
    ...chunk('MThd', [0, 0, 0, 1, DIV >> 8, DIV & 255]),
    ...chunk('MTrk', track),
    ...chunk('CASM', chunk('CSEG', [...chunk('Sdec', names), ...ctabs])),
  ]);
}

const drums = (beats: number, midi: number): FixtureNote[] =>
  Array.from({ length: beats }, (_, at) => ({ ch: 9, at, dur: 0.25, midi }));

/** Ritmo 4/4 com bateria, baixo e acordes: cada trecho tem um tambor próprio, para reconhecer. */
export function sampleStyle(): Uint8Array {
  const pitched = (beats: number): FixtureNote[] =>
    Array.from({ length: beats / 2 }, (_, i) => [
      { ch: 10, at: i * 2, dur: 1, midi: i % 2 ? 43 : 36 },
      { ch: 11, at: i * 2, dur: 1.9, midi: 60 },
      { ch: 11, at: i * 2, dur: 1.9, midi: 64 },
      { ch: 11, at: i * 2, dur: 1.9, midi: 67 },
    ]).flat();
  return buildStyleFile({
    voices: { 9: [127, 0], 10: [0, 33], 11: [0, 25] },
    channels: [
      { src: 9, dst: 9, name: 'Drums', ntr: 1, ntt: 0 },
      { src: 10, dst: 10, name: 'Bass', ntr: 0, ntt: 3 },
      { src: 11, dst: 11, name: 'Guitar', ntr: 1, ntt: 2 },
    ],
    sections: [
      { name: 'Main A', beats: 8, notes: [...drums(8, 42), ...pitched(8)] },
      { name: 'Main B', beats: 8, notes: [...drums(8, 51), ...pitched(8)] },
      { name: 'Fill In AA', beats: 4, notes: [...drums(4, 45), ...pitched(4)] },
      { name: 'Fill In BB', beats: 4, notes: [...drums(4, 47), ...pitched(4)] },
      { name: 'Fill In BA', beats: 4, notes: drums(1, 37) },
      { name: 'Intro A', beats: 4, notes: [...drums(4, 39), ...pitched(4)] },
      { name: 'Ending A', beats: 4, notes: [...drums(4, 57), ...pitched(4)] },
    ],
  });
}
