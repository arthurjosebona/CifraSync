import type { VocalNoteResult } from '@cifrasync/sync';
import { describe, expect, it } from 'vitest';

import { evaluate, type SungPoint } from '../singing-eval';
import { som, RATE, type Trecho } from '../voice-meter.fixtures';
import { createVoiceMeter } from '../voice-meter';
import { getItem, itemPlan, scoreFinder } from './content';
import {
  diagnose,
  entryFault,
  firmRun,
  heldBars,
  judge,
  noteDetail,
  passesNotes,
  perceived,
  shiftedVowel,
} from './diagnose';
import { feedback } from './tips';

const NAMES = 'C C# D D# E F F# G G# A A# B'.split(' ');
const midi = (x: string) => NAMES.indexOf(x.slice(0, -1)) + 12 * (Number(x.at(-1)) + 1);
const sing = (asked: string, got: string) => {
  const out = got.split(' ');
  return asked.split(' ').map((p, i) => ({
    midi: midi(p),
    cents: out[i] === '-' ? null : (midi(out[i]!) - midi(p)) * 100,
  }));
};
const cause = (asked: string, got: string) => diagnose(sing(asked, got)).cause;

describe('diagnóstico', () => {
  it.each([
    ['G3 D3', 'G3 D3', null],
    ['G3 C3', 'G#3 C#3', 'deslocado'],
    ['C3 G3', 'C#3 G#3', 'deslocado'],
    ['C3 F3', 'C3 F#3', 'intervalo-largo'],
    ['F3 E3', 'F#3 E3', 'intervalo-largo'],
    ['E3 C3', 'F#3 C#3', 'intervalo-largo'],
    ['C3 F3', 'C3 E3', 'intervalo-estreito'],
    ['C3', 'B2', 'baixo'],
    ['F3', 'F#3', 'alto'],
    ['C3 G3 E3', '- - E3', 'nao-cantada'],
  ])('pede %s, sai %s: %s', (asked, got, expected) => expect(cause(asked, got)).toBe(expected));

  it('aponta onde a melodia voltava a subir', () => {
    const d = diagnose(sing('F3 D3 E3 D3 C3', 'G3 F3 D#3 C#3 B2'));
    expect(d.cause).toBe('contorno');
    expect(d.contour).toEqual([2]);
  });

  it('outra oitava não conta para cima nem para baixo', () => {
    const d = diagnose(sing('C3 G3', 'C4 G4'));
    expect(d.cause).toBe('outra-oitava');
    expect(d.above + d.below).toBe(0);
  });

  it('meta: até 3 notas, todas; acima, 80% com a última certa', () => {
    const v = (s: string) => [...s].map((c) => (c === 'x' ? 'alta' : 'afinada'));
    expect(passesNotes(v('ooo'))).toBe(true);
    expect(passesNotes(v('oox'))).toBe(false);
    expect(passesNotes(v('oxooo'))).toBe(true);
    expect(passesNotes(v('oooox'))).toBe(false);
    expect(passesNotes([])).toBe(false);
  });

  it('acha a vogal que mudou a altura', () => {
    const n = (c: number | null) => ({ midi: 55, cents: c });
    expect(shiftedVowel([n(0), n(5), n(-70), n(3)])).toBe(2);
    expect(shiftedVowel([n(0), n(5), n(-20), n(3)])).toBeNull();
  });

  it('compara o que a pessoa disse com o que saiu', () => {
    const one = (cents: number) => [{ midi: 55, verdict: 'afinada' as const, cents }];
    expect(perceived({ judged: 'alto', passed: false, cause: 'alto', notes: one(80) })).toBe(true);
    expect(perceived({ judged: 'certo', passed: false, cause: 'alto', notes: one(80) })).toBe(
      false,
    );
    expect(perceived({ judged: null, passed: true, cause: null, notes: one(0) })).toBeNull();
  });
});

/** Mede som gerado de verdade, para o pedal passar pelo mesmo caminho da voz. */
function hear(parts: Trecho[]): SungPoint[] {
  const samples = som(parts);
  const meter = createVoiceMeter(RATE);
  const out: SungPoint[] = [];
  for (let i = 0; i + 512 <= samples.length; i += 512)
    out.push(meter.push(samples.subarray(i, i + 512), (i + 512) / RATE));
  return out;
}

describe('começo e deriva', () => {
  const note = { midi: 52, start: 0, end: 2, measure: 0, lastMeasure: 0, lead: false };
  const detail = (sung: SungPoint[]) => noteDetail(note, evaluate([note], [], sung, 50)[0]!, sung);
  const line = (f: (t: number) => number) =>
    Array.from({ length: 180 }, (_, i) => ({ time: i / 90, pitch: 52 + f(i / 90) }));

  it('nota parada não tem dica', () => {
    const d = detail(hear([{ s: 2, midi: 52, vibrato: 0.2 }]));
    expect(d.onset ?? d.drift).toBeUndefined();
  });
  it('percebe começo por baixo e queda no fim', () => {
    expect(detail(line((t) => (t < 0.14 ? -1.5 : 0))).onset).toBe('abaixo');
    expect(detail(line((t) => 0.2 - t * 0.4)).drift).toBe('caiu');
  });
});

describe('segurar', () => {
  const item = getItem('pedal-14-segurar')!;
  const plan = itemPlan(item, scoreFinder([]), -6)!;
  const total = plan.map.times.at(-1)!;
  const held = plan.mine[0]!.midi;
  /** Voz na nota, com uma fuga no meio do segundo compasso. */
  const curve = (escape: number, where: number, gap = false): SungPoint[] =>
    Array.from({ length: Math.round(total * 90) }, (_, i) => {
      const time = i / 90;
      const from = plan.map.times[1]! + 0.5;
      const n = plan.mine.find((x) => x.start <= time && x.end > time);
      if (!n) return { time, pitch: null };
      const out = time >= from && time < from + escape;
      return { time, pitch: out ? (gap ? null : n.midi + where) : n.midi + 0.1 };
    });
  const bars = (c: SungPoint[]) => heldBars(plan, c);

  it('nota firme em todos os compassos', () => {
    const b = bars(curve(0, 0));
    expect(firmRun(b)).toBe(b.length);
    expect(b.length).toBeGreaterThanOrEqual(4);
  });
  it('fuga de 0,3 s ainda é firme; respiro também', () => {
    expect(firmRun(bars(curve(0.3, 2)))).toBe(bars(curve(0, 0)).length);
    expect(firmRun(bars(curve(0.8, 0, true)))).toBe(bars(curve(0, 0)).length);
  });
  it('fuga de 0,8 s para a outra voz quebra a contagem e tem nome', () => {
    const at = plan.map.times[1]! + 0.9;
    const other = plan.other.find((o) => o.start <= at && o.end > at)!;
    const c = curve(0.8, Math.sign(other.midi - held) * 2);
    const b = bars(c);
    expect(b[1]!.pulled).toBe(true);
    expect(firmRun(b)).toBe(b.length - 2);
    const result = evaluate(plan.mine, plan.other, c, 50) as VocalNoteResult[];
    const j = judge(item, plan, result, c);
    if (!j.passed) expect(feedback(j)).toContain('outra voz');
  });
  it('com som medido, segurar parado passa', () => {
    const parts: Trecho[] = [];
    let at = 0;
    for (const n of plan.mine) {
      if (n.start > at + 0.01) parts.push({ s: n.start - at, tipo: 'silencio' });
      parts.push({ s: n.end - n.start, midi: n.midi, vibrato: 0.15 });
      at = n.end;
    }
    const sung = hear(parts);
    const j = judge(item, plan, evaluate(plan.mine, plan.other, sung, 50), sung);
    expect(j.passed).toBe(true);
    expect(feedback(j)).toMatch(/^Certo/);
  }, 20_000);
});

describe('cânone', () => {
  const item = getItem('canone-curto-segundo')!;
  const plan = itemPlan(item, scoreFinder([]), -6)!;
  const beat = 60 / plan.passage.bpm;
  const mine = plan.mine.filter((n) => !n.lead);
  /** Canta as notas dadas, deslocadas no tempo. */
  const sung = (notes: { start: number; end: number; midi: number }[], late = 0): SungPoint[] =>
    Array.from({ length: Math.round((plan.map.times.at(-1)! + 2) * 90) }, (_, i) => {
      const time = i / 90;
      const n = notes.find((x) => x.start + late <= time && x.end + late > time);
      return { time, pitch: n ? n.midi + 0.1 : null };
    });
  const result = (c: SungPoint[]) => judge(item, plan, evaluate(plan.mine, plan.other, c, 50), c);

  it('na hora, passa; meio tempo de atraso não é entrada perdida', () => {
    expect(result(sung(mine)).passed).toBe(true);
    expect(entryFault(plan, sung(mine, beat / 2))).toBeNull();
  });
  it('um compasso antes ou depois é entrada, não nota errada', () => {
    for (const late of [-4 * beat, 4 * beat])
      expect(result(sung(mine, late))).toMatchObject({ passed: false, cause: 'perdeu-entrada' });
  });
  it('cantar a linha do outro é ser puxado', () => {
    expect(result(sung(plan.other))).toMatchObject({ passed: false, cause: 'foi-puxado' });
  });
  it('sem voz continua sendo sem voz', () => {
    expect(result(sung([]))).toMatchObject({ passed: false, cause: 'nao-cantada' });
  });
});
