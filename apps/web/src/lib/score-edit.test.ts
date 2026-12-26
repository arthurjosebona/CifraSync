import { emptyScore, parsePitch, type Score } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import {
  copyElements,
  deleteMeasure,
  insertElement,
  insertTuplet,
  keyAccidental,
  moveCaret,
  pasteElements,
  pitchFromLetter,
  pitchFromMidi,
  rangeBetween,
  removeElement,
  removeElements,
  silenceElements,
  updateElement,
  updateElements,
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
  });

  describe('figura maior consome as seguintes', () => {
    const grow = (text: string, index: number, base: 1 | 2 | 4 | 8, dots = 0) => {
      const r = updateElement(score(text), { ...start, index }, (e) => ({ ...e, base, dots }));
      return r.error ? 'erro' : texts(r.score)[0];
    };
    it('pausa ou nota, inteira ou em parte', () => {
      expect(grow('C4/8 R/8 D4/4 E4/2', 0, 4)).toBe('C4/4 D4/4 E4/2');
      expect(grow('C4/8 F4/8 D4/4 E4/2', 0, 4)).toBe('C4/4 D4/4 E4/2');
      expect(grow('C4/4 D4/4 E4/2', 0, 2, 1)).toBe('C4/2. R/4');
      expect(grow('C4/4 D4/8 E4/8 F4/2', 0, 4, 1)).toBe('C4/4. E4/8 F4/2');
    });
    it('usa antes o espaço livre: encurtar e voltar não perde nada', () => {
      expect(grow('C4/4 D4/4 E4/4 F4/4', 0, 8)).toBe('C4/8 D4/4 E4/4 F4/4');
      expect(grow('C4/8 D4/4 E4/4 F4/4', 0, 4)).toBe('C4/4 D4/4 E4/4 F4/4');
    });
    it('não passa do compasso nem consome o que vem antes', () => {
      expect(grow('C4/2 D4/4 E4/4', 2, 2)).toBe('erro');
      const s = { ...score('C4/4'), time: '2/4' };
      expect(insertElement(s, { ...start, index: 0 }, note('D4', 2)).error).toBeTruthy();
      const full = { ...score('C4/4 E4/4'), time: '2/4' };
      expect(insertElement(full, { ...start, index: 0 }, note('D4', 2)).error).toBeTruthy();
      expect(texts(insertElement(full, { ...start, index: 0 }, note('D4')).score)).toEqual([
        'C4/4 D4/4',
      ]);
      expect(texts(insertElement(full, start, note('D4', 2)).score)).toEqual(['D4/2']);
    });
    it('no próximo compasso também, e a quiáltera entra por cima', () => {
      const r = insertElement(score('C4/1', 'D4/2 E4/2'), { ...start, index: 0 }, note('F4'));
      expect(texts(r.score)).toEqual(['C4/1', 'F4/4 R/4 E4/2']);
      expect(texts(insertTuplet(score('C4/2 D4/2'), start, 8).score)).toEqual([
        '3{R/8 R/8 R/8} R/4 D4/2',
      ]);
    });
    it('dentro da quiáltera, só as notas dela', () => {
      expect(grow('3{C4/8 D4/8 E4/8} F4/4 G4/2', 0, 4)).toBe('3{C4/4 E4/8} F4/4 G4/2');
      expect(grow('3{C4/8 D4/8 E4/8} F4/4 G4/2', 2, 4)).toBe('erro');
      expect(grow('3{C4/16 D4/8 E4/8} F4/4 G4/2', 0, 8)).toBe('3{C4/8 D4/8 E4/8} F4/4 G4/2');
      expect(grow('D4/4 3{C4/8 D4/8 E4/8} G4/2', 0, 4, 1)).toBe('D4/4. R/8 G4/2');
    });
    it('a ligadura não fica solta', () => {
      expect(grow('C4/4~ C4/4 D4/2', 0, 2)).toBe('C4/2 D4/2');
      expect(grow('C4/4~ C4/2.', 0, 2)).toBe('C4/2 R/2');
    });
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

  it('remover o compasso da troca de ritmo passa a troca para o seguinte', () => {
    const after = (first: string, second?: string) =>
      deleteMeasure(
        emptyScore({
          measures: [
            { notes: {}, rhythm: first },
            { notes: {}, ...(second ? { rhythm: second } : {}) },
          ],
        }),
        0,
      ).measures[0]!.rhythm;
    expect(after('style2 B fill')).toBe('style2 B');
    expect(after('style2', 'fill')).toBe('style2 fill');
    expect(after('style2 B', 'style1')).toBe('style1');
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

  describe('seleção, copiar e colar', () => {
    const at = (measure: number, index: number) => ({ measure, index });
    const all = (s: Score) => rangeBetween(s, start, at(0, 0), at(s.measures.length - 1, 99));

    it('seleciona entre dois pontos em qualquer ordem', () => {
      const s = score('C4/4 D4/4', '', 'E4/4 F4/4');
      expect(rangeBetween(s, start, at(2, 0), at(0, 1))).toEqual([at(0, 1), at(2, 0)]);
    });

    it('recortar e colar no mesmo lugar devolve a partitura', () => {
      const s = score('C4/4 D4/4 E4/4 F4/4');
      const items = [at(0, 1), at(0, 2)];
      const cut = silenceElements(s, start, items);
      expect(texts(cut.score)).toEqual(['C4/4 R/4 R/4 F4/4']);
      const back = pasteElements(cut.score, cut.caret, copyElements(s, start, items), true);
      expect(texts(back.score)).toEqual(texts(s));
    });

    it('cola por cima, atravessa a barra ligando e cria compasso', () => {
      const s = score('C4/2 D4/2');
      const r = pasteElements(s, { ...start, index: 1 }, copyElements(s, start, all(s)), false);
      expect(texts(r.score)).toEqual(['C4/2 D4/2', 'C4/2 D4/2']);
      const half = pasteElements(
        score('G4/4 A4/2.'),
        { ...start, index: 0 },
        copyElements(s, start, all(s)),
        false,
      );
      expect(texts(half.score)).toEqual(['G4/4 C4/2 D4/4~', 'D4/4']);
      // a sobra da nota coberta vira pausa
      const over = pasteElements(score('G4/1'), start, copyElements(s, start, [at(0, 0)]), false);
      expect(texts(over.score)).toEqual(['C4/2 R/2']);
    });

    it('quiáltera copiada em parte vai inteira, e grupos vizinhos não se misturam', () => {
      const s = score('3{C4/8 D4/8 E4/8} F4/4 G4/2');
      const clip = copyElements(s, start, [at(0, 0)]);
      const r = pasteElements(s, { ...start, index: 2 }, clip, false);
      expect(texts(r.score)).toEqual(['3{C4/8 D4/8 E4/8} 3{C4/8 R/8 R/8} G4/2']);
    });

    it('apagar fecha o espaço; silenciar não; a figura muda em todas', () => {
      const s = score('C4/4 D4/4 E4/4 F4/4');
      const items = [at(0, 0), at(0, 2)];
      expect(texts(removeElements(s, start, items).score)).toEqual(['D4/4 F4/4']);
      const rests = silenceElements(s, start, items).score;
      expect(texts(rests)).toEqual(['R/4 D4/4 R/4 F4/4']);
      expect(texts(silenceElements(rests, start, items).score)).toEqual(['D4/4 F4/4']);
      expect(texts(updateElements(s, start, items, (e) => ({ ...e, base: 8 })).score)).toEqual([
        'C4/8 D4/4 E4/8 F4/4',
      ]);
      expect(texts(updateElements(s, start, items, (e) => ({ ...e, base: 2 })).score)).toEqual([
        'C4/2 E4/2',
      ]);
      const last = [at(0, 3)];
      expect(updateElements(s, start, last, (e) => ({ ...e, base: 2 })).error).toBeTruthy();
    });
  });
});
