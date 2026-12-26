import { emptyScore, type Score } from '@cifrasync/core';
import type { VocalPassage } from '@cifrasync/sync';
import { describe, expect, it } from 'vitest';

import {
  barRange,
  barsLabel,
  buildPlan,
  errorBars,
  guideClips,
  MY_PART,
  OTHER_PART,
  otherLine,
  singableLines,
  suggestTone,
} from './singing';
import { evaluate, HoldTracker, summarize, type SungPoint } from './singing-eval';
import { compact, decodeWav, encodeWav, LEAD, VoiceRecorder } from './voice-audio';

/** Duas vozes em acorde na mesma pauta, com uníssono, ligadura entre compassos e repetição. */
const score: Score = {
  ...emptyScore({ key: 'C', time: '4/4', bpm: 60 }),
  parts: [
    { id: 'voz', name: 'Voz', clef: 'treble', instrument: 'piano' },
    { id: 'baixo', name: 'Baixo', clef: 'bass', instrument: 'bass' },
  ],
  measures: [
    { chords: 'C@1 G@3', rhythm: 'B', notes: { voz: 'E4+G4/2 C4/2', baixo: 'C2/1' } },
    { repeatStart: true, notes: { voz: 'D4+F4/2 E4+G4/2~', baixo: 'G2/1' } },
    { repeatEnd: true, notes: { voz: 'E4+G4/2 R/2', baixo: 'C2/1' } },
    { time: '3/4', notes: { voz: 'E4+C5/2.', baixo: 'C2/2.' } },
  ],
};
const top = { part: 'voz', voice: 0, pick: 'top' as const };
const bottom = { ...top, pick: 'bottom' as const };
const passage = (over: Partial<VocalPassage> = {}): VocalPassage => ({
  bars: barRange(0, 3),
  line: top,
  other: bottom,
  semitones: 0,
  octave: 0,
  bpm: 60,
  ...over,
});
const plan = (over?: Partial<VocalPassage>) => buildPlan(score, passage(over))!;

describe('linhas e trecho', () => {
  it('acorde vira nota de cima e de baixo; a que sobra é a outra voz', () => {
    const lines = singableLines(score);
    expect(lines.map((l) => l.name)).toEqual([
      'Voz · nota de cima',
      'Voz · nota de baixo',
      'Baixo',
    ]);
    expect(otherLine(lines, bottom)).toEqual(top);
  });

  it('separa as linhas do acompanhamento, com uníssono nas duas e ligadura inteira', () => {
    const p = plan();
    expect(p.mine.map((n) => [n.midi, n.start, n.end])).toEqual([
      [67, 0, 2],
      [60, 2, 4],
      [65, 4, 6],
      [67, 6, 10],
      [72, 12, 15],
    ]);
    expect(p.other.map((n) => n.midi)).toEqual([64, 60, 62, 64, 64]);
    const count = (part: string) => p.timeline.notes.filter((n) => n.part === part).length;
    expect([count(MY_PART), count(OTHER_PART), count('voz'), count('baixo')]).toEqual([5, 5, 0, 4]);
    expect(p.seconds).toBe(15);
  });

  it('começa no meio com fórmula, cifra e ritmo em vigor, sem mudar a partitura', () => {
    const before = JSON.stringify(score);
    const p = plan({ bars: barRange(2, 3), bpm: 120 });
    expect(p.score.measures[0]).toMatchObject({ time: '4/4', chords: 'G@1', rhythm: 'B' });
    expect(p.mine[0]).toMatchObject({ midi: 67, start: 0, end: 1, measure: 2 });
    expect(p.seconds).toBe(3.5);
    expect(JSON.stringify(score)).toBe(before);
  });

  it('a oitava muda só as vozes; o tom muda tudo', () => {
    const p = plan({ semitones: 2, octave: -1 });
    expect(p.mine[0]!.midi).toBe(57);
    expect(p.timeline.notes.find((n) => n.part === 'baixo')!.midi).toBe(38);
    expect(p.key).toBe('D');
  });

  it('partitura sem o compasso ou a linha não monta o trecho', () => {
    expect(buildPlan(score, passage({ bars: barRange(2, 9) }))).toBeNull();
    expect(buildPlan(score, passage({ line: { ...top, part: 'x' } }))).toBeNull();
  });

  it('repetir os erros junta vizinhos e prepara a entrada dos separados', () => {
    const bars = errorBars([
      { measure: 0, lastMeasure: 0 },
      { measure: 3, lastMeasure: 3 },
    ]);
    expect(bars).toEqual([{ measure: 0 }, { measure: 2, lead: true }, { measure: 3 }]);
    expect(barsLabel(bars)).toBe('compassos 1 e 4');
    const p = plan({ bars });
    expect(p.mine.map((n) => [n.measure, n.lead])).toEqual([
      [0, false],
      [0, false],
      [2, true],
      [3, false],
    ]);
  });
});

describe('tom sugerido', () => {
  it('prefere mudar só a oitava, depois o menor tom', () => {
    const notes = [60, 72];
    expect(suggestTone(notes, { low: 58, high: 74 })).toEqual({
      semitones: 0,
      octave: 0,
      outside: 0,
    });
    expect(suggestTone(notes, { low: 47, high: 61 })).toMatchObject({ semitones: 0, octave: -1 });
    expect(suggestTone(notes, { low: 45, high: 57 })).toMatchObject({
      semitones: -3,
      octave: -1,
      outside: 0,
    });
    expect(suggestTone(notes, { low: 60, high: 70 })!.outside).toBe(2);
  });
});

describe('guia', () => {
  it('alinha parte do trecho e recusa outro tom ou BPM', () => {
    const guide = plan();
    expect(guideClips(guide, plan({ line: bottom, other: top }))).toEqual([
      { at: 0, offset: 0, duration: 15 },
    ]);
    expect(guideClips(guide, plan({ bars: barRange(1, 2), octave: -1 }))).toEqual([
      { at: 0, offset: 4, duration: 8 },
    ]);
    const errors = [{ measure: 0 }, { measure: 2, lead: true }, { measure: 3 }];
    expect(guideClips(guide, plan({ bars: errors }))).toEqual([
      { at: 0, offset: 0, duration: 4 },
      { at: 4, offset: 8, duration: 7 },
    ]);
    expect(guideClips(guide, plan({ bpm: 61 }))).toEqual([]);
    expect(guideClips(guide, plan({ semitones: 1 }))).toEqual([]);
  });
});

/** Voz a cada 10 ms; `f` devolve a altura no instante. */
const sing = (seconds: number, f: (t: number) => number | null): SungPoint[] =>
  Array.from({ length: Math.round(seconds * 100) }, (_, i) => ({
    time: i / 100,
    pitch: f(i / 100),
  }));

describe('avaliação', () => {
  const p = plan();
  const verdicts = (f: (t: number) => number | null, tolerance = 50) =>
    evaluate(p.mine, p.other, sing(15, f), tolerance).map((n) => n.verdict);
  const right = (t: number) => p.mine.find((n) => t >= n.start && t < n.end)?.midi ?? null;
  const plus = (d: number) => (t: number) => {
    const m = right(t);
    return m === null ? null : m + d;
  };

  it('vibrato, deslize e consoante não viram erro', () => {
    const voice = (t: number) => {
      const n = p.mine.find((x) => t >= x.start && t < x.end);
      if (!n) return null;
      const into = t - n.start;
      if (into < 0.05) return null;
      if (into < 0.14) return n.midi - 3 + into * 20;
      return n.midi + 0.8 * Math.sin(2 * Math.PI * 5.5 * t);
    };
    expect(verdicts(voice)).toEqual(Array(5).fill('afinada'));
  });

  it('a tolerância é a pedida, sem arredondar para a nota', () => {
    expect(verdicts(plus(0.4))).toEqual(Array(5).fill('afinada'));
    expect(verdicts(plus(0.4), 30)).toEqual(Array(5).fill('alta'));
    expect(verdicts(plus(-0.7))).toEqual(Array(5).fill('baixa'));
  });

  it('outra nota, outra oitava, outra voz e não cantada', () => {
    expect(verdicts(plus(-12))).toEqual(Array(5).fill('outra-oitava'));
    expect(verdicts(plus(1.6))).toEqual(Array(5).fill('outra-nota'));
    const low = (t: number) => p.other.find((n) => t >= n.start && t < n.end)?.midi ?? null;
    // no uníssono a outra voz é a mesma nota
    expect(verdicts(low)).toEqual(['outra-voz', 'afinada', 'outra-voz', 'outra-voz', 'outra-voz']);
    expect(verdicts((t) => (t < 3.9 ? right(t) : null)).slice(2)).toEqual(
      Array(3).fill('nao-cantada'),
    );
  });

  it('resume porcentagem e tendência; parar antes avalia só o que passou', () => {
    const all = evaluate(p.mine, p.other, sing(15, plus(-0.3)), 50);
    expect(summarize(all)).toEqual({ total: 5, inTune: 5, percent: 100, trend: -30 });
    expect(evaluate(p.mine, p.other, sing(15, right), 50, 6.5)).toHaveLength(3);
  });
});

describe('acertar a nota', () => {
  const run = (midi: number, seconds: number, f: (t: number) => number | null) => {
    const t = new HoldTracker(midi, 50, 2);
    return sing(seconds, f).map((x) => t.push(x.time, x.pitch));
  };
  it('avança só depois do tempo afinado, perdoando falha curta', () => {
    expect(run(60, 1.5, () => 60.2).at(-1)!.progress).toBeLessThan(1);
    expect(run(60, 2.3, (t) => (t > 1 && t < 1.1 ? null : 60.2)).at(-1)!.progress).toBe(1);
    expect(run(60, 2.3, (t) => (t > 1 && t < 1.7 ? null : 60)).at(-1)!.progress).toBeLessThan(0.5);
  });
  it('diz suba, desça ou outra oitava', () => {
    expect(run(60, 1, () => 59).at(-1)!.hint).toBe('up');
    expect(run(60, 1, () => 61.2).at(-1)!.hint).toBe('down');
    expect(run(60, 1, () => 48.1).at(-1)!.hint).toBe('octave');
  });
});

describe('áudio da voz', () => {
  it('corta pelo horário, com silêncio no que faltou', () => {
    const r = new VoiceRecorder(1000);
    r.push(new Float32Array(100).fill(0.5), 10.1);
    // um pedaço se perdeu: 10,1 a 10,2
    r.push(new Float32Array(100).fill(1), 10.3);
    const cut = r.cut(9.95, 10.35);
    expect(cut).toHaveLength(400);
    expect([cut[49], cut[50], cut[149], cut[150], cut[250], cut[349], cut[350]]).toEqual([
      0, 16384, 16384, 0, 32767, 32767, 0,
    ]);
    expect([...r.cut(10.05, 10.06)]).toEqual(Array(10).fill(16384));
  });

  it('reduz a taxa mantendo a posição e sobe gravações baixas', () => {
    const rate = 48_000;
    const s = Int16Array.from({ length: rate }, (_, i) =>
      i < rate / 2 ? 0 : 3000 * Math.sin((2 * Math.PI * 440 * i) / rate),
    );
    const out = compact(s, rate);
    expect(out.rate).toBe(24_000);
    expect(out.samples).toHaveLength(24_000);
    const first = out.samples.findIndex((x) => Math.abs(x) > 2000);
    expect(Math.abs(first - 12_000)).toBeLessThan(20);
    expect(Math.max(...out.samples)).toBeGreaterThan(20_000);
  });

  it('o arquivo leva o trecho junto e recusa o que não conhece', () => {
    const info = {
      songId: 's1',
      title: 'Canção “ação”',
      lineName: 'Voz',
      passage: passage({ octave: -1 }),
      seconds: 15,
      lead: LEAD,
    };
    const wav = encodeWav(Int16Array.of(1, -2, 3), 24_000, info);
    const back = decodeWav(wav);
    expect(back.info).toEqual(info);
    expect([...back.samples]).toEqual([1, -2, 3]);
    expect(decodeWav(encodeWav(Int16Array.of(5), 22_050)).info).toBeNull();
    const bad = { ...info, passage: { ...info.passage, bpm: 9999 } };
    expect(decodeWav(encodeWav(Int16Array.of(5), 22_050, bad)).info).toBeNull();
    expect(() => decodeWav(new ArrayBuffer(30))).toThrow();
  });
});
