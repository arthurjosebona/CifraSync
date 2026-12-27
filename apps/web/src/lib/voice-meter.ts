/**
 * Escuta da voz: mede a altura de um som contínuo. É a única porta para o visor, o treino e o
 * Canto: trocar o método aqui não muda telas nem avaliação. Funções puras, sem navegador.
 *
 * A escuta do instrumento é outra (`pitch.ts` e `FrameAnalyser`).
 */
import { ANALYSIS_RATE, freqToMidi } from './pitch';
import { median } from './singing-eval';

/** Por que não há altura no ponto. */
export type VoiceGap = 'silence' | 'unpitched';

export interface VoicePoint {
  /** Segundos no relógio do áudio, no meio da janela medida. */
  time: number;
  /** Volume (RMS) de 0 a 1. */
  level: number;
  /** Altura em semitons com fração, já sem pontos soltos; null = sem altura clara. */
  pitch: number | null;
  /** Altura medida antes da suavização. */
  heard: number | null;
  gap: VoiceGap | null;
}

export interface VoiceMeter {
  /** Recebe o som em pedaços, na ordem. `time`: instante do fim do pedaço. */
  push(samples: Float32Array, time: number): VoicePoint;
}

const LOWEST_HZ = 60;
const HIGHEST_HZ = 3000;
/** Segundos somados em cada comparação: cerca de 3 períodos da nota mais grave. */
const SPAN = 0.05;
/** Clareza para começar uma nota e, mais baixa, para continuar nela (voz soprosa). */
const START = 0.78;
const KEEP = 0.6;
/** Quanto o primeiro pico precisa ter do maior para ser o período, e não um harmônico. */
const FIRST_PEAK = 0.92;
/** Um salto de oitava duvidoso é segurado no máximo por este tempo. */
const HOLD_OCTAVE = 0.15;
const FLOOR = 0.0005;

/**
 * MPM (McLeod): mede o quanto o som se repete, de 0 a 1. Não usa corte de volume: quem decide é
 * essa clareza. Junta mediana de 3 pontos e confere saltos de oitava com a nota anterior.
 */
class McLeodMeter implements VoiceMeter {
  private readonly step: number;
  private readonly rate: number;
  private readonly sum: number;
  private readonly maxLag: number;
  private readonly minLag: number;
  private readonly window: Float32Array;
  private readonly nsdf: Float32Array;
  private readonly hp: number;
  private acc = 0;
  private count = 0;
  private x1 = 0;
  private y1 = 0;
  private last: { pitch: number; time: number } | null = null;
  private doubtSince: number | null = null;
  private recent: VoicePoint[] = [];

  constructor(sampleRate: number) {
    this.step = Math.max(1, Math.round(sampleRate / ANALYSIS_RATE));
    this.rate = sampleRate / this.step;
    this.sum = Math.round(this.rate * SPAN);
    this.maxLag = Math.ceil(this.rate / LOWEST_HZ) + 1;
    this.minLag = Math.max(2, Math.floor(this.rate / HIGHEST_HZ));
    this.window = new Float32Array(this.sum + this.maxLag);
    this.nsdf = new Float32Array(this.maxLag);
    // tira o zumbido abaixo da voz
    this.hp = 1 / (1 + (2 * Math.PI * 40) / this.rate);
  }

  push(samples: Float32Array, time: number): VoicePoint {
    const fresh: number[] = [];
    let energy = 0;
    for (const s of samples) {
      energy += s * s;
      this.acc += s;
      if (++this.count === this.step) {
        const x = this.acc / this.step;
        this.y1 = this.hp * (this.y1 + x - this.x1);
        this.x1 = x;
        fresh.push(this.y1);
        this.acc = 0;
        this.count = 0;
      }
    }
    this.window.copyWithin(0, fresh.length);
    this.window.set(fresh, this.window.length - fresh.length);
    const level = Math.sqrt(energy / samples.length);
    const center = time - this.window.length / 2 / this.rate;
    const heard = level > FLOOR ? this.measure(center) : null;
    if (heard !== null) this.last = { pitch: heard, time: center };
    const gap = heard !== null ? null : level > FLOOR ? 'unpitched' : 'silence';
    return this.smooth({ time: center, level, heard, pitch: heard, gap });
  }

  private measure(time: number): number | null {
    const { window: x, nsdf, sum, maxLag } = this;
    let e0 = 0;
    for (let i = 0; i < sum; i++) e0 += x[i]! * x[i]!;
    let e1 = e0;
    nsdf[0] = 1;
    for (let lag = 1; lag < maxLag; lag++) {
      const out = x[lag - 1]!;
      const into = x[lag + sum - 1]!;
      e1 += into * into - out * out;
      let r = 0;
      for (let i = 0; i < sum; i++) r += x[i]! * x[i + lag]!;
      nsdf[lag] = e0 + e1 > 1e-12 ? (2 * r) / (e0 + e1) : 0;
    }

    // o maior ponto de cada trecho positivo, depois de a curva sair do zero
    const peaks: number[] = [];
    let lag = 1;
    while (lag < maxLag && nsdf[lag]! > 0) lag++;
    let best = 0;
    for (; lag < maxLag - 1; lag++) {
      if (nsdf[lag]! > 0) {
        if (!best || nsdf[lag]! > nsdf[best]!) best = lag;
      } else if (best) {
        peaks.push(best);
        best = 0;
      }
    }
    // o último trecho pode acabar cortado: só vale se já passou do topo
    if (best && best < maxLag - 2) peaks.push(best);
    const usable = peaks.filter((p) => p >= this.minLag);
    if (!usable.length) return null;
    const top = Math.max(...usable.map((p) => nsdf[p]!));
    const continuing = this.last !== null && time - this.last.time < 0.06;
    if (top < (continuing ? KEEP : START)) {
      this.doubtSince = null;
      return null;
    }
    const chosen = usable.find((p) => nsdf[p]! >= top * FIRST_PEAK)!;
    const pitch = this.refine(chosen);
    if (!continuing) {
      this.doubtSince = null;
      return pitch;
    }

    // salto de oitava: se o período anterior ainda explica o som, é engano da medida
    const jump = Math.abs(pitch - this.last!.pitch);
    if (jump > 11 && jump < 13) {
      const expected = this.rate / (440 * 2 ** ((this.last!.pitch - 69) / 12));
      const near = usable.find((p) => Math.abs(p - expected) <= Math.max(2, expected * 0.04));
      const explains =
        near !== undefined &&
        (pitch > this.last!.pitch ? nsdf[near]! > nsdf[chosen]! + 0.02 : nsdf[near]! > top * 0.8);
      this.doubtSince ??= time;
      if (explains && time - this.doubtSince < HOLD_OCTAVE) return this.refine(near);
    }
    this.doubtSince = null;
    return pitch;
  }

  /** Topo entre amostras; nas notas agudas, usa um pico mais distante, que mede mais fino. */
  private refine(lag: number): number {
    let at = this.vertex(lag);
    for (let times = 2; lag < 60 && at * times < Math.min(150, this.maxLag - 3); times++) {
      let near = Math.round(at * times);
      while (near + 1 < this.maxLag - 1 && this.nsdf[near + 1]! > this.nsdf[near]!) near++;
      while (near > 2 && this.nsdf[near - 1]! > this.nsdf[near]!) near--;
      if (Math.abs(near - at * times) > at * 0.2 || this.nsdf[near]! < this.nsdf[lag]! * 0.9) break;
      at = this.vertex(near) / times;
    }
    return freqToMidi(this.rate / at);
  }

  private vertex(lag: number): number {
    const a = this.nsdf[lag - 1]!;
    const b = this.nsdf[lag]!;
    const c = this.nsdf[lag + 1]!;
    const curve = a - 2 * b + c;
    return lag + (curve ? Math.max(-1, Math.min(1, (a - c) / (2 * curve))) : 0);
  }

  /** Mostra o ponto anterior, já sabendo o seguinte: custa um pedaço (~11 ms) de atraso. */
  private smooth(p: VoicePoint): VoicePoint {
    this.recent.push(p);
    if (this.recent.length > 3) this.recent.shift();
    if (this.recent.length < 3) return { ...p, pitch: null };
    const [a, b, c] = this.recent as [VoicePoint, VoicePoint, VoicePoint];
    if (b.pitch === null) {
      const hole = a.pitch !== null && c.pitch !== null && Math.abs(a.pitch - c.pitch) < 1;
      return hole ? { ...b, pitch: (a.pitch! + c.pitch!) / 2, gap: null } : b;
    }
    // ponto solto no meio do nada é ruído
    if (a.pitch === null && c.pitch === null) return { ...b, pitch: null, gap: 'unpitched' };
    if (a.pitch === null || c.pitch === null) return b;
    return { ...b, pitch: median([a.pitch, b.pitch, c.pitch]) };
  }
}

export const createVoiceMeter = (sampleRate: number): VoiceMeter => new McLeodMeter(sampleRate);
