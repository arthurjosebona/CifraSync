/** Apoio do visor contínuo: região mostrada, trecho visível e som recente. Funções puras. */
import type { VoicePoint } from './voice-meter';

/** Índice do primeiro ponto a partir de um instante. */
export function firstFrom(points: readonly VoicePoint[], time: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const between = (points: readonly VoicePoint[], from: number, to: number) =>
  points.slice(firstFrom(points, from), firstFrom(points, to));

/** Menor altura mostrada, em semitons. */
const SPAN = 14;
const MARGIN = 3;

/** Notas à vista: segue a região cantada sem pular a cada nota. */
export class PitchRange {
  low = 45;
  high = 45 + SPAN;
  private target: [number, number] = [this.low, this.high];

  /** `seconds`: tempo desde a última chamada; `Infinity` vai direto. */
  follow(points: readonly VoicePoint[], seconds: number) {
    const p = points.flatMap((x) => (x.pitch === null ? [] : [x.pitch])).sort((a, b) => a - b);
    // meia dúzia de medidas soltas não puxa a tela
    if (p.length >= 8) {
      const min = p[Math.floor(p.length * 0.02)]! - MARGIN;
      const max = p[Math.floor(p.length * 0.98)]! + MARGIN;
      const [low, high] = this.target;
      const spare = Math.max(0, SPAN - (max - min)) / 2;
      const size = max - min + 2 * spare;
      if (min < low + 1 || max > high - 1 || high - low > size + 8)
        this.target = [min - spare, max + spare];
    }
    const step = Math.min(1, seconds * 4);
    this.low += (this.target[0] - this.low) * step;
    this.high += (this.target[1] - this.high) * step;
  }
}

/** Som dos últimos segundos, para ouvir de novo; o mais antigo é descartado. */
export class RecentSound {
  private chunks: { samples: Float32Array; end: number }[] = [];

  constructor(
    private rate: number,
    private seconds: number,
  ) {}

  push(samples: Float32Array, end: number) {
    this.chunks.push({ samples, end });
    if (this.chunks[0]!.end < end - this.seconds - 1)
      this.chunks = this.chunks.filter((c) => c.end >= end - this.seconds);
  }

  cut(from: number, to: number): Float32Array {
    const out = new Float32Array(Math.max(1, Math.round((to - from) * this.rate)));
    for (const { samples, end } of this.chunks) {
      const at = Math.round((end - from) * this.rate) - samples.length;
      if (at + samples.length <= 0 || at >= out.length) continue;
      const skip = Math.max(0, -at);
      out.set(samples.subarray(skip, skip + out.length - Math.max(0, at)), Math.max(0, at));
    }
    return out;
  }
}
