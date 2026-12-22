import { emptyScore, parsePitch, type Score } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import {
  deleteMeasure,
  insertElement,
  insertTuplet,
  keyAccidental,
  moveCaret,
  pitchFromLetter,
  pitchFromMidi,
  removeElement,
  updateElement,
  type Caret,
} from './score-edit';

const start: Caret = { measure: 0, part: 'melodia', voice: 0, index: -1 };
const score = (...notes: string[]): Score =>
  emptyScore({
    measures: notes.map((n) => ({ notes: (n ? { melodia: n } : {}) as Record<string, string> })),
  });
const note = (p: string, base: 1 | 2 | 4 | 8 = 4, dots = 0) => ({
  pitches: [parsePitch(p)!],
  base,
  dots,
});
const texts = (s: Score) => s.measures.map((m) => m.notes.melodia ?? '');

describe('editor de partitura', () => {
  it('digita notas e passa sozinho para o próximo compasso, criando-o no fim', () => {
    let r = { score: score(''), caret: start } as ReturnType<typeof insertElement>;
    for (const p of ['C4', 'D4', 'E4', 'F4', 'G4']) r = insertElement(r.score, r.caret, note(p));
    expect(texts(r.score)).toEqual(['C4/4 D4/4 E4/4 F4/4', 'G4/4']);
    expect(r.caret).toMatchObject({ measure: 1, index: 0 });
  });

  it('recusa o que não cabe sem mexer na partitura', () => {
    const s = score('C4/2.');
    const r = insertElement(s, { ...start, index: 0 }, note('D4', 2));
    expect(r.error).toBeTruthy();
    expect(r.score).toBe(s);
    expect(updateElement(s, { ...start, index: 0 }, (e) => ({ ...e, base: 1 })).error).toBeTruthy();
    expect(insertElement(score('C4/1'), start, note('D4')).error).toBeTruthy();
  });

  it('tercina: entra vazia e as notas seguintes a preenchem', () => {
    let r = insertTuplet(score(''), start, 8);
    expect(texts(r.score)).toEqual(['3{R/8 R/8 R/8}']);
    for (const p of ['C4', 'D4', 'E4', 'F4']) r = insertElement(r.score, r.caret, note(p));
    expect(texts(r.score)).toEqual(['3{C4/8 D4/8 E4/8} F4/4']);
    r = removeElement(r.score, { ...r.caret, index: 1 });
    expect(texts(r.score)).toEqual(['3{C4/8 R/8 E4/8} F4/4']);
    expect(
      texts(removeElement(score('3{R/8 R/8 R/8} F4/4'), { ...start, index: 1 }).score),
    ).toEqual(['F4/4']);
  });

  it('segunda voz não mexe na primeira', () => {
    const r = insertElement(score('C5/1'), { ...start, voice: 1 }, note('E4', 2));
    expect(texts(r.score)).toEqual(['C5/1 ; E4/2']);
  });

  it('cursor atravessa compassos nos dois sentidos', () => {
    const s = score('C4/4', '', 'D4/4');
    let c: Caret = { ...start, index: 0 };
    c = moveCaret(s, c, 1);
    expect(c).toMatchObject({ measure: 1, index: -1 });
    c = moveCaret(s, c, 1);
    expect(c).toMatchObject({ measure: 2, index: 0 });
    expect(moveCaret(s, c, 1)).toEqual(c);
    expect(moveCaret(s, moveCaret(s, c, -1), -1)).toMatchObject({ measure: 0, index: 0 });
  });

  it('apagar o compasso da mudança de tom não perde a mudança', () => {
    const s = score('C4/1', 'D4/1', 'E4/1');
    s.measures[1]!.key = 'D';
    expect(deleteMeasure(s, 1).measures[1]).toMatchObject({ key: 'D', notes: { melodia: 'E4/1' } });
  });

  it('letras seguem a armadura e a oitava mais próxima', () => {
    expect(keyAccidental('G', 'F')).toBe(1);
    expect(keyAccidental('Eb', 'A')).toBe(-1);
    expect(keyAccidental('F#', 'E')).toBe(1);
    expect(keyAccidental('Dm', 'B')).toBe(-1);
    expect(keyAccidental('C', 'B')).toBe(0);
    expect(pitchFromLetter('C', 'C', parsePitch('B4'))).toMatchObject({ octave: 5 });
    expect(pitchFromLetter('F', 'D', parsePitch('G4'))).toEqual(parsePitch('F#4'));
    expect(pitchFromMidi(70, 'F')).toEqual(parsePitch('Bb4'));
  });
});
