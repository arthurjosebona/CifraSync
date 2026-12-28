import { describe, expect, it } from 'vitest';

import { parseScore, parseVoices, pitchToMidi, type Score } from './score';
import { READING_INSTRUMENTS, scoreForReading } from './score-instrument';
import { buildTimeline } from './score-timeline';

const make = (measures: object[], over: object = {}): Score =>
  parseScore({
    key: 'C',
    time: '2/4',
    parts: [{ id: 'melodia', clef: 'treble' }],
    measures,
    ...over,
  }).score!;
const notes = (s: Score) => s.measures.map((m) => m.notes.melodia);
const tenor = { instrument: 'sax-tenor' };

describe('partitura para outro instrumento', () => {
  it('sax tenor lê um tom acima, com armadura e cifras', () => {
    const s = scoreForReading(
      make([
        { notes: { melodia: 'C5/4 C5/8 C#5/8' }, chords: 'C@1 C#@2.5' },
        { notes: { melodia: 'D5/4 D4/4' }, chords: 'D@1', key: 'G' },
        { notes: { melodia: 'A4/4 F5/4' }, chords: 'G7@1' },
      ]),
      tenor,
    );
    expect(s.key).toBe('D');
    expect(s.measures[1]!.key).toBe('A');
    expect(notes(s)).toEqual(['D5/4 D5/8 D#5/8', 'E5/4 E4/4', 'B4/4 G5/4']);
    expect(s.measures.map((m) => m.chords)).toEqual(['D@1 D#@2.5', 'E@1', 'A7@1']);
  });

  it('fica com a nota mais aguda e solta a ligadura que era só da de baixo', () => {
    const s = scoreForReading(
      make([
        { notes: { melodia: 'E4+C5/8 E4+C5/8~ E4+A4/8 G4/8 ; C4/2' } },
        { notes: { melodia: 'A4+C5/4 B4+D5/4~' } },
        { notes: { melodia: 'B4+D5/2' } },
      ]),
      { melodyOnly: true },
    );
    expect(notes(s)).toEqual(['C5/8 C5/8 A4/8 G4/8', 'C5/4 D5/4~', 'D5/2']);
  });

  it('a letra continua embaixo das mesmas notas', () => {
    const s = scoreForReading(
      make([
        { notes: { melodia: 'E4+C5/8 E4+C5/8~ E4+A4/8 G4/8' }, lyrics: { melodia: 'Zi- que za-' } },
      ]),
      { melodyOnly: true },
    );
    expect(s.measures[0]!.lyrics!.melodia).toBe('Zi- que _ za-');
  });

  it('todo instrumento soa a mesma nota, a menos de oitavas, e cabe na região dele', () => {
    const s = make([{ notes: { melodia: 'D4/8 Bb4/8 F#4/8 G5/8' } }]);
    const midis = (x: Score) => buildTimeline(x).notes.map((n) => n.midi);
    for (const i of READING_INSTRUMENTS) {
      const written = midis(scoreForReading(s, { instrument: i.id }));
      const away = written.map((m, k) => m - i.written - midis(s)[k]!);
      expect(new Set(away).size).toBe(1);
      expect(Math.abs(away[0]! % 12)).toBe(0);
      expect(written.every((m) => m >= i.range[0] && m <= i.range[1])).toBe(true);
    }
  });

  it('a oitava pode ser mudada, e a clave vira a de sol', () => {
    const s = make([{ notes: { melodia: 'C2/4 G2/4' } }], {
      parts: [{ id: 'melodia', clef: 'bass' }],
    });
    const top = (o: number) =>
      pitchToMidi(
        parseVoices(scoreForReading(s, { ...tenor, octave: o }).measures[0]!.notes.melodia)
          .voices[0]![0]!.pitches[0]!,
      );
    expect(scoreForReading(s, tenor).parts[0]!.clef).toBe('treble');
    expect(top(1) - top(0)).toBe(12);
  });

  it('mantém quiálteras e pausas, e sem opções devolve a mesma partitura', () => {
    const s = make([{ notes: { melodia: '3{C5/8 R/8 E5/8} R/4' } }]);
    expect(notes(scoreForReading(s, tenor))).toEqual(['3{D5/8 R/8 F#5/8} R/4']);
    expect(scoreForReading(s, {})).toBe(s);
  });
});
