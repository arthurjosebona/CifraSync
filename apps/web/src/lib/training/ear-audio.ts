/**
 * Som do treino de escuta. Separado do tocador das partituras, que só conhece notas inteiras: aqui a
 * diferença de poucos cents é a pergunta, e a altura anda dentro da nota.
 */
import type { Curve, EarSound } from './ear';

export type EarTimbre = 'piano' | 'flauta' | 'voz';
export const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const PARTIALS = {
  piano: [1, 0.55, 0.32, 0.2, 0.12, 0.08, 0.05],
  flauta: [1, 0.28, 0.1, 0.04],
};
/** Vogal "a": ressonâncias em Hz, com largura e força. */
const FORMANTS = [
  [700, 4.5, 1],
  [1150, 5, 0.6],
  [2600, 6, 0.28],
] as const;
const RELEASE = 0.12;

function voice(ctx: BaseAudioContext, out: AudioNode, midi: number, t: number, curve?: Curve) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(hertz(curve?.[0]?.[1] ?? midi), t);
  // rampa exponencial em Hz = reta em cents, sem degraus
  curve?.slice(1).forEach(([s, m]) => osc.frequency.exponentialRampToValueAtTime(hertz(m), t + s));
  const through = (type: BiquadFilterType, frequency: number, q: number, level: number) => {
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = level;
    osc.connect(filter).connect(gain).connect(out);
  };
  for (const [f, q, level] of FORMANTS) through('bandpass', f, q, level);
  through('lowpass', hertz(midi) * 1.6, 1, 0.5);
  return [osc];
}

function instrument(
  ctx: BaseAudioContext,
  out: AudioNode,
  midi: number,
  t: number,
  timbre: 'piano' | 'flauta',
) {
  return PARTIALS[timbre].flatMap((level, i) => {
    const frequency = hertz(midi) * (i + 1);
    if (frequency > 9000) return [];
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(frequency, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(level, t);
    if (timbre === 'piano') gain.gain.setTargetAtTime(level * 0.18, t, 0.5 / (1 + i * 0.5));
    osc.connect(gain).connect(out);
    return [osc];
  });
}

/** Agenda os sons a partir de `t0`. `timbre` é o do instrumento; as vozes soam sempre como voz. */
export function schedule(
  ctx: BaseAudioContext,
  out: AudioNode,
  sounds: readonly EarSound[],
  timbre: EarTimbre,
  t0: number,
): OscillatorNode[] {
  return sounds.flatMap((s) => {
    const kind = s.voice ? 'voz' : timbre;
    const t = t0 + s.t;
    const end = t + s.d + RELEASE;
    const gain = ctx.createGain();
    gain.connect(out);
    const level = kind === 'voz' ? 0.16 : 0.2;
    const attack = kind === 'piano' ? 0.008 : 0.05;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.setValueAtTime(level, t + Math.max(attack, s.d - 0.06));
    gain.gain.linearRampToValueAtTime(0, end);
    const oscillators =
      kind === 'voz' ? voice(ctx, gain, s.m, t, s.curve) : instrument(ctx, gain, s.m, t, kind);
    for (const o of oscillators) {
      o.start(t);
      o.stop(end);
    }
    return oscillators;
  });
}

/** Um áudio mudo em laço: com ele, o celular trata a página como música e tenta não a parar. */
function silence(): HTMLAudioElement {
  const seconds = 10;
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + rate * seconds));
  const text = (at: number, s: string) =>
    [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  wav.setUint32(4, 36 + rate * seconds, true);
  text(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate, true);
  wav.setUint16(32, 1, true);
  wav.setUint16(34, 8, true);
  text(36, 'data');
  wav.setUint32(40, rate * seconds, true);
  // em 8 bits, o silêncio é 128
  new Uint8Array(wav.buffer, 44).fill(128);
  const audio = new Audio(URL.createObjectURL(new Blob([wav.buffer], { type: 'audio/wav' })));
  audio.loop = true;
  return audio;
}

export class EarPlayer {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private playing: { gain: GainNode; oscillators: OscillatorNode[] } | null = null;
  private background: HTMLAudioElement | null = null;

  /** Liga o som. O navegador só deixa depois de um toque: chame no toque. */
  async unlock(): Promise<boolean> {
    if (typeof AudioContext === 'undefined') return false;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const limiter = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.connect(limiter).connect(this.ctx.destination);
    }
    const ctx = this.ctx;
    // sem toque, o pedido fica pendente para sempre
    if (ctx.state !== 'running')
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise((done) => setTimeout(done, 600)),
      ]);
    return ctx.state === 'running';
  }

  /** Toca e devolve quantos segundos dura. */
  play(sounds: readonly EarSound[], timbre: EarTimbre, volume: number): number {
    this.stop();
    void this.unlock();
    const length = Math.max(...sounds.map((s) => s.t + s.d)) + 0.2;
    const ctx = this.ctx;
    if (!ctx) return length;
    this.master.gain.value = volume / 100;
    const gain = ctx.createGain();
    gain.connect(this.master);
    const oscillators = schedule(ctx, gain, sounds, timbre, ctx.currentTime + 0.08);
    this.playing = { gain, oscillators };
    return length;
  }

  stop() {
    if (!this.playing || !this.ctx) return;
    const { gain, oscillators } = this.playing;
    this.playing = null;
    const now = this.ctx.currentTime;
    // some em 20 ms, sem estalo
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.02);
    for (const o of oscillators) o.stop(now + 0.03);
  }

  /** Tenta seguir tocando com a tela apagada. */
  keepAlive(on: boolean) {
    if (on) {
      this.background ??= silence();
      void this.background.play().catch(() => undefined);
      if ('mediaSession' in navigator)
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Treino de escuta',
          artist: 'CifraSync',
        });
    } else if (this.background) {
      this.background.pause();
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    }
  }

  /** Saiu da tela: para tudo e solta o áudio do aparelho. */
  rest() {
    this.stop();
    this.keepAlive(false);
    void this.ctx?.suspend().catch(() => undefined);
  }
}

/** Um só: o toque que abre o treino já liga o som da tela seguinte. */
export const earPlayer = new EarPlayer();

export const canSpeak = () => typeof speechSynthesis !== 'undefined';
export function speak(text: string, volume: number) {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  u.volume = Math.min(1, volume / 70);
  speechSynthesis.speak(u);
}
export const hush = () => {
  if (canSpeak()) speechSynthesis.cancel();
};
