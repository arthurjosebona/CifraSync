import { describe, expect, it } from 'vitest';

import type { TargetNote } from './singing';
import { evaluate } from './singing-eval';
import { RATE, som, type Trecho } from './voice-meter.fixtures';
import { createVoiceMeter, type VoicePoint } from './voice-meter';

const CHUNK = 512;
function measure(samples: Float32Array, rate = RATE): VoicePoint[] {
  const meter = createVoiceMeter(rate);
  const out: VoicePoint[] = [];
  for (let i = 0; i + CHUNK <= samples.length; i += CHUNK)
    out.push(meter.push(samples.subarray(i, i + CHUNK), (i + CHUNK) / rate));
  return out;
}
const shown = (points: VoicePoint[], from: number, to: number) => {
  const inside = points.filter((p) => p.time > from && p.time < to);
  return inside.filter((p) => p.pitch !== null).length / inside.length;
};
const error = (midi: number, extra: Partial<Trecho> = {}, rate = RATE) =>
  Math.max(
    ...measure(som([{ s: 0.6, midi, ...extra }], rate), rate)
      .filter((p) => p.time > 0.15 && p.time < 0.5)
      .map((p) => (p.pitch === null ? Infinity : Math.abs(p.pitch - midi))),
  );

describe('escuta da voz', () => {
  // a parada que existia: depois de um "s" ou sopro, a voz baixa era medida e escondida
  it.each([0.02, 0.04, 0.08].flatMap((rms) => [0.1, 0.3, 0.6].map((s) => ({ rms, s }))))(
    'a linha volta sozinha com voz $rms depois de $s s de sopro',
    ({ rms, s }) => {
      const points = measure(
        som([
          { s: 1, midi: 52, rms, vibrato: 0.15 },
          { s, tipo: 'sopro', rms: 0.03 },
          { s: 1.5, midi: 52, rms, vibrato: 0.15 },
        ]),
      );
      const back = points.find((p) => p.time > 1 + s && p.pitch !== null)!;
      expect(back.time).toBeLessThan(1 + s + 0.15);
      expect(shown(points, 1.15 + s, 2.4 + s)).toBe(1);
    },
  );

  it('erra no máximo 10 cents de C2 a C6', () => {
    for (let midi = 36; midi <= 84; midi++) {
      const off = midi % 2 ? 0.3 : 0;
      expect(error(midi + off), String(midi)).toBeLessThan(0.1);
    }
  });

  it('mede assobio e outras taxas de microfone', () => {
    expect(error(96, { harmonicos: [1] })).toBeLessThan(0.1);
    for (const rate of [16_000, 24_000, 44_100, 96_000])
      for (const midi of [40, 57, 72])
        expect(error(midi, {}, rate), `${rate} ${midi}`).toBeLessThan(0.1);
  });

  it('não troca de oitava com fundamental fraca, vibrato ou voz soprosa', () => {
    for (const midi of [40, 45, 52, 60, 67]) {
      expect(error(midi, { harmonicos: [0.3, 1, 0.6, 0.4, 0.2] })).toBeLessThan(0.1);
      expect(error(midi, { vibrato: 0.5 })).toBeLessThan(0.65);
      expect(error(midi, { ar: 0.35 })).toBeLessThan(0.3);
    }
  });

  it('acompanha um salto de oitava de verdade', () => {
    const points = measure(som([48, 60, 48].map((midi) => ({ s: 1, midi }))));
    const at = (t: number) => points.find((p) => p.time >= t)!.pitch;
    expect([at(0.8), at(1.25), at(2.25)].map((p) => Math.round(p!))).toEqual([48, 60, 48]);
  });

  it('não inventa altura em silêncio, sopro nem "s"', () => {
    for (const tipo of ['silencio', 'sopro', 'esse'] as const)
      expect(shown(measure(som([{ s: 2, tipo }])), 0, 2), tipo).toBe(0);
  });

  it('dá o veredito esperado para cada nota', () => {
    const sung = [48.1, 50.8, 60, 52.4, 53];
    const asked = [48, 50, 48, 52, 53];
    const notes = asked.map((midi, i): TargetNote => ({
      midi,
      start: i,
      end: i + 1,
      measure: i,
      lastMeasure: i,
      lead: false,
    }));
    const points = measure(som(sung.map((midi) => ({ s: 1, midi, vibrato: 0.2, ar: 0.1 }))));
    const result = evaluate(notes, [], points, 50);
    expect(result.map((r) => r.verdict)).toEqual([
      'afinada',
      'alta',
      'outra-oitava',
      'afinada',
      'afinada',
    ]);
    sung.forEach((s, i) => {
      expect(Math.abs(result[i]!.cents! - (s - asked[i]!) * 100)).toBeLessThan(8);
    });
  });
});
