/** Microfone para a voz: grava o som bruto e mede a altura num worker. */
import { openInput, type Microphone } from './microphone';
import { createVoiceMeter, type VoicePoint } from './voice-meter';

export async function openVoiceInput(
  ctx: AudioContext,
  deviceId: string | null,
  onPoint: (p: VoicePoint) => void,
  onEnded: () => void,
  onSamples?: (samples: Float32Array, time: number) => void,
): Promise<Microphone> {
  let worker: Worker | null = null;
  // sem worker (navegador antigo ou falha ao carregar), mede aqui mesmo
  let meter: ReturnType<typeof createVoiceMeter> | null = null;
  const local = () => {
    worker?.terminate();
    worker = null;
    meter ??= createVoiceMeter(ctx.sampleRate);
  };
  try {
    worker = new Worker(new URL('./voice-meter.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<VoicePoint>) => onPoint(e.data);
    worker.onerror = local;
    worker.postMessage({ rate: ctx.sampleRate });
  } catch {
    local();
  }
  // ligação telefônica ou outro app: o navegador pausa o áudio e a escuta pararia calada
  const wake = () => {
    if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume();
  };
  const back = () => document.hidden || wake();
  const release = () => {
    ctx.removeEventListener('statechange', wake);
    document.removeEventListener('visibilitychange', back);
    if (worker) worker.onmessage = worker.onerror = null;
    worker?.terminate();
    worker = null;
  };
  try {
    const mic = await openInput(
      ctx,
      deviceId,
      (samples, time) => {
        onSamples?.(samples, time);
        if (worker) worker.postMessage({ samples, time });
        else if (meter) onPoint(meter.push(samples, time));
      },
      onEnded,
    );
    ctx.addEventListener('statechange', wake);
    document.addEventListener('visibilitychange', back);
    return {
      ...mic,
      close: () => {
        release();
        mic.close();
      },
    };
  } catch (e) {
    release();
    throw e;
  }
}
