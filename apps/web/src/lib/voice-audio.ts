/**
 * Áudio da voz: junta os pedaços do microfone pelo horário deles, reduz a taxa e grava em WAV,
 * que todo aparelho lê. Os dados do trecho vão dentro do próprio arquivo, para o parceiro
 * importar já alinhado. Funções puras.
 */
import type { VocalLine, VocalPassage } from '@cifrasync/sync';

/** Quanto a gravação começa antes e termina depois do trecho, em segundos. */
export const LEAD = 0.5;
export const TAIL = 0.4;

const toInt16 = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);

export class VoiceRecorder {
  private chunks: Int16Array[] = [];
  private start = 0;
  private count = 0;

  constructor(private rate: number) {}

  /** `time`: instante do fim do pedaço, no relógio de áudio. */
  push(samples: Float32Array, time: number) {
    const from = time - samples.length / this.rate;
    if (!this.count) this.start = from;
    // pedaço perdido: o silêncio no lugar mantém o resto no horário
    const gap = Math.round((from - this.start) * this.rate) - this.count;
    if (gap > this.rate * 0.005) this.add(new Int16Array(gap));
    this.add(Int16Array.from(samples, toInt16));
  }

  private add(chunk: Int16Array) {
    this.chunks.push(chunk);
    this.count += chunk.length;
  }

  /** Som entre dois instantes; o que não foi gravado sai em silêncio. */
  cut(from: number, to: number): Int16Array {
    const out = new Int16Array(Math.max(0, Math.round((to - from) * this.rate)));
    let at = Math.round((this.start - from) * this.rate);
    for (const c of this.chunks) {
      const skip = Math.max(0, -at);
      if (skip < c.length && at < out.length)
        out.set(c.subarray(skip, skip + out.length - Math.max(0, at)), Math.max(0, at));
      at += c.length;
    }
    return out;
  }
}

/** Reduz para perto de 24 kHz (basta para a voz) e sobe o volume de gravações baixas. */
export function compact(samples: Int16Array, rate: number): { samples: Int16Array; rate: number } {
  const step = Math.max(1, Math.floor(rate / 22_050));
  const size = Math.ceil(samples.length / step);
  const out = new Float32Array(size);
  if (step === 1) out.set(samples);
  else {
    // filtro passa-baixas: sem ele, os "s" voltariam como chiado
    const half = 8 * step;
    const taps = Array.from({ length: 2 * half + 1 }, (_, i) => {
      const x = ((i - half) * 0.9) / step;
      const sinc = x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1;
      return sinc * (0.5 + 0.5 * Math.cos((Math.PI * (i - half)) / (half + 1)));
    });
    const sum = taps.reduce((a, b) => a + b, 0);
    for (let n = 0; n < size; n++) {
      let s = 0;
      for (let k = 0; k < taps.length; k++) s += (samples[n * step + k - half] ?? 0) * taps[k]!;
      out[n] = s / sum;
    }
  }
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  const gain = peak ? Math.max(1, Math.min(8, (0.7 * 32767) / peak)) : 1;
  return {
    samples: Int16Array.from(out, (s) => Math.max(-32768, Math.min(32767, Math.round(s * gain)))),
    rate: rate / step,
  };
}

/** Dados que acompanham o arquivo enviado ao parceiro. */
export interface VoiceFileInfo {
  songId: string;
  title: string;
  lineName: string;
  passage: VocalPassage;
  seconds: number;
  lead: number;
}

/** Bloco próprio dentro do WAV: os outros programas o ignoram e tocam o áudio normalmente. */
const INFO_CHUNK = 'cfsy';
const INFO_VERSION = 1;

export function encodeWav(samples: Int16Array, rate: number, info?: VoiceFileInfo): ArrayBuffer {
  const text = info
    ? new TextEncoder().encode(JSON.stringify({ version: INFO_VERSION, ...info }))
    : null;
  const extra = text ? 8 + text.length + (text.length % 2) : 0;
  const out = new ArrayBuffer(44 + extra + samples.length * 2);
  const v = new DataView(out);
  const tag = (at: number, s: string) => {
    for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  tag(0, 'RIFF');
  v.setUint32(4, out.byteLength - 8, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  let at = 36;
  if (text) {
    tag(at, INFO_CHUNK);
    v.setUint32(at + 4, text.length, true);
    new Uint8Array(out, at + 8, text.length).set(text);
    at += extra;
  }
  tag(at, 'data');
  v.setUint32(at + 4, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(at + 8 + i * 2, samples[i]!, true);
  return out;
}

export class VoiceFileError extends Error {}

export function decodeWav(data: ArrayBuffer): {
  samples: Int16Array;
  rate: number;
  info: VoiceFileInfo | null;
} {
  const v = new DataView(data);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(data, at, 4));
  if (data.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE')
    throw new VoiceFileError('Este arquivo não é uma gravação do Canto (.wav).');
  let rate = 0;
  let info: VoiceFileInfo | null = null;
  for (let at = 12; at + 8 <= data.byteLength;) {
    const id = tag(at);
    const size = Math.min(v.getUint32(at + 4, true), data.byteLength - at - 8);
    const body = at + 8;
    if (id === 'fmt ' && size >= 16) {
      const plain = v.getUint16(body, true) === 1 && v.getUint16(body + 2, true) === 1;
      if (!plain || v.getUint16(body + 14, true) !== 16)
        throw new VoiceFileError('O formato deste áudio não é o das gravações do Canto.');
      rate = v.getUint32(body + 4, true);
    } else if (id === INFO_CHUNK) info = readInfo(new Uint8Array(data, body, size));
    else if (id === 'data') {
      if (rate < 8000 || rate > 96_000) break;
      const samples = new Int16Array(size >> 1);
      for (let i = 0; i < samples.length; i++) samples[i] = v.getInt16(body + i * 2, true);
      return { samples, rate, info };
    }
    at = body + size + (size % 2);
  }
  throw new VoiceFileError('O arquivo está incompleto ou estragado.');
}

const isInt = (x: unknown, min: number, max: number): x is number =>
  Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const isText = (x: unknown): x is string => typeof x === 'string' && x.length <= 300;

function readLine(x: unknown): VocalLine | null {
  const l = x as VocalLine | null;
  if (!l || !isText(l.part) || !isInt(l.voice, 0, 20)) return null;
  if (l.pick !== 'top' && l.pick !== 'bottom') return null;
  return { part: l.part, voice: l.voice, pick: l.pick };
}

/** O arquivo vem de fora: só passa o que tem o formato esperado. */
function readInfo(bytes: Uint8Array): VoiceFileInfo | null {
  try {
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as Partial<VoiceFileInfo> & {
      version?: number;
    };
    const p = raw.passage;
    const line = readLine(p?.line);
    if (raw.version !== INFO_VERSION || !p || !line) return null;
    if (!isText(raw.songId) || !isText(raw.title) || !isText(raw.lineName)) return null;
    if (!Array.isArray(p.bars) || !p.bars.length || p.bars.length > 4000) return null;
    if (!p.bars.every((b) => isInt(b?.measure, 0, 4000))) return null;
    if (!isInt(p.semitones, -11, 11) || !isInt(p.octave, -2, 2)) return null;
    if (!(p.bpm >= 20 && p.bpm <= 400) || !(raw.seconds! > 0 && raw.seconds! < 7200)) return null;
    if (!(raw.lead! >= 0 && raw.lead! <= 10)) return null;
    return {
      songId: raw.songId,
      title: raw.title,
      lineName: raw.lineName,
      seconds: raw.seconds!,
      lead: raw.lead!,
      passage: {
        bars: p.bars.map((b) => ({
          measure: b.measure,
          ...(b.lead === true ? { lead: true } : {}),
        })),
        line,
        other: readLine(p.other),
        semitones: p.semitones,
        octave: p.octave,
        bpm: p.bpm,
      },
    };
  } catch {
    return null;
  }
}
