/** Mede a voz fora da linha que desenha a tela. */
import { createVoiceMeter, type VoiceMeter } from './voice-meter';

let meter: VoiceMeter | null = null;

self.onmessage = (e: MessageEvent<{ rate: number } | { samples: Float32Array; time: number }>) => {
  if ('rate' in e.data) meter = createVoiceMeter(e.data.rate);
  else self.postMessage(meter!.push(e.data.samples, e.data.time));
};
