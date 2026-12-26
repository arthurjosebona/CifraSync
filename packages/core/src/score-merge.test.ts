import { describe, expect, it } from 'vitest';

import { emptyScore, type Score, type ScoreMeasure } from './score';
import { mergeScores } from './score-merge';

const bar = (n: string, extra: Partial<ScoreMeasure> = {}): ScoreMeasure => ({
  notes: { melodia: n },
  ...extra,
});
const score = (...measures: ScoreMeasure[]): Score => ({
  ...emptyScore({ title: 'T', artist: '', key: 'C', bpm: 90 }),
  measures,
});
const base = score(bar('C4/1'), bar('D4/1'), bar('E4/1'));
const edit = (i: number, m: Partial<ScoreMeasure>, s = base): Score => ({
  ...s,
  measures: s.measures.map((x, k) => (k === i ? { ...x, ...m } : x)),
});

describe('duas pessoas na mesma partitura', () => {
  it('compassos diferentes se juntam', () => {
    const r = mergeScores(base, edit(0, bar('G4/1')), edit(2, bar('A4/1')));
    expect(r).toMatchObject({ measures: [], general: false });
    expect(r.score.measures.map((m) => m.notes.melodia)).toEqual(['G4/1', 'D4/1', 'A4/1']);
  });

  it('cifra de um e nota do outro no mesmo compasso se juntam', () => {
    const r = mergeScores(base, edit(1, { chords: 'G@1' }), edit(1, bar('A4/1')));
    expect(r.measures).toEqual([]);
    expect(r.score.measures[1]).toEqual({ notes: { melodia: 'A4/1' }, chords: 'G@1' });
  });

  it('o mesmo ponto é conflito, no compasso certo, e fica o meu', () => {
    const r = mergeScores(base, edit(1, bar('G4/1')), edit(1, bar('A4/1')));
    expect(r.measures).toEqual([1]);
    expect(r.score.measures[1]!.notes.melodia).toBe('G4/1');
  });

  it('compasso acrescentado no fim por um não perde a mudança do outro', () => {
    const longer = { ...base, measures: [...base.measures, bar('F4/1')] };
    for (const [mine, theirs] of [
      [longer, edit(0, bar('G4/1'))],
      [edit(0, bar('G4/1')), longer],
    ] as const) {
      const r = mergeScores(base, mine, theirs);
      expect(r).toMatchObject({ measures: [], general: false });
      expect(r.score.measures.map((m) => m.notes.melodia)).toEqual([
        'G4/1',
        'D4/1',
        'E4/1',
        'F4/1',
      ]);
    }
  });

  it('compasso inserido no meio enquanto o outro edita: avisa em vez de embaralhar', () => {
    const inserted = score(bar('C4/1'), bar('B4/1'), bar('D4/1'), bar('E4/1'));
    expect(mergeScores(base, inserted, edit(2, bar('G4/1'))).general).toBe(true);
  });

  it('som de uma parte e notas se juntam', () => {
    const sound = {
      ...base,
      parts: base.parts.map((p) => ({ ...p, instrument: 'organ' as const })),
    };
    const r = mergeScores(base, sound, edit(0, bar('G4/1')));
    expect(r).toMatchObject({ measures: [], general: false });
    expect(r.score.parts[0]!.instrument).toBe('organ');
    expect(r.score.measures[0]!.notes.melodia).toBe('G4/1');
  });
});
