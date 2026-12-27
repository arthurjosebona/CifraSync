/** Sons com altura conhecida para os testes: voz, sopro, "s" e silêncio. */
export const RATE = 48_000;

/** Um pedaço do som: voz numa altura (ou deslizando), sopro ou silêncio. */
export interface Trecho {
  s: number;
  midi?: number;
  ate?: number;
  /** Volume (RMS). */
  rms?: number;
  tipo?: 'voz' | 'sopro' | 'esse' | 'silencio';
  vibrato?: number;
  /** Ar misturado na voz, em relação ao volume dela. */
  ar?: number;
  harmonicos?: number[];
}

const VOZ = [1, 0.8, 0.6, 0.45, 0.3, 0.2, 0.12, 0.08];

export function som(trechos: Trecho[], rate = RATE, fundo = 0.0004): Float32Array {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1) * 1.73;
  const out = new Float32Array(Math.round(trechos.reduce((a, t) => a + t.s, 0) * rate));
  let at = 0;
  let phase = 0;
  let before = 0;
  for (const t of trechos) {
    const n = Math.round(t.s * rate);
    const amps = t.harmonicos ?? VOZ;
    const norm = Math.sqrt(amps.reduce((a, b) => a + b * b, 0) / 2);
    const rms = t.rms ?? 0.05;
    for (let i = 0; i < n && at + i < out.length; i++) {
      const s = i / rate;
      let x = 0;
      if (t.tipo === 'sopro') x = rnd() * rms;
      else if (t.tipo === 'esse') {
        // chiado agudo, como o de "s" e "ch"
        const r = rnd();
        x = ((r - before) / Math.SQRT2) * rms;
        before = r;
      } else if (t.tipo !== 'silencio') {
        const midi =
          t.midi! +
          ((t.ate ?? t.midi!) - t.midi!) * (i / n) +
          (t.vibrato ?? 0) * Math.sin(2 * Math.PI * 5.5 * s);
        phase += (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate;
        amps.forEach((a, k) => (x += a * Math.sin((k + 1) * phase + k)));
        x = (x / norm) * rms + (t.ar ?? 0.03) * rms * rnd();
        x *= Math.min(1, s / 0.02, (t.s - s) / 0.02);
      }
      out[at + i] = x + rnd() * fundo;
    }
    at += n;
  }
  return out;
}
