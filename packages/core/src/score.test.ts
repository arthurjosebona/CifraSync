import { describe, expect, it } from 'vitest';

import {
  beatTicks,
  elementsTicks,
  emptyScore,
  formatVoices,
  parseScore,
  parseVoice,
  parseVoices,
  pitchToMidi,
  PPQ,
  stringifyScore,
  type Score,
  type ScoreMeasure,
} from './score';
import {
  barAt,
  bpmTimeMap,
  buildTimeline,
  steadySync,
  syncedTimeMap,
  syncScale,
  tickToTime,
  timeToTick,
  unrollMeasures,
} from './score-timeline';
import { transposeScore } from './score-transpose';

const withMeasures = (measures: Partial<ScoreMeasure>[], over: Partial<Score> = {}): Score =>
  emptyScore({ measures: measures.map((m) => ({ notes: {}, ...m })), ...over });
const mel = (text: string) => ({ notes: { melodia: text } });

describe('notação das notas', () => {
  it('lê alturas, durações, pausas, acordes, ligaduras e quiálteras', () => {
    const { elements, errors } = parseVoice('C4/4 F#5/8. Bb3/16~ R/4 C4+E4+G4/2 3{C4/8 D4/8 E4/8}');
    expect(errors).toEqual([]);
    expect(elements).toHaveLength(8);
    expect(pitchToMidi(elements[0]!.pitches[0]!)).toBe(60);
    expect(pitchToMidi(elements[1]!.pitches[0]!)).toBe(78);
    expect(elements[2]!.tie).toBe(true);
    expect(elements[3]!.pitches).toEqual([]);
    expect(elements[4]!.pitches).toHaveLength(3);
    // 1 + 0,75 + 0,25 + 1 + 2 + 1 tempos
    expect(elementsTicks(elements)).toBe(6 * PPQ);
  });

  it('escreve de volta o mesmo texto', () => {
    const text = 'C4/4 3{F#5/8 R/8 Bb3/8} 3{C4/8 D4/8 E4/8} D4/4.~ ; C3+E3/1';
    expect(formatVoices(parseVoices(text).voices)).toBe(text);
  });

  it('aponta o que não entende sem perder o resto', () => {
    const { elements, errors } = parseVoice('C4/4 H4/4 D4/3 E4/4 3{C4/8');
    expect(elements).toHaveLength(3);
    expect(errors).toHaveLength(3);
  });
});

describe('parseScore', () => {
  it('aceita a resposta da IA com texto e cerca de código em volta', () => {
    const { score, issues } = parseScore(
      'Aqui está:\n```json\n{"measures":[{"notes":"C4/1"}]}\n```\nPronto!',
    );
    expect(issues).toEqual([]);
    expect(score!.measures[0]!.notes).toEqual({ melodia: 'C4/1' });
    expect(score!.time).toBe('4/4');
  });

  it('avisa compasso com a conta errada, menos na anacruse', () => {
    const { issues } = parseScore({
      measures: [{ notes: 'G4/4', partial: true }, { notes: 'C4/2 D4/4' }, { notes: 'C4/1 C4/4' }],
    });
    expect(issues.map((i) => [i.level, i.measure])).toEqual([
      ['warning', 1],
      ['warning', 2],
    ]);
  });

  it('recusa outro formato, versão futura e partitura vazia', () => {
    expect(parseScore('oi').score).toBeNull();
    expect(parseScore({ format: 'cifrasync-backup', measures: [{}] }).score).toBeNull();
    expect(parseScore({ version: 2, measures: [{}] }).score).toBeNull();
    expect(parseScore({ measures: [] }).score).toBeNull();
  });

  it('stringify → parse preserva a partitura', () => {
    const score = withMeasures(
      [
        { ...mel('C4/1'), chords: 'C@1', lyrics: { melodia: ['Oi', 'Ai'] }, repeatStart: true },
        { ...mel('D4/1'), repeatEnd: 3, ending: '1,2', jump: 'DC al Fine', fine: true },
      ],
      { playback: { points: [{ bar: 1, time: 2.5 }], file: 'a.mp3' }, beatUnit: '4' },
    );
    expect(parseScore(stringifyScore(score))).toEqual({ score, issues: [] });
  });
});

describe('repetições', () => {
  const order = (ms: Partial<ScoreMeasure>[]) => unrollMeasures(withMeasures(ms)).join('');

  it('ritornelo simples, com número de vezes e sem início marcado', () => {
    expect(order([{}, { repeatStart: true }, { repeatEnd: true }, {}])).toBe('012123');
    expect(order([{ repeatEnd: 3 }, {}])).toBe('0001');
    expect(order([{ repeatEnd: true }, { repeatEnd: true }])).toBe('0011');
  });

  it('casas 1 e 2, inclusive casa "1,2" com 3 vezes', () => {
    expect(order([{}, { ending: '1', repeatEnd: true }, { ending: '2' }, {}])).toBe('01023');
    expect(order([{}, { ending: '1,2', repeatEnd: true }, { ending: '3' }, {}])).toBe('0101023');
    // depois das casas, uma repetição nova começa do zero
    expect(
      order([{}, { ending: '1', repeatEnd: true }, { ending: '2' }, {}, { repeatEnd: true }]),
    ).toBe('010234' + '34');
  });

  it('D.C. al Fine, D.S. al Coda e D.C. pela última casa', () => {
    expect(order([{}, { fine: true }, { jump: 'DC al Fine' }])).toBe('01201');
    expect(
      order([{}, { segno: true }, { toCoda: true }, { jump: 'DS al Coda' }, { coda: true }]),
    ).toBe('0123124');
    expect(order([{}, { ending: '1', repeatEnd: true }, { ending: '2' }, { jump: 'DC' }])).toBe(
      '01023' + '023',
    );
  });
});

describe('linha do tempo', () => {
  it('junta notas ligadas, inclusive entre compassos', () => {
    const t = buildTimeline(withMeasures([mel('C4/2 C4/2~'), mel('C4/4 D4/2.')]));
    expect(t.notes.map((n) => [n.midi, n.start / PPQ, n.duration / PPQ])).toEqual([
      [60, 0, 2],
      [60, 2, 3],
      [62, 5, 3],
    ]);
  });

  it('anacruse dura só o escrito e o acento cai no compasso seguinte', () => {
    const t = buildTimeline(withMeasures([{ ...mel('G4/4'), partial: true }, mel('C4/1')]));
    expect(t.bars.map((b) => b.length / PPQ)).toEqual([1, 4]);
    expect(t.clicks.map((c) => c.accent)).toEqual([false, true, false, false, false]);
  });

  it('6/8 conta dois tempos por compasso', () => {
    expect(beatTicks({ num: 6, den: 8 })).toBe(PPQ * 1.5);
    const score = withMeasures([{}], { time: '6/8', bpm: 60 });
    const t = buildTimeline(score);
    expect(t.clicks).toHaveLength(2);
    expect(tickToTime(bpmTimeMap(score, t, 60), t.end)).toBeCloseTo(2);
  });

  it('segue o BPM da música e escala as mudanças de andamento', () => {
    const score = withMeasures([{}, { bpm: 60 }], { bpm: 120 });
    const t = buildTimeline(score);
    expect(tickToTime(bpmTimeMap(score, t, 120), t.end)).toBeCloseTo(2 + 4);
    expect(tickToTime(bpmTimeMap(score, t, 60), t.end)).toBeCloseTo(4 + 8);
    const map = bpmTimeMap(score, t, 120);
    expect(barAt(t, timeToTick(map, 2.5))).toBe(1);
  });
});

describe('sincronia com o playback', () => {
  const score = withMeasures([{}, {}, {}, {}], { bpm: 120 }); // 2 s por compasso
  const t = buildTimeline(score);
  const nominal = bpmTimeMap(score, t, 120);
  const at = (points: { bar: number; time: number }[]) => {
    const map = syncedTimeMap(nominal, t, points);
    return [...t.bars.map((b) => tickToTime(map, b.start)), tickToTime(map, t.end)];
  };

  it('um ponto desloca; sem pontos segue o BPM', () => {
    expect(at([])).toEqual([0, 2, 4, 6, 8]);
    expect(at([{ bar: 1, time: 5 }])).toEqual([5, 7, 9, 11, 13]);
    expect(at([{ bar: 2, time: 5 }])).toEqual([3, 5, 7, 9, 11]);
  });

  it('vários pontos acompanham a gravação e projetam o andamento médio', () => {
    const points = [
      { bar: 1, time: 10 },
      { bar: 2, time: 12.5 },
      { bar: 3, time: 16 },
    ];
    expect(at(points)).toEqual([10, 12.5, 16, 19, 22]);
    expect(syncScale(nominal, t, points)).toBeCloseTo(1.5);
    const map = syncedTimeMap(nominal, t, points);
    expect(timeToTick(map, 12.5)).toBeCloseTo(t.bars[1]!.start);
  });

  it('marcas tremidas viram BPM inteiro e não se soltam até o fim', () => {
    const long = withMeasures(
      Array.from({ length: 100 }, () => mel('C4/1')),
      { bpm: 120 },
    );
    const line = buildTimeline(long);
    // gravação em 80 BPM (3 s por compasso) começando em 1,5 s, com erro de até 60 ms no toque
    const taps = [40, -60, 20, 55, -45, 10, -30, 60].map((ms, i) => ({
      bar: i + 1,
      time: 1.5 + i * 3 + ms / 1000,
    }));
    const steady = steadySync(long, line, taps)!;
    expect(steady.bpm).toBe(80);
    expect(Math.abs(steady.start - 1.5)).toBeLessThan(0.02);
    const map = syncedTimeMap(bpmTimeMap(long, line, 80), line, [{ bar: 1, time: steady.start }]);
    expect(Math.abs(tickToTime(map, line.end) - 301.5)).toBeLessThan(0.02);
    expect(steadySync(long, line, taps.slice(0, 1))).toBeNull();
  });

  it('o BPM da gravação é guardado no JSON', () => {
    const synced = { ...score, playback: { points: [{ bar: 1, time: 1.5 }], bpm: 80 } };
    expect(parseScore(stringifyScore(synced)).score!.playback).toEqual(synced.playback);
    const bad = { ...synced, playback: { ...synced.playback, bpm: 9000 } };
    expect(parseScore(stringifyScore(bad)).score!.playback).not.toHaveProperty('bpm');
  });

  it('ignora pontos fora de ordem ou de compassos que não existem', () => {
    expect(
      at([
        { bar: 1, time: 5 },
        { bar: 2, time: 4 },
        { bar: 99, time: 50 },
      ]),
    ).toEqual([5, 7, 9, 11, 13]);
  });
});

describe('som de arquivo', () => {
  const sound = { file: 'abc', fileName: 'Pacote.sf2', preset: '0:0:21', name: 'Acordeon' };
  const withSound = (s: unknown) => ({
    parts: [{ id: 'melodia', instrument: 'organ', sound: s }],
    measures: [{ notes: 'C4/1' }],
  });

  it('vai e volta no JSON e sobrevive à transposição', () => {
    const { score, issues } = parseScore(withSound(sound));
    expect(issues).toEqual([]);
    expect(score!.parts[0]).toMatchObject({ instrument: 'organ', sound });
    const again = parseScore(stringifyScore(transposeScore(score!, 2))).score!;
    expect(again.parts[0]!.sound).toEqual(sound);
  });

  it('referência inválida é ignorada e fica o som do app', () => {
    for (const bad of [null, 'x', {}, { ...sound, preset: '21' }, { ...sound, file: '' }]) {
      const part = parseScore(withSound(bad)).score!.parts[0]!;
      expect(part.instrument).toBe('organ');
      expect(part).not.toHaveProperty('sound');
    }
  });
});

describe('transposição', () => {
  it('mantém o desenho e usa a grafia do novo tom', () => {
    const score = withMeasures([{ ...mel('G4/4 B4/4 D5/4 F#5/4'), chords: 'G@1 D/F#@3' }], {
      key: 'G',
    });
    const up = transposeScore(score, 3);
    expect(up.key).toBe('Bb');
    expect(up.measures[0]!.notes.melodia).toBe('Bb4/4 D5/4 F5/4 A5/4');
    expect(up.measures[0]!.chords).toBe('Bb@1 F/A@3');
    expect(transposeScore(score, -2).measures[0]!.notes.melodia).toBe('F4/4 A4/4 C5/4 E5/4');
  });

  it('soa exatamente o intervalo pedido em qualquer tom', () => {
    const score = withMeasures([mel('C4/8 C#4/8 Eb4/8 F#4/8 Ab4/8 B4/8 Bb4/8 E4/8')]);
    const midis = (s: Score) => buildTimeline(s).notes.map((n) => n.midi);
    for (let n = -11; n <= 11; n++)
      expect(midis(transposeScore(score, n))).toEqual(midis(score).map((m) => m + n));
  });
});
