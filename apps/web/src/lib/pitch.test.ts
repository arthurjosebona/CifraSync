import { buildTimeline, emptyScore, PPQ } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import { FrameAnalyser } from './microphone';
import { addPoint, NoteTracker, tune, type NoteEvent, type TuningPoint } from './pitch';
import { recordingScore, transcribe, type RecordedNote } from './score-record';

const RATE = 48_000;
interface Tone {
  /** Semitons, com fração para desafinar. */
  midi: number;
  from: number;
  to: number;
}

let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** Som parecido com o de gaita: harmônicos fortes, vibrato, ataque rápido e ruído. */
function synth(tones: Tone[], seconds: number, hiss = 0.003, click?: number): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * RATE));
  for (const t of tones) {
    let phase = 0;
    for (let i = Math.floor(t.from * RATE); i < t.to * RATE; i++) {
      const s = i / RATE;
      const f = 440 * 2 ** ((t.midi - 69 + 0.08 * Math.sin(2 * Math.PI * 5 * s)) / 12);
      phase += (2 * Math.PI * f) / RATE;
      const env = Math.min(1, (s - t.from) / 0.015, (t.to - s) / 0.015);
      [1, 0.8, 0.6, 0.5, 0.3, 0.2].forEach((a, k) => {
        out[i]! += 0.06 * a * env * Math.sin((k + 1) * phase);
      });
    }
  }
  for (let i = 0; i < out.length; i++) {
    out[i]! += hiss * noise();
    // clique do metrônomo vazando do alto-falante
    if (click) {
      const c = (i / RATE) % click;
      if (c < 0.05) out[i]! += 0.05 * Math.sign(Math.sin(2 * Math.PI * 1175 * c)) * (1 - c / 0.05);
    }
  }
  return out;
}

function listen(sound: Float32Array, points: TuningPoint[] = []): NoteEvent[] {
  const analyser = new FrameAnalyser(RATE);
  const tracker = new NoteTracker();
  const events: NoteEvent[] = [];
  for (let i = 0; i + 512 <= sound.length; i += 512) {
    const f = analyser.push(sound.subarray(i, i + 512), (i + 512) / RATE);
    events.push(...tracker.push({ ...f, pitch: f.heard === null ? null : tune(f.heard, points) }));
  }
  return events;
}
const midis = (events: NoteEvent[]) => events.flatMap((e) => (e.type === 'on' ? [e.midi] : []));

describe('escuta do instrumento', () => {
  it('reconhece a nota da oitava 2 à 6, mesmo desafinada', () => {
    for (let midi = 40; midi <= 88; midi++)
      for (const off of midi % 2 ? [-0.3] : [0.3])
        expect(midis(listen(synth([{ midi: midi + off, from: 0.1, to: 0.5 }], 0.7)))).toEqual([
          midi,
        ]);
  }, 30_000);

  it('marca começo e fim perto do instante real', () => {
    const events = listen(synth([{ midi: 72, from: 0.5, to: 1.5 }], 2));
    expect(events.map((e) => e.type)).toEqual(['on', 'off']);
    expect(Math.abs(events[0]!.time - 0.5)).toBeLessThan(0.04);
    expect(Math.abs(events[1]!.time - 1.5)).toBeLessThan(0.05);
  });

  it('separa a mesma nota tocada duas vezes, com respiro curto', () => {
    const twice = [
      { midi: 72, from: 0.2, to: 0.6 },
      { midi: 72, from: 0.64, to: 1.1 },
    ];
    expect(midis(listen(synth(twice, 1.4)))).toEqual([72, 72]);
  });

  it('silêncio, chiado e metrônomo não viram nota', () => {
    expect(listen(synth([], 3, 0.01))).toEqual([]);
    expect(listen(synth([], 3, 0.003, 0.5))).toEqual([]);
    expect(midis(listen(synth([{ midi: 67, from: 0.2, to: 2.8 }], 3, 0.003, 0.5)))).toEqual([67]);
  });

  it('a afinação corrige notas fora por mais de um quarto de tom', () => {
    // instrumento que vai de 60 cents abaixo (C5) a 40 acima (C6)
    const points = [
      { heard: 71.4, midi: 72 },
      { heard: 84.4, midi: 84 },
    ];
    const off = (m: number) => m - 0.6 + (m - 72) / 12;
    const scale = [72, 74, 76, 77, 79, 81, 83, 84];
    const sound = synth(
      scale.map((m, i) => ({ midi: off(m), from: i * 0.4 + 0.1, to: i * 0.4 + 0.45 })),
      3.6,
    );
    expect(midis(listen(sound))).not.toEqual(scale);
    expect(midis(listen(sound, points))).toEqual(scale);
    expect(tune(60, [])).toBe(60);
    expect(tune(65.3, [{ heard: 60.3, midi: 60 }])).toBeCloseTo(65);
  });

  it('refazer uma referência troca a anterior', () => {
    const one = addPoint([], { heard: 72.6, midi: 73 });
    expect(addPoint(one, { heard: 72.6, midi: 72 })).toEqual([{ heard: 72.6, midi: 72 }]);
    expect(addPoint(one, { heard: 74, midi: 74 })).toHaveLength(2);
  });

  it('do som à partitura: melodia com metrônomo vazando sai com as figuras certas', () => {
    // 60 BPM: C5 semínima, D5 E5 colcheias, F5 mínima; G5 segurado no compasso seguinte
    const tones = [
      [72, 0, 0.93],
      [74, 1.02, 1.45],
      [76, 1.5, 1.94],
      [77, 2.03, 3.9],
      [79, 4.02, 7.9],
    ].map(([midi, from, to]) => ({ midi: midi! - 0.25, from: from!, to: to! }));
    const notes: RecordedNote[] = [];
    let on: { midi: number; time: number } | null = null;
    for (const e of listen(synth(tones, 8.4, 0.003, 1))) {
      if (e.type === 'on') on = e;
      else if (on) {
        notes.push({ midi: on.midi, start: on.time * PPQ, end: e.time * PPQ });
        on = null;
      }
    }
    const score = emptyScore();
    const line = { part: 'melodia', voice: 0 };
    const { bars } = buildTimeline(recordingScore(score, line, 0, 60));
    const take = transcribe(score, line, 0, bars, notes, PPQ / 2);
    expect(take?.score.measures.slice(0, 2).map((m) => m.notes.melodia)).toEqual([
      'C5/4 D5/8 E5/8 F5/2',
      'G5/1',
    ]);
  });
});
