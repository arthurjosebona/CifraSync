/**
 * Sons simples do próprio app para o acompanhamento: tocam enquanto não há um arquivo SoundFont
 * (ou enquanto ele carrega). A ideia é dar para estudar e conferir, não substituir o arquivo.
 */
import type { ScoreInstrument } from '@cifrasync/core';

/** Som do app mais parecido com um programa General MIDI. */
export function fallbackInstrument(program: number): ScoreInstrument {
  if (program < 16) return 'piano';
  if (program < 24) return 'organ';
  if (program < 32) return 'guitar';
  if (program < 40) return 'bass';
  if (program < 64 || (program >= 88 && program < 104)) return 'strings';
  if (program < 80) return 'flute';
  return 'organ';
}

interface Hit {
  /** Parte com altura: frequência inicial e final, duração e volume. */
  tone?: [from: number, to: number, seconds: number, level: number];
  /** Parte de ruído: filtro, frequência, duração e volume. */
  noise?: [type: BiquadFilterType, hz: number, seconds: number, level: number];
}

function hitOf(midi: number): Hit | null {
  if (midi === 35 || midi === 36) return { tone: [140, 45, 0.28, 1] };
  if (midi === 37 || midi === 31)
    return { tone: [900, 700, 0.03, 0.25], noise: ['bandpass', 2500, 0.04, 0.4] };
  if (midi === 39) return { noise: ['bandpass', 1500, 0.14, 0.7] };
  if ((midi >= 38 && midi <= 40) || midi === 34)
    return { tone: [220, 170, 0.12, 0.35], noise: ['highpass', 1500, 0.18, 0.6] };
  if (midi === 42 || midi === 44) return { noise: ['highpass', 7500, 0.05, 0.35] };
  if (midi === 46) return { noise: ['highpass', 7000, 0.32, 0.35] };
  if ([49, 52, 55, 57].includes(midi)) return { noise: ['highpass', 4500, 1.3, 0.45] };
  if ([51, 53, 59].includes(midi))
    return { tone: [3200, 3200, 0.25, 0.04], noise: ['highpass', 8000, 0.3, 0.16] };
  if (midi >= 41 && midi <= 50)
    return { tone: [60 + (midi - 41) * 14, 50 + (midi - 41) * 11, 0.3, 0.8] };
  // tambores de mão, dos agudos aos graves
  if (midi >= 60 && midi <= 66) {
    const hz = [420, 300, 340, 260, 190, 360, 260][midi - 60]!;
    return { tone: [hz * 1.15, hz, 0.16, 0.6] };
  }
  if (midi === 54 || midi === 69 || midi === 70 || midi === 82 || midi === 83)
    return { noise: ['highpass', 6000, 0.07, 0.3] };
  if (midi === 56 || midi === 67 || midi === 68)
    return { tone: [midi === 56 ? 560 : 880, 540, 0.12, 0.2] };
  if (midi >= 75 && midi <= 77) return { tone: [2200 - (midi - 75) * 500, 1200, 0.05, 0.35] };
  if (midi === 80 || midi === 81) return { tone: [4200, 4200, midi === 81 ? 0.7 : 0.1, 0.12] };
  if (midi === 86 || midi === 87) return { tone: [95, 70, midi === 87 ? 0.5 : 0.15, 0.9] };
  if (midi >= 25 && midi <= 30) return { noise: ['highpass', 3000, 0.12, 0.2] };
  return null;
}

let noise: AudioBuffer | null = null;
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (noise?.sampleRate === ctx.sampleRate) return noise;
  noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** Agenda uma batida; null para as teclas que o app não imita. */
export function drumHit(
  ctx: BaseAudioContext,
  midi: number,
  start: number,
  level: number,
  out: AudioNode,
): { gain: GainNode; oscillators: AudioScheduledSourceNode[] } | null {
  const hit = hitOf(midi);
  if (!hit) return null;
  const gain = ctx.createGain();
  gain.gain.value = level * 0.5;
  gain.connect(out);
  const sources: { node: AudioScheduledSourceNode; end: number }[] = [];
  const decay = (seconds: number, peak: number) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    g.connect(gain);
    return g;
  };
  if (hit.tone) {
    const [from, to, seconds, peak] = hit.tone;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.6);
    osc.connect(decay(seconds, peak));
    sources.push({ node: osc, end: start + seconds });
  }
  if (hit.noise) {
    const [type, hz, seconds, peak] = hit.noise;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    src.connect(filter).connect(decay(seconds, peak));
    sources.push({ node: src, end: start + seconds });
  }
  for (const s of sources) {
    s.node.start(start);
    s.node.stop(s.end);
  }
  // o que dura mais primeiro: é ele que avisa quando a batida acabou
  sources.sort((a, b) => b.end - a.end);
  return { gain, oscillators: sources.map((s) => s.node) };
}
