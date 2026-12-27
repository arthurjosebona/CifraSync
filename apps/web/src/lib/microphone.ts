/** Entrada de som (microfone, cabo ou interface) analisada em pedaços com horário exato. */
import { ANALYSIS_RATE, detectPitch, FRAME, freqToMidi } from './pitch';

/**
 * Roda na linha de áudio: a tela pode travar um instante ao desenhar a partitura sem que se
 * perca som nem o horário dele.
 */
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(512); this.n = 0; }
  process([input]) {
    const size = input[0] ? input[0].length : 128;
    for (let i = 0; i < size; i++) {
      let s = 0;
      for (const ch of input) s += ch[i];
      this.buf[this.n++] = input.length ? s / input.length : 0;
      if (this.n === this.buf.length) {
        this.port.postMessage({ samples: this.buf, time: currentTime + (i + 1) / sampleRate });
        this.buf = new Float32Array(512);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('cifrasync-tap', Tap);
`;
const ready = new WeakMap<AudioContext, Promise<void>>();

function loadWorklet(ctx: AudioContext): Promise<void> {
  let p = ready.get(ctx);
  if (!p) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    p = ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    ready.set(ctx, p);
  }
  return p;
}

export interface HeardFrame {
  time: number;
  level: number;
  /** Altura medida em semitons (com fração), sem correção de afinação. */
  heard: number | null;
}

/** Junta os pedaços que chegam, reduz a taxa e mede a altura de cada um. */
export class FrameAnalyser {
  private readonly step: number;
  private readonly rate: number;
  private readonly window = new Float32Array(FRAME);
  private acc = 0;
  private count = 0;

  constructor(sampleRate: number) {
    this.step = Math.max(1, Math.round(sampleRate / ANALYSIS_RATE));
    this.rate = sampleRate / this.step;
  }

  /** `time`: instante do fim do pedaço. */
  push(samples: Float32Array, time: number): HeardFrame {
    const fresh: number[] = [];
    let energy = 0;
    for (const s of samples) {
      energy += s * s;
      this.acc += s;
      if (++this.count === this.step) {
        fresh.push(this.acc / this.step);
        this.acc = 0;
        this.count = 0;
      }
    }
    this.window.copyWithin(0, fresh.length);
    this.window.set(fresh, FRAME - fresh.length);
    const level = Math.sqrt(energy / samples.length);
    const freq = level > 0.002 ? detectPitch(this.window, this.rate) : null;
    // a medida vale para o meio da janela analisada
    return { time: time - FRAME / 2 / this.rate, level, heard: freq && freqToMidi(freq) };
  }
}

export interface Microphone {
  /** Atraso da entrada em segundos, quando o aparelho informa. */
  latency: number;
  deviceId: string | undefined;
  close: () => void;
}

/** Entradas de som; os nomes só aparecem depois de a pessoa permitir o microfone. */
export async function listInputs(): Promise<{ id: string; label: string }[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === 'audioinput' && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Entrada ${i + 1}` }));
}

/** Microfone para o instrumento: cada pedaço já sai com a altura medida. */
export function openMicrophone(
  ctx: AudioContext,
  deviceId: string | null,
  onFrame: (f: HeardFrame) => void,
  onEnded: () => void,
): Promise<Microphone> {
  const analyser = new FrameAnalyser(ctx.sampleRate);
  return openInput(
    ctx,
    deviceId,
    (samples, time) => onFrame(analyser.push(samples, time)),
    onEnded,
  );
}

/** Abre a entrada e entrega o som bruto; `time` é o instante do fim do pedaço. */
export async function openInput(
  ctx: AudioContext,
  deviceId: string | null,
  onSamples: (samples: Float32Array, time: number) => void,
  onEnded: () => void,
): Promise<Microphone> {
  if (!navigator.mediaDevices?.getUserMedia || !ctx.audioWorklet)
    throw new DOMException('Sem acesso a entradas de som', 'NotSupportedError');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
      // tratamentos feitos para voz: cortam e deformam o som de um instrumento
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const track = stream.getAudioTracks()[0]!;
  try {
    await loadWorklet(ctx);
    await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const tap = new AudioWorkletNode(ctx, 'cifrasync-tap');
    const mute = ctx.createGain();
    mute.gain.value = 0;
    // sem ligação com a saída, alguns navegadores não processam o nó
    source.connect(tap).connect(mute).connect(ctx.destination);
    tap.port.onmessage = (e: MessageEvent<{ samples: Float32Array; time: number }>) =>
      onSamples(e.data.samples, e.data.time);
    track.onended = onEnded;
    const settings = track.getSettings() as MediaTrackSettings & { latency?: number };
    return {
      latency: settings.latency ?? 0,
      deviceId: settings.deviceId,
      close: () => {
        tap.port.onmessage = null;
        track.onended = null;
        source.disconnect();
        tap.disconnect();
        mute.disconnect();
        track.stop();
      },
    };
  } catch (e) {
    track.stop();
    throw e;
  }
}

export function microphoneError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'O microfone está bloqueado. Libere o acesso nas permissões do site ou do app e tente de novo.';
  if (name === 'NotFoundError') return 'Nenhum microfone ou entrada de som foi encontrado.';
  if (name === 'NotReadableError') return 'Outro programa está usando esta entrada de som.';
  if (name === 'NotSupportedError')
    return 'Este aparelho não permite ouvir o instrumento pelo app.';
  return 'Não foi possível abrir a entrada de som.';
}
