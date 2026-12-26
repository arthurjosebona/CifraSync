/** Toca gravações de voz no relógio de áudio do player, no lugar exato do trecho. */
import type { Clip } from './singing';
import { decodeWav, TAIL } from './voice-audio';

export interface Voice {
  buffer: AudioBuffer;
  /** Quanto o áudio começa antes do trecho. */
  lead: number;
}

export function openVoice(ctx: AudioContext, data: ArrayBuffer, lead: number): Voice {
  const { samples, rate } = decodeWav(data);
  const buffer = ctx.createBuffer(1, Math.max(1, samples.length), rate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = samples[i]! / 32768;
  return { buffer, lead };
}

export interface PlayingVoice {
  setVolume: (v: number) => void;
  stop: () => void;
}

/** `zero`: instante do relógio de áudio em que o trecho começa. */
export function playVoice(
  ctx: AudioContext,
  voice: Voice,
  clips: readonly Clip[],
  zero: number,
  volume: number,
  onEnded?: () => void,
): PlayingVoice {
  const gain = ctx.createGain();
  gain.gain.value = volume;
  gain.connect(ctx.destination);
  const sources = clips.flatMap((c, i) => {
    // a respiração antes da primeira nota e o fim da última também entram
    const early = c.at === 0 && c.offset === 0 ? voice.lead : 0;
    let when = zero + c.at - early;
    let offset = voice.lead + c.offset - early;
    let duration = c.duration + early + (i === clips.length - 1 ? TAIL : 0);
    const missed = Math.max(0, ctx.currentTime + 0.005 - when);
    when += missed;
    offset += missed;
    duration -= missed;
    if (duration <= 0 || offset >= voice.buffer.duration) return [];
    const source = ctx.createBufferSource();
    source.buffer = voice.buffer;
    source.connect(gain);
    source.start(when, offset, duration);
    return [source];
  });
  const last = sources.at(-1);
  if (last) last.onended = () => onEnded?.();
  return {
    setVolume: (v) => gain.gain.setTargetAtTime(v, ctx.currentTime, 0.02),
    stop: () => {
      if (last) last.onended = null;
      for (const s of sources) s.stop();
      gain.disconnect();
    },
  };
}
