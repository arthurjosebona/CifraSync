/**
 * Ouve uma nota por vez: altura (algoritmo YIN), começo e fim de cada nota, e a afinação
 * própria do instrumento. Funções puras; o microfone fica em `microphone.ts`.
 */

/** Taxa em que a análise trabalha: basta para as notas e pesa pouco no celular. */
export const ANALYSIS_RATE = 24_000;
const WINDOW = 1024;
const MAX_LAG = Math.ceil(ANALYSIS_RATE / 70);
/** Amostras (em ANALYSIS_RATE) de que cada medida precisa: ~57 ms. */
export const FRAME = WINDOW + MAX_LAG;

export const freqToMidi = (f: number) => 69 + 12 * Math.log2(f / 440);

/** Frequência em Hz, ou `null` se não há uma nota clara (silêncio, sopro, ruído). */
export function detectPitch(x: Float32Array, rate = ANALYSIS_RATE): number | null {
  const d = new Float32Array(MAX_LAG);
  let sum = 0;
  for (let lag = 1; lag < MAX_LAG; lag++) {
    let s = 0;
    for (let i = 0; i < WINDOW; i++) {
      const e = x[i]! - x[i + lag]!;
      s += e * e;
    }
    sum += s;
    d[lag] = sum ? (s * lag) / sum : 1;
  }
  // o primeiro vale fundo é o período; os seguintes são oitavas abaixo
  let lag = 5;
  while (lag < MAX_LAG - 1 && d[lag]! >= 0.18) lag++;
  if (lag >= MAX_LAG - 1) return null;
  while (lag + 1 < MAX_LAG - 1 && d[lag + 1]! < d[lag]!) lag++;
  const [a, b, c] = [d[lag - 1]!, d[lag]!, d[lag + 1]!];
  const curve = a - 2 * b + c;
  return rate / (lag + (curve ? (a - c) / (2 * curve) : 0));
}

// ---------------------------------------------------------------------------
// Afinação do instrumento
// ---------------------------------------------------------------------------

/** Nota de referência: a altura medida (em semitons, com fração) e a nota que ela é. */
export interface TuningPoint {
  heard: number;
  midi: number;
}

/** Desconta a desafinação, interpolando entre as notas de referência vizinhas. */
export function tune(heard: number, points: readonly TuningPoint[]): number {
  if (!points.length) return heard;
  const sorted = [...points].sort((a, b) => a.heard - b.heard);
  const off = (p: TuningPoint) => p.heard - p.midi;
  const after = sorted.findIndex((p) => p.heard >= heard);
  if (after < 0) return heard - off(sorted.at(-1)!);
  if (after === 0) return heard - off(sorted[0]!);
  const a = sorted[after - 1]!;
  const b = sorted[after]!;
  const t = (heard - a.heard) / (b.heard - a.heard);
  return heard - (off(a) + t * (off(b) - off(a)));
}

/** Guarda uma referência no lugar da que já havia para a mesma nota ou a mesma altura. */
export function addPoint(points: readonly TuningPoint[], p: TuningPoint): TuningPoint[] {
  return [...points.filter((x) => x.midi !== p.midi && Math.abs(x.heard - p.heard) > 0.5), p].sort(
    (a, b) => a.midi - b.midi,
  );
}

// ---------------------------------------------------------------------------
// Começo e fim das notas
// ---------------------------------------------------------------------------

export interface PitchFrame {
  /** Segundos no relógio do áudio. */
  time: number;
  /** Volume (RMS) de 0 a 1. */
  level: number;
  /** Altura em semitons com fração, já corrigida pela afinação; `null` = sem nota. */
  pitch: number | null;
}

export type NoteEvent = { type: 'on'; midi: number; time: number } | { type: 'off'; time: number };

/** Nota nova só vale depois disto: estalos e o clique do metrônomo são mais curtos. */
const CONFIRM = 0.06;
const RELEASE = 0.05;
/** Distância da nota atual, em semitons, até valer como outra (vibrato e bend curtos). */
const STICKY = 0.65;
/** Quanto o volume precisa saltar para ser a mesma nota tocada de novo. */
const REATTACK = 2.2;

export class NoteTracker {
  private current: number | null = null;
  private since = 0;
  private candidate: { midi: number; time: number } | null = null;
  private quietAt: number | null = null;
  private noise = 0.001;
  private recent: { time: number; level: number }[] = [];

  /** Nota soando agora. */
  get midi() {
    return this.current;
  }

  push(f: PitchFrame): NoteEvent[] {
    const loud = f.level > Math.max(0.003, this.noise * 3);
    const pitch = loud ? f.pitch : null;
    // o ruído de fundo só é medido quando não há nota
    if (f.pitch === null && this.current === null)
      this.noise += (Math.min(f.level, 0.02) - this.noise) * 0.05;

    const events: NoteEvent[] = [];
    this.recent = this.recent.filter((r) => f.time - r.time < 0.08);
    if (pitch === null) {
      this.candidate = null;
      this.recent.push({ time: f.time, level: f.level });
      this.quietAt ??= f.time;
      if (this.current !== null && f.time - this.quietAt >= RELEASE) {
        events.push({ type: 'off', time: this.quietAt });
        this.current = null;
      }
      return events;
    }

    const same = this.current !== null && Math.abs(pitch - this.current) < STICKY;
    const dip = this.recent.reduce<{ time: number; level: number } | null>(
      (a, b) => (!a || b.level <= a.level ? b : a),
      null,
    );
    this.recent.push({ time: f.time, level: f.level });
    if (same) {
      this.candidate = null;
      this.quietAt = null;
      if (dip && f.level > dip.level * REATTACK && dip.time - this.since > 0.09) {
        events.push({ type: 'off', time: dip.time });
        events.push({ type: 'on', midi: this.current!, time: dip.time });
        this.since = dip.time;
        this.recent = [{ time: f.time, level: f.level }];
      }
      return events;
    }

    const midi = Math.round(pitch);
    if (this.candidate?.midi !== midi) this.candidate = { midi, time: f.time };
    if (f.time - this.candidate.time < CONFIRM) return events;
    const start = this.candidate.time;
    if (this.current !== null)
      events.push({ type: 'off', time: Math.min(this.quietAt ?? start, start) });
    events.push({ type: 'on', midi, time: start });
    this.current = midi;
    this.since = start;
    this.candidate = null;
    this.quietAt = null;
    return events;
  }

  reset() {
    this.current = null;
    this.candidate = null;
    this.quietAt = null;
    this.recent = [];
  }
}
