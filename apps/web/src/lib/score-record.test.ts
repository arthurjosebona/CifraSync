import { buildTimeline, checkScore, emptyScore, PPQ, type Score } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import { recordingScore, transcribe, type RecordedNote } from './score-record';

const line = { part: 'melodia', voice: 0 };
const EIGHTH = PPQ / 2;
const blank = (time: string, bars = 1, key = 'C') =>
  emptyScore({ time, key, measures: Array.from({ length: bars }, () => ({ notes: {} })) });
/** Notas em semínimas: [midi, início, fim]. */
const play = (list: [number, number, number][]): RecordedNote[] =>
  list.map(([midi, a, b]) => ({ midi, start: a * PPQ, end: b * PPQ }));
const run = (score: Score, notes: RecordedNote[], from = 0, grid = EIGHTH) => {
  const { bars } = buildTimeline(recordingScore(score, line, from, 60));
  return transcribe(score, line, from, bars, notes, grid);
};
const texts = (s: Score | undefined) => s?.measures.map((m) => m.notes.melodia ?? '');

describe('gravação pelo teclado', () => {
  it.each([
    ['4/4', 4, 'C4/1'],
    ['3/4', 3, 'C4/2.'],
    ['6/8', 3, 'C4/2.'],
    ['2/4', 2, 'C4/2'],
    ['12/8', 6, 'C4/1.'],
    ['9/8', 4.5, 'C4/2.~ C4/4.'],
    ['5/4', 5, 'C4/1~ C4/4'],
  ])('segurar dois compassos de %s dá a figura do compasso, ligada', (time, length, figure) => {
    const r = run(blank(time), play([[60, 0.05, length * 2 - 0.1]]));
    const tied = figure.replace(/(\d\.?)$/, '$1~');
    expect(texts(r?.score)).toEqual([tied, figure]);
    expect(checkScore(r!.score)).toEqual([]);
  });

  it('acerta quem toca um pouco fora e solta antes da hora', () => {
    const r = run(
      blank('4/4'),
      play([
        [60, 0.06, 0.8],
        [62, 0.95, 1.42],
        [64, 1.55, 1.9],
        [65, 2.08, 3.7],
      ]),
    );
    expect(texts(r?.score)).toEqual(['C4/4 D4/8 E4/8 F4/2']);
  });

  it('nota longa solta um pouco depois da barra não invade o compasso seguinte', () => {
    expect(texts(run(blank('4/4'), play([[60, 0, 4.3]]))?.score)).toEqual(['C4/1']);
    expect(texts(run(blank('4/4'), play([[60, 0, 1.5]]))?.score)).toEqual(['C4/4. R/8 R/2']);
  });

  it('pausa de verdade continua pausa, inclusive em 6/8', () => {
    expect(
      texts(
        run(
          blank('4/4'),
          play([
            [60, 0, 3],
            [62, 4, 8],
          ]),
        )?.score,
      ),
    ).toEqual(['C4/2. R/4', 'D4/1']);
    expect(
      texts(
        run(
          blank('6/8'),
          play([
            [60, 0, 1],
            [62, 1.5, 3],
          ]),
        )?.score,
      ),
    ).toEqual(['C4/4 R/8 D4/4.']);
  });

  it('teclas juntas viram acorde e a grafia segue o tom', () => {
    const r = run(
      blank('4/4', 1, 'F'),
      play([
        [65, 0, 4],
        [70, 0.03, 3.9],
        [69, 0.05, 4],
      ]),
    );
    expect(texts(r?.score)).toEqual(['F4+A4+Bb4/1']);
  });

  it('nota que atravessa o tempo sai ligada, mostrando a divisão', () => {
    const r = run(
      blank('4/4'),
      play([
        [60, 0, 1.5],
        [62, 1.5, 4],
      ]),
    );
    expect(texts(r?.score)).toEqual(['C4/4. D4/8~ D4/2']);
  });

  it('só troca os compassos tocados e respeita as outras partes e vozes', () => {
    const s = blank('4/4', 4);
    s.measures[0]!.notes.melodia = 'G4/1';
    s.measures[1]!.notes.melodia = 'G4/1 ; E4/1';
    s.measures[3]!.notes.melodia = 'A4/1';
    // grava a partir do 2º compasso e só começa a tocar no 3º
    const r = run(s, play([[60, 4, 8]]), 1);
    expect(texts(r?.score)).toEqual(['G4/1', 'G4/1 ; E4/1', 'C4/1', 'A4/1']);
    expect(r).toMatchObject({ first: 2, last: 2 });
    expect(recordingScore(s, line, 1, 60).measures[0]!.notes.melodia).toBe(' ; E4/1');
  });

  it('sem notas, não mexe em nada', () => {
    expect(run(blank('4/4'), [])).toBeNull();
    expect(run(blank('4/4'), play([[60, 0, 0]]))).toBeNull();
  });

  it('qualquer coisa tocada fecha a conta de todos os compassos', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const time of ['4/4', '3/4', '6/8', '7/8', '2/2', '5/4', '9/8'])
      for (const grid of [PPQ, PPQ / 2, PPQ / 4])
        for (let n = 0; n < 40; n++) {
          let t = 0;
          const notes = Array.from({ length: 12 }, () => {
            const start = t + rnd() * 0.6;
            const end = start + 0.05 + rnd() * 3;
            t = start + (rnd() < 0.2 ? 0 : (end - start) * (0.7 + rnd() * 0.6));
            return { midi: 55 + Math.floor(rnd() * 20), start: start * PPQ, end: end * PPQ };
          });
          expect(checkScore(run(blank(time), notes, 0, grid)!.score)).toEqual([]);
        }
  });
});
