import { describe, expect, it } from 'vitest';

import { chordsAsText, placeChords, removeChord, shiftChord, tidyChord } from './score-chords';

const four = { num: 4, den: 4 };
const three = { num: 3, den: 4 };

describe('cifras digitadas no compasso', () => {
  it('a primeira entra no começo e a segunda no meio', () => {
    expect(placeChords('G', undefined, four)).toBe('G@1');
    expect(placeChords('G D/F#', undefined, four)).toBe('G@1 D/F#@3');
    expect(placeChords('G D Em C', undefined, four)).toBe('G@1 D@2 Em@3 C@4');
  });

  it('acrescentar com espaço não tira do lugar a que já estava', () => {
    expect(placeChords('G D', 'G@1', four)).toBe('G@1 D@3');
    expect(placeChords('G Am D', 'G@1 D@3', four)).toBe('G@1 Am@2 D@3');
    expect(placeChords('Em G', 'G@3', four)).toBe('Em@1 G@3');
  });

  it('trocar o nome mantém o tempo', () => {
    expect(placeChords('Em D', 'G@1 D@4', four)).toBe('Em@1 D@4');
  });

  it('respeita o tempo clicado e o escrito com @', () => {
    expect(placeChords('G D', 'G@1', four, 4)).toBe('G@1 D@4');
    expect(placeChords('G D', 'G@1', four, 1)).toBe('G@1 D@3');
    expect(placeChords('G D@2', undefined, four)).toBe('G@1 D@2');
  });

  it('nunca sai do compasso nem repete tempo, por mais cifras que haja', () => {
    for (const time of [four, three])
      for (let n = 1; n <= 12; n++) {
        const text = placeChords(Array(n).fill('C').join(' '), undefined, time);
        const beats = text.split(' ').map((c) => Number(c.split('@')[1]));
        expect(beats).toHaveLength(n);
        expect(new Set(beats).size).toBe(n);
        expect(beats[0]).toBe(1);
        expect(Math.max(...beats)).toBeLessThan(time.num + 1);
      }
  });

  it('apagar o texto apaga as cifras', () => {
    expect(placeChords('  ', 'G@1 D@3', four)).toBe('');
  });

  it('arruma maiúsculas só do que é acorde', () => {
    expect(['am7', 'd/f#', 'bb', 'solo'].map(tidyChord)).toEqual(['Am7', 'D/F#', 'Bb', 'solo']);
  });
});

describe('uma cifra selecionada', () => {
  it('sai sozinha', () => {
    expect(removeChord('G@1 D@3', 0)).toBe('D@3');
    expect(removeChord('G@1', 0)).toBe('');
    expect(chordsAsText('D@3 G@1')).toBe('G D');
  });
  it('anda sem passar da vizinha nem sair do compasso', () => {
    expect(shiftChord('G@1 D@3', 1, 1, four)).toBe('G@1 D@4');
    expect(shiftChord('G@1 D@2', 0, 1, four)).toBe('G@1 D@2');
    expect(shiftChord('G@1 D@4', 1, 1, four)).toBe('G@1 D@4');
    expect(shiftChord('G@1', 0, -1, four)).toBe('G@1');
  });
});
