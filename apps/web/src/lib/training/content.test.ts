import { checkScore, formatPitch } from '@cifrasync/core';
import { describe, expect, it } from 'vitest';

import { buildPlan } from '../singing';
import {
  builtInScore,
  CONTENT,
  getItem,
  getTechnique,
  getVideo,
  itemPassage,
  itemPlan,
  line,
  requiredOf,
  scoreFinder,
  trainingScores,
} from './content';
import { fitShift, itemRange, noteOf, suggestHome, tonicName } from './tone';

const none = scoreFinder([]);
const { itens, trilhas, tecnicas, videos, partituras } = CONTENT;
const tracks = [...trilhas.reforco, ...trilhas.padrao, ...trilhas.etapa2];
const embedded = Object.entries(partituras).filter(([, p]) => p.origem === 'embutida');

describe('conteúdo do treino', () => {
  it('não repete ids', () => {
    for (const list of [itens, tecnicas, videos, tracks, CONTENT.extras, CONTENT.aquecimentos]) {
      const ids = list.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('só aponta para o que existe', () => {
    for (const i of itens) {
      expect(CONTENT.fichas[i.ficha], i.id).toBeTruthy();
      expect(partituras[i.partitura], i.id).toBeTruthy();
      if (i.facilita) expect(getItem(i.facilita), i.id).toBeTruthy();
    }
    for (const t of tracks) {
      for (const id of [...t.novo, ...t.misturar, ...t.contra])
        if (id !== 'maisFraco' && id !== 'sorteio')
          expect(getItem(id), `${t.id} ${id}`).toBeTruthy();
      expect(getTechnique(t.tecnica), t.id).toBeTruthy();
      expect(t.novo.length).toBeLessThanOrEqual(CONTENT.parametros.novosPorSessao);
    }
    for (const t of tecnicas) {
      for (const v of t.videos) expect(getVideo(v), `${t.id} ${v}`).toBeTruthy();
      for (const id of t.pratica) expect(getItem(id), `${t.id} ${id}`).toBeTruthy();
    }
    for (const p of CONTENT.problemas)
      for (const id of p.tecnicas) expect(getTechnique(id), `${p.id} ${id}`).toBeTruthy();
    for (const id of Object.keys(CONTENT.dicas.porFicha))
      expect(CONTENT.fichas[id], id).toBeTruthy();
    for (const id of CONTENT.tecnicasEtapa0) expect(getTechnique(id)).toBeTruthy();
  });

  it('as trilhas cobrem tudo o que o teste exige', () => {
    const missing = (stage: number, list: typeof tracks) => {
      const taught = new Set(list.flatMap((t) => [...t.novo, ...t.misturar, ...t.contra]));
      return requiredOf(stage)
        .filter((i) => !taught.has(i.id))
        .map((i) => i.id);
    };
    expect(missing(1, [...trilhas.reforco, ...trilhas.padrao])).toEqual([]);
    expect(missing(2, trilhas.etapa2)).toEqual([]);
  });

  it.each(embedded.map(([id]) => id))('partitura %s é válida', (id) => {
    const score = builtInScore(id)!;
    expect(score).toBeTruthy();
    expect(checkScore(score)).toEqual([]);
  });

  it.each(itens.filter((i) => partituras[i.partitura]!.origem === 'embutida').map((i) => i.id))(
    'item %s tem compassos, linhas e notas como descrito',
    (id) => {
      const item = getItem(id)!;
      const score = builtInScore(item.partitura)!;
      const parts = score.parts.map((p) => p.id);
      expect(parts).toContain(item.linha);
      if (item.outra) expect(parts).toContain(item.outra);
      for (const [a, b] of item.compassos) {
        expect(a).toBeGreaterThan(0);
        expect(b).toBeLessThanOrEqual(score.measures.length);
      }
      const plan = buildPlan(score, itemPassage(item, 0))!;
      expect(plan.mine).toHaveLength(item.notas);
      const midis = plan.mine.map((n) => n.midi);
      expect([Math.min(...midis), Math.max(...midis)]).toEqual(item.extensao);
      if (item.outra) expect(plan.other.length).toBeGreaterThan(0);
    },
  );

  it('testes e medida existem nas partituras', () => {
    const { inicial } = CONTENT.medidas;
    for (const s of inicial.secoes) {
      const passage = {
        ...itemPassage(itens[0]!, 0),
        bars: s.compassos,
        line: line(inicial.linha),
      };
      const [a, b] = s.compassos;
      const bars = Array.from({ length: b - a + 1 }, (_, i) => ({
        measure: a - 1 + i,
        lead: false,
      }));
      expect(buildPlan(builtInScore(inicial.partitura)!, { ...passage, bars })!.mine).toHaveLength(
        s.notas,
      );
    }
    const [first, second] = CONTENT.testes;
    for (const d of first.dias) {
      const score = builtInScore(d.partitura)!;
      for (const k of ['melodia', 'mover', 'segurar'] as const) {
        expect(score.parts.map((p) => p.id)).toContain(d[k].linha);
        expect(d[k].compassos[1]).toBeLessThanOrEqual(score.measures.length);
      }
    }
    for (const d of second.dias)
      for (const id of [d.musica, d.canone])
        expect(builtInScore(getItem(id)!.partitura), id).toBeTruthy();
  });

  it('acha na biblioteca a partitura que não vem no app, e recusa uma versão mudada', () => {
    const entry = Object.values(partituras).find((p) => p.origem === 'biblioteca')!;
    const id = Object.keys(partituras).find((k) => partituras[k] === entry)!;
    expect(none(id)).toBeNull();
    const other = JSON.stringify(builtInScore('10-notas-soltas') ?? builtInScore(embedded[0]![0]));
    expect(scoreFinder([{ id: 's', title: entry.titulo!, score: other }])(id)).toBeNull();
  });
});

describe('tom', () => {
  const voice = { low: 43, chest: 61 };

  it('sugere o meio da faixa em que cabem os graus 1 e 5', () => {
    const { shift, tight } = suggestHome(voice);
    expect(tight).toBe(false);
    expect(55 + shift).toBeGreaterThanOrEqual(46);
    expect(62 + shift).toBeLessThanOrEqual(58);
    expect(tonicName(-6)).toBe('C#3');
    expect(noteOf(60)).toMatch(/^C4$/);
    expect(formatPitch).toBeTypeOf('function');
  });

  it('mantém a casa e só desloca o que não cabe', () => {
    const shifts = itens
      .filter((i) => none(i.partitura))
      .map((i) => ({ i, ...fitShift(itemRange(i, none), -6, voice) }));
    expect(shifts.filter((s) => s.shift === -6).length).toBeGreaterThan(shifts.length / 2);
    for (const s of shifts.filter(({ i }) => /^(16|21)/.test(i.partitura)))
      expect(s.shift, s.i.id).toBe(-4);
    expect(shifts.every((s) => !s.tight)).toBe(true);
  });

  it('voz muito estreita: escolhe o menos ruim e avisa', () => {
    const narrow = { low: 50, chest: 55 };
    expect(suggestHome(narrow).tight).toBe(true);
    const fit = fitShift([48, 60], 0, narrow);
    expect(fit.tight).toBe(true);
    expect(Math.abs(fit.shift)).toBeLessThan(12);
  });

  it('tom além de 11 semitons vira oitava, sem perder notas', () => {
    const item = itens[0]!;
    const low = itemPlan(item, none, -14)!;
    const base = itemPlan(item, none, 0)!;
    expect(low.mine.map((n) => n.midi)).toEqual(base.mine.map((n) => n.midi - 14));
  });
});

it('outra música mudando não troca as partituras do exercício em curso', () => {
  const entry = Object.values(CONTENT.partituras).find((p) => p.titulo)!;
  const mine = { id: 'a', title: entry.titulo!, score: '{}' };
  const before = trainingScores([mine, { id: 'b', title: 'Outra', score: '{}' }]);
  expect(trainingScores([{ ...mine }, { id: 'b', title: 'Outra', score: '{"x":1}' }])).toBe(before);
  expect(trainingScores([{ ...mine, score: '{"x":1}' }])).not.toBe(before);
});
