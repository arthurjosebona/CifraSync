import { describe, expect, it } from 'vitest';

import { buildBacking, styleChordType, type BackingOptions } from './backing';
import { parseChord } from './chords';
import { formatRhythmMarks, parseRhythmMarks, rhythmMarksLabel } from './rhythm-marks';
import { emptyScore, parseScore, PPQ, stringifyScore, type ScoreMeasure } from './score';
import { buildTimeline } from './score-timeline';
import { transposeScore } from './score-transpose';
import { parseStyle, StyleError } from './style';
import { buildStyleFile, sampleStyle } from './style.fixture';

const style = parseStyle(sampleStyle());

function play(measures: Partial<ScoreMeasure>[], o: BackingOptions = {}, time = '4/4', key = 'C') {
  const score = emptyScore({ time, key, measures: measures.map((m) => ({ notes: {}, ...m })) });
  const timeline = buildTimeline(score);
  const backing = buildBacking(style, score, timeline, o);
  const on = (channel: number) =>
    backing.notes
      .filter((n) => n.line.startsWith(`ritmo:${channel}:`))
      .map((n) => ({ ...n, beat: n.start / PPQ, beats: n.duration / PPQ }));
  /** Tambores ouvidos em cada compasso. */
  const drums = timeline.bars.map((b) =>
    on(9)
      .filter((n) => n.start >= b.start && n.start < b.start + b.length)
      .map((n) => n.midi),
  );
  return { backing, drums, bass: on(10), chords: on(11) };
}
const pcs = (notes: { midi: number }[]) => [...new Set(notes.map((n) => n.midi % 12))].sort();

describe('leitura do ritmo', () => {
  it('lê trechos, compasso, BPM e sons', () => {
    expect(style.time).toEqual({ num: 4, den: 4 });
    expect(style.bpm).toBe(120);
    expect(style.name).toBe('Teste');
    expect(Object.keys(style.sections)).toContain('Fill In BA');
    expect(style.sections['Main A']!.length).toBe(8 * PPQ);
    const [drums, bass, guitar] = style.sections['Main A']!.tracks;
    expect(drums!.voice).toEqual({ drum: true, program: 0 });
    expect(bass!.voice).toEqual({ drum: false, program: 33 });
    expect(guitar!.notes[0]).toMatchObject({ tick: 0, midi: 60, velocity: 100 });
  });

  it('recusa o que não é ritmo', () => {
    expect(() => parseStyle(new Uint8Array([1, 2, 3]))).toThrow(StyleError);
    expect(() => parseStyle(sampleStyle().slice(0, 60))).toThrow(StyleError);
  });
});

describe('acompanhamento pelos acordes', () => {
  it('baixo e acordes seguem a cifra', () => {
    const { bass, chords } = play([{ chords: 'G@1' }, { chords: 'Am@1' }]);
    expect(bass.map((n) => n.midi % 12)).toEqual([7, 2, 9, 4]);
    expect(pcs(chords.filter((n) => n.beat < 4))).toEqual([11, 2, 7]);
    expect(pcs(chords.filter((n) => n.beat >= 4))).toEqual([0, 4, 9]);
  });

  it('os acordes ficam na mesma região e não perdem a terça nem a sétima', () => {
    for (const c of ['D7', 'Bb', 'F#m7(b5)', 'Ebm', 'B7M']) {
      const { chords } = play([{ chords: `${c}@1` }]);
      for (const n of chords) expect(Math.abs(n.midi - 64)).toBeLessThanOrEqual(10);
      const root = parseChord(c)!.root.pc;
      const third = /m/.test(c) ? 3 : 4;
      expect(pcs(chords)).toContain((root + third) % 12);
    }
  });

  it('a barra na cifra muda o baixo', () => {
    const { bass, chords } = play([{ chords: 'G/B@1' }]);
    expect(bass[0]!.midi % 12).toBe(11);
    expect(pcs(chords)).toEqual([11, 2, 7]);
  });

  it('a nota que atravessa a troca de acorde muda junto', () => {
    const { chords } = play([{ chords: 'C@1 F@2' }]);
    const early = chords.filter((n) => n.beat < 1);
    expect(early.every((n) => n.beat + n.beats <= 2)).toBe(true);
    expect(pcs(chords.filter((n) => n.beat === 1))).toEqual([5, 9]);
    // o dó é comum aos dois acordes: não ataca de novo
    expect(early.find((n) => n.midi % 12 === 0)!.beats).toBeCloseTo(1.9);
  });

  it('acorde que o app não entende mantém o anterior; N.C. cala a harmonia', () => {
    const { bass, drums } = play([{ chords: 'G@1' }, { chords: '???@1' }, { chords: 'N.C.@1' }]);
    expect(bass.filter((n) => n.beat >= 4 && n.beat < 8)[0]!.midi % 12).toBe(7);
    expect(bass.filter((n) => n.beat >= 8)).toEqual([]);
    expect(drums[2]).toHaveLength(4);
  });

  it('sem cifra nenhuma, só a bateria toca', () => {
    const { bass, chords, drums } = play([{}, {}]);
    expect(bass).toEqual([]);
    expect(chords).toEqual([]);
    expect(drums.flat()).toHaveLength(8);
  });

  it('acompanha o tom da partitura', () => {
    const score = emptyScore({ measures: [{ notes: {}, chords: 'G@1', rhythm: 'B fill' }] });
    const up = transposeScore(score, 2);
    expect(up.measures[0]!.rhythm).toBe('B fill');
    const b = buildBacking(style, up, buildTimeline(up));
    expect(b.notes.find((n) => n.line.startsWith('ritmo:10'))!.midi % 12).toBe(9);
  });

  it('canal que só toca com alguns tipos de acorde', () => {
    const only = parseStyle(
      buildStyleFile({
        channels: [{ src: 11, dst: 11, name: 'Menor', ntr: 1, ntt: 2, chordTypes: [8, 10] }],
        sections: [{ name: 'Main A', beats: 4, notes: [{ ch: 11, at: 0, dur: 1, midi: 60 }] }],
      }),
    );
    const at = (chord: string) => {
      const s = emptyScore({ measures: [{ notes: {}, chords: chord }] });
      return buildBacking(only, s, buildTimeline(s)).notes.length;
    };
    expect(at('C@1')).toBe(0);
    expect(at('Cm@1')).toBe(1);
    expect(at('Cm7@1')).toBe(1);
  });

  it.each([
    ['C', 0],
    ['C7M', 2],
    ['Am7', 10],
    ['Bm7(b5)', 11],
    ['B°', 17],
    ['G7', 19],
    ['A7(4)', 20],
    ['E7(b9)', 25],
    ['D4', 32],
    ['A5', 31],
  ])('tipo de %s', (chord, type) => expect(styleChordType(parseChord(chord)!)).toBe(type));
});

describe('trechos e marcações', () => {
  const four = [{ chords: 'C@1' }, {}, {}, {}];
  const mark = (at: Record<number, string>, n = 4) =>
    Array.from({ length: n }, (_, i) => ({
      ...(four[i] ?? {}),
      ...(at[i] ? { rhythm: at[i] } : {}),
    }));

  it('o trecho vale até a próxima troca', () => {
    const { drums } = play(mark({ 1: 'B', 3: 'A' }));
    expect(drums.map((d) => d[0])).toEqual([42, 51, 51, 42]);
  });

  it('variação que o ritmo não tem usa a mais próxima', () => {
    expect(play(mark({ 0: 'D' })).drums[0]![0]).toBe(51);
  });

  it('introdução passa para o trecho principal e o final termina em silêncio', () => {
    const { drums, bass } = play(mark({ 0: 'intro', 2: 'ending' }), { part: 'B' });
    expect(drums.map((d) => d[0])).toEqual([39, 51, 57, undefined]);
    expect(bass.every((n) => n.beat < 12)).toBe(true);
  });

  it('virada vai para o trecho seguinte; breque tem o seu', () => {
    const { drums } = play(mark({ 0: 'fill', 1: 'B fill', 2: 'A', 3: 'break' }));
    expect(drums.map((d) => d[0])).toEqual([47, 45, 42, 37]);
  });

  it('virada automática antes de cada seção', () => {
    const measures = [{ chords: 'C@1' }, {}, { section: 'Refrão' }, {}];
    expect(play(measures, { autoFill: true }).drums.map((d) => d[0])).toEqual([42, 45, 42, 42]);
    expect(play(measures).drums.map((d) => d[0])).toEqual([42, 42, 42, 42]);
  });

  it('pausa cala tudo até a volta', () => {
    const { drums, chords } = play(mark({ 1: 'stop@2 go@4' }));
    expect(drums[1]).toHaveLength(2);
    expect(chords.filter((n) => n.beat > 4 && n.beat < 7)).toEqual([]);
    // o acorde que soava é cortado na pausa
    expect(chords.filter((n) => n.beat === 4).every((n) => n.beats === 1)).toBe(true);
  });

  it('ataque com prato é curto; manter soa até o fim do compasso', () => {
    const hit = play(mark({ 1: 'hit+@1' }));
    expect(hit.drums[1]).toEqual([36, 49]);
    expect(hit.chords.filter((n) => n.beat >= 4 && n.beat < 8).every((n) => n.beats < 0.5)).toBe(
      true,
    );
    const hold = play(mark({ 1: 'hold@1' }));
    expect(hold.chords.filter((n) => n.beat === 4).map((n) => n.beats)).toEqual([4, 4, 4]);
    expect(hold.bass.filter((n) => n.beat === 4)[0]!.midi % 12).toBe(0);
  });

  it('manter em compassos seguidos não ataca de novo, a não ser que o acorde mude', () => {
    const same = play(mark({ 1: 'hold@1', 2: 'hold@1' }));
    expect(same.bass.filter((n) => n.beat >= 4 && n.beat < 12).map((n) => n.beats)).toEqual([8]);
    const other = play([
      { chords: 'C@1' },
      { rhythm: 'hold@1' },
      { chords: 'F@1', rhythm: 'hold@1' },
    ]);
    expect(other.bass.filter((n) => n.beat >= 4).map((n) => n.midi % 12)).toEqual([0, 5]);
  });

  it('prato solto não para o ritmo', () => {
    expect(play(mark({ 1: 'crash@1' })).drums[1]!.sort()).toEqual([42, 42, 42, 42, 49]);
  });

  it('segue as repetições da partitura', () => {
    const { drums } = play([
      { chords: 'C@1', repeatStart: true },
      { rhythm: 'B', repeatEnd: true },
      { rhythm: 'A' },
    ]);
    expect(drums.map((d) => d[0])).toEqual([42, 51, 51, 51, 42]);
  });

  it('ritmo 4/4 em música 2/4 ocupa dois compassos', () => {
    const { bass, drums } = play([{ chords: 'C@1' }, {}, {}, {}], {}, '2/4');
    expect(bass.map((n) => n.midi % 12)).toEqual([0, 7, 0, 7]);
    expect(drums.map((d) => d.length)).toEqual([2, 2, 2, 2]);
  });

  it('compasso que não encaixa usa um compasso do ritmo por vez', () => {
    const { drums, bass } = play([{ chords: 'C@1' }, {}], {}, '3/4');
    expect(drums.map((d) => d.length)).toEqual([3, 3]);
    expect(bass[0]!.beat).toBe(0);
    expect(play([{ chords: 'C@1' }], {}, '6/4').drums[0]).toHaveLength(6);
  });

  it('compasso incompleto no meio da música não desloca o ritmo dos seguintes', () => {
    const part = emptyScore().parts[0]!.id;
    const short = (notes: string) => ({ partial: true, notes: { [part]: notes } });
    const beats = (measures: Partial<ScoreMeasure>[]) =>
      play([{ chords: 'C@1' }, ...measures, {}, {}]).bass.map((n) => n.beat);
    // sozinho, com um tempo só: o compasso seguinte recomeça no primeiro tempo do ritmo
    expect(beats([short('C5/4')])).toEqual([0, 2, 4, 5, 7, 9, 11]);
    // dois pedaços que se completam (repetição com anacruse) valem um compasso
    expect(beats([short('C5/4 C5/4 C5/4'), short('C5/4')])).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
  });

  it('entra depois da anacruse', () => {
    const { drums } = play([{ partial: true, notes: { melodia: 'G4/4' } }, { chords: 'C@1' }]);
    expect(drums.map((d) => d.length)).toEqual([0, 4]);
  });
});

describe('texto das marcações', () => {
  it('ida e volta, e rótulo', () => {
    const text = 'B fill hit+@1 go@2.5';
    expect(formatRhythmMarks(parseRhythmMarks(text))).toBe(text);
    expect(rhythmMarksLabel(text)).toBe('Ritmo B · Virada · Ataque+prato · Volta 2,5');
    expect(parseRhythmMarks('xyz hold').unknown).toEqual(['xyz', 'hold']);
  });

  it('a partitura guarda a marcação e avisa do que não entende', () => {
    const score = emptyScore({ measures: [{ notes: {}, rhythm: 'B fill' }] });
    expect(parseScore(stringifyScore(score)).score!.measures[0]!.rhythm).toBe('B fill');
    const bad = parseScore({ ...score, measures: [{ rhythm: 'virar' }] });
    expect(bad.issues[0]!.message).toMatch(/virar/);
  });
});

describe('troca de ritmo no meio da música', () => {
  const twoFour = (drum: number) =>
    parseStyle(
      buildStyleFile({
        time: [2, 4],
        voices: { 9: [127, 0] },
        channels: [{ src: 9, dst: 9, name: 'Drums', ntr: 1, ntt: 0 }],
        sections: [
          {
            name: 'Main A',
            beats: 4,
            notes: [0, 1, 2, 3].map((at) => ({ ch: 9, at, dur: 0.25, midi: drum + at })),
          },
          { name: 'Fill In AA', beats: 2, notes: [{ ch: 9, at: 0, dur: 0.25, midi: 60 }] },
        ],
      }),
    );
  const waltz = parseStyle(
    buildStyleFile({
      time: [3, 4],
      voices: { 9: [127, 0] },
      channels: [{ src: 9, dst: 9, name: 'Drums', ntr: 1, ntt: 0 }],
      sections: [
        {
          name: 'Main A',
          beats: 3,
          notes: [0, 1, 2].map((at) => ({ ch: 9, at, dur: 0.25, midi: 50 + at })),
        },
      ],
    }),
  );
  const measures: Partial<ScoreMeasure>[] = [
    {},
    {},
    {},
    { time: '3/4', rhythm: 'style2' },
    {},
    { time: '2/4', rhythm: 'style1' },
    {},
  ];
  const run = (o: BackingOptions, list = measures, main: typeof style | null = twoFour(40)) => {
    const score = emptyScore({ time: '2/4', measures: list.map((m) => ({ notes: {}, ...m })) });
    const timeline = buildTimeline(score);
    const backing = buildBacking(main, score, timeline, o);
    const bars = timeline.bars.map((b) =>
      backing.notes
        .filter((n) => n.start >= b.start && n.start < b.start + b.length)
        .map((n) => [n.midi, (n.start - b.start) / PPQ]),
    );
    return { backing, bars };
  };
  const march = [
    [40, 0],
    [41, 1],
  ];
  const march2 = [
    [42, 0],
    [43, 1],
  ];
  const three = [
    [50, 0],
    [51, 1],
    [52, 2],
  ];

  it('2/4, 3/4 e 2/4 de novo: cada ritmo entra do começo, no tempo 1', () => {
    const { bars, backing } = run({ others: { 2: { style: waltz } } });
    expect(bars).toEqual([march, march2, march, three, three, march, march2]);
    expect(backing.lines.map((l) => [l.slot, l.id])).toEqual([
      [1, 'ritmo:9:k0'],
      [2, 'ritmo2:9:k0'],
    ]);
  });

  it('sem o arquivo do segundo ritmo o trecho cala; sem o do principal, só ele cala', () => {
    const quiet = run({ others: { 2: { style: null } } }).bars.map((b) => b.length);
    expect(quiet).toEqual([2, 2, 2, 0, 0, 2, 2]);
    const onlyWaltz = run({ others: { 2: { style: waltz } } }, measures, null).bars;
    expect(onlyWaltz.map((b) => b.length)).toEqual([0, 0, 0, 3, 3, 0, 0]);
  });

  it('número sem ritmo definido segue no principal', () => {
    expect(run({}).backing.lines.every((l) => l.slot === 1)).toBe(true);
  });

  it('virada automática antes da troca', () => {
    const { bars } = run({ autoFill: true, others: { 2: { style: waltz } } });
    expect(bars[2]).toEqual([[60, 0]]);
    expect(bars[3]).toEqual(three);
  });

  it('na repetição, cada compasso volta com o ritmo que tem na folha', () => {
    const list: Partial<ScoreMeasure>[] = [
      { repeatStart: true },
      { time: '3/4', rhythm: 'style2', repeatEnd: 2 } as Partial<ScoreMeasure>,
    ];
    const { bars } = run({ others: { 2: { style: waltz } } }, list);
    expect(bars).toEqual([march, three, march, three]);
  });

  it('a marcação sobrevive à leitura e à escrita, e aparece na partitura', () => {
    expect(formatRhythmMarks(parseRhythmMarks('style2 B fill'))).toBe('style2 B fill');
    expect(parseRhythmMarks('style12').unknown).toEqual(['style12']);
    expect(rhythmMarksLabel('style2 fill')).toBe('2º ritmo · Virada');
  });
});
