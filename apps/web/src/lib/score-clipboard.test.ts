import { emptyScore, type Score } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import {
  clearBars,
  clearChords,
  copyBars,
  copyNotes,
  deleteBars,
  duplicateBars,
  pasteBars,
  pasteNotes,
} from './score-clipboard';

const make = (measures: Score['measures'], extra: Partial<Score> = {}): Score => ({
  ...emptyScore({ title: 'T', artist: '', key: 'C', bpm: 90 }),
  ...extra,
  measures,
});
const song = make([
  { notes: { melodia: 'C4/4 D4/4 E4/4 F4/4' }, chords: 'C@1 G@3' },
  { notes: { melodia: 'G4/1' }, chords: 'G@1' },
  { notes: {} },
]);
const bars = (s: Score, from: number, to = from) => {
  const c = copyBars(s, { from, to });
  return c.kind === 'bars' ? c.bars : [];
};
const start = { measure: 0, part: 'melodia', voice: 0, index: 0 };

describe('copiar e colar compassos', () => {
  it('leva notas e cifras', () => {
    const r = pasteBars(song, 2, bars(song, 0));
    expect(r.score.measures[2]).toEqual(song.measures[0]);
  });
  it('cria os compassos que faltam no fim', () => {
    const r = pasteBars(song, 2, bars(song, 0, 1));
    expect(r.score.measures).toHaveLength(4);
    expect(r.score.measures[3]).toEqual(song.measures[1]);
    expect(r.bars).toEqual({ from: 2, to: 3 });
  });
  it('compasso sem cifra não apaga a do destino', () => {
    const r = pasteBars(song, 1, bars(make([{ notes: { melodia: 'A4/1' } }]), 0));
    expect(r.score.measures[1]).toEqual({ notes: { melodia: 'A4/1' }, chords: 'G@1' });
  });
  it('não deixa sobrar num compasso mais curto', () => {
    const short = make([{ notes: {} }], { time: '3/4' });
    const r = pasteBars(short, 0, bars(song, 0));
    expect(r.error).toContain('não cabe');
    expect(r.score).toBe(short);
  });
  it('duplicar empurra o resto', () => {
    const r = duplicateBars(song, { from: 0, to: 1 });
    expect(r.score.measures.map((m) => m.chords)).toEqual([
      'C@1 G@3',
      'G@1',
      'C@1 G@3',
      'G@1',
      undefined,
    ]);
    expect(r.bars).toEqual({ from: 2, to: 3 });
  });
  it('apagar notas deixa as cifras, e apagar cifras deixa as notas', () => {
    expect(clearBars(song, { from: 0, to: 0 }).measures[0]).toEqual({
      notes: {},
      chords: 'C@1 G@3',
    });
    expect(clearChords(song, { from: 0, to: 0 }).measures[0]).toEqual({
      notes: song.measures[0]!.notes,
    });
    expect(deleteBars(song, { from: 0, to: 1 }).measures).toEqual([{ notes: {} }]);
  });
});

describe('copiar e colar notas', () => {
  it('leva só as cifras que estão sobre as notas copiadas, no tempo certo', () => {
    const clip = copyNotes(song, start, [
      { measure: 0, index: 2 },
      { measure: 0, index: 3 },
    ]);
    if (clip.kind !== 'notes') throw new Error('tipo');
    expect(clip.chords).toEqual([{ text: 'G', at: 0 }]);
    const r = pasteNotes(song, { ...start, measure: 2, index: -1 }, clip, false);
    expect(r.score.measures[2]).toEqual({ notes: { melodia: 'E4/4 F4/4' }, chords: 'G@1' });
    // colar de novo continua dali
    const again = pasteNotes(r.score, r.caret, clip, false);
    expect(again.score.measures[2]!.chords).toBe('G@1 G@3');
  });
  it('atravessando a barra, cada cifra cai no seu compasso', () => {
    const all = [0, 1, 2, 3].map((index) => ({ measure: 0, index }));
    const clip = copyNotes(song, start, all);
    if (clip.kind !== 'notes') throw new Error('tipo');
    const into = make([{ notes: { melodia: 'C4/2' } }, { notes: {} }]);
    const r = pasteNotes(into, { ...start, index: 0 }, clip, false);
    expect(r.score.measures[0]!.chords).toBe('C@3');
    expect(r.score.measures[1]!.chords).toBe('G@1');
  });
});
