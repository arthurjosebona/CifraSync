import { describe, expect, it } from 'vitest';

import type { EarModule } from './content';
import {
  answerModule,
  buildEarSession,
  describeLevel,
  draw,
  EAR,
  earTestDone,
  examples,
  labelOf,
  makeQuestion,
  newEarState,
  newEarTest,
  newModule,
  readEarTest,
  threshold,
  unlocked,
  type Random,
} from './ear';

const seeded =
  (s: number): Random =>
  () =>
    (s = (s * 16807) % 2147483647) / 2147483647;
const every = (f: (m: EarModule, level: number, rnd: Random, k: number) => void, times = 60) => {
  for (const m of EAR.modulos)
    m.niveis.forEach((_, n) => {
      const rnd = seeded(7 + n);
      for (let k = 0; k < times; k++) f(m, n, rnd, k);
    });
};

describe('perguntas', () => {
  it('toda pergunta tem resposta entre as opções, sons tocáveis e descrição', () =>
    every((m, n, rnd, k) => {
      const q = makeQuestion(m.id, n, { rnd, center: 52 + (k % 3) * 6, wide: k % 2 === 1 });
      expect(q.options.some((o) => o[0] === q.answer) && labelOf(q)).toBeTruthy();
      expect(q.sounds.length).toBeGreaterThanOrEqual(m.id === 'segura' ? 1 : 2);
      expect(describeLevel(m.id, n)).toBeTruthy();
      for (const s of q.sounds)
        expect(s.m >= 33 && s.m <= 88 && s.d > 0 && s.t >= 0, `${m.id} ${n}: ${s.m}`).toBe(true);
    }));

  it('a resposta declarada é verdadeira nas notas geradas', () =>
    every((m, n, rnd) => {
      const q = makeQuestion(m.id, n, { rnd });
      const l = q.line;
      const s = Math.sign;
      const near = (a: number, b: number) =>
        expect(Math.abs(a - b), `${m.id} ${n}: ${a} e ${b}`).toBeLessThan(1e-9);
      const value = m.niveis[n]!.valor;
      const c = (typeof value === 'number' ? value : 0) / 100;
      const side = m.opcoes ? m.opcoes.findIndex((o) => o[0] === q.answer) - 1 : 0;
      const model = q.model ?? [];
      if (m.id === 'direcao') {
        expect(l[1]! > l[0]! ? 'sobe' : 'desce').toBe(q.answer);
        near(Math.abs(l[1]! - l[0]!), c);
      }
      if (m.id === 'desenho')
        expect(
          [s(l[1]! - l[0]!), s(l[2]! - l[1]!)].map((x) => (x > 0 ? 'sobe' : 'desce')).join('-'),
        ).toBe(q.answer);
      if (m.id === 'afinacao') near(l[0]! - model[0]!, side * c);
      if (m.id === 'inicio') {
        near(q.curve![0]![1] - model[0]!, side * c);
        near(q.curve!.at(-1)![1], model[0]!);
      }
      if (m.id === 'segura') {
        near(q.curve![0]![1], model[0]!);
        near(q.curve!.at(-1)![1] - model[0]!, side * c);
      }
      if (m.id === 'salto') {
        near(l[0]!, model[0]!);
        near(Math.abs(l[1]! - l[0]!) - Math.abs(model[1]! - model[0]!), side * c);
        expect(s(l[1]! - l[0]!)).toBe(s(model[1]! - model[0]!));
      }
      if (m.id === 'errada') {
        const wrong = l.flatMap((x, i) => (x === model[i] ? [] : [i + 1]));
        expect(wrong).toEqual(q.answer === '0' ? [] : [Number(q.answer)]);
        for (const w of wrong)
          near(Math.abs(l[w - 1]! - model[w - 1]!), (value as { c: number }).c / 100);
        expect(model.every((x, i) => !i || x !== model[i - 1])).toBe(true);
      }
      if (m.id === 'junto') near(Math.abs(l[1]! - l[0]!), q.answer === 'juntas' ? 0 : c);
      if (m.id === 'vozes') {
        const low = l[2] !== l[0];
        const high = l[3] !== l[1];
        expect(low && high ? 'juntas' : low ? 'baixo' : 'cima').toBe(q.answer);
        expect(l[3]! - l[2]!).toBeGreaterThanOrEqual(3);
      }
      // a comparação toca o erro e depois o certo, com o mesmo número de notas
      const wrong =
        m.grupo === 'voz'
          ? !['certa', 'limpo', 'parada', 'certo', '0'].includes(q.answer)
          : m.id === 'junto' && q.answer === 'brigando';
      expect(!!q.compare).toBe(wrong);
      if (wrong && m.id !== 'junto') {
        const half = q.compare!.length / 2;
        const right = q.compare!.slice(half);
        expect(right[0]!.t).toBeGreaterThan(q.compare![half - 1]!.t);
        expect(right.every((x) => !x.curve)).toBe(true);
        right.forEach((x, i) => near(x.m, model[i]!));
      }
    }));

  it('a mesma resposta não sai quatro vezes seguidas e nenhuma é favorecida', () => {
    const rnd = seeded(3);
    const out: string[] = [];
    for (let i = 0; i < 2000; i++) out.push(draw(['a', 'b'], out, rnd));
    for (let i = 3; i < out.length; i++)
      expect(new Set(out.slice(i - 3, i + 1)).size).toBeGreaterThan(1);
    const a = out.filter((x) => x === 'a').length;
    expect(a > 900 && a < 1100).toBe(true);
  });

  it('exemplos passam por todas as opções', () => {
    const list = examples('desenho', 0, 4, { rnd: seeded(5) });
    expect(new Set(list.map((q) => q.answer)).size).toBe(4);
  });
});

describe('dificuldade', () => {
  it('escada: duas certas dificultam, uma errada facilita, sem sair dos limites', () => {
    const go = (e: ReturnType<typeof newModule>, right: boolean) =>
      answerModule(e, 'direcao', right, 'sobe');
    let e = go(newModule('direcao'), true);
    expect(e.i).toBe(2);
    e = go(e, true);
    expect(e.i).toBe(3);
    e = go(e, false);
    expect(e).toMatchObject({ i: 2, viradas: [500] });
    for (let k = 0; k < 40; k++) e = go(e, false);
    expect(e.i).toBe(0);
    for (let k = 0; k < 99; k++) e = go(e, true);
    expect(e.i).toBe(13);
  });

  it('conjunto: 8 em 10 abre o próximo, 4 em 10 volta um', () => {
    let e = newModule('errada');
    for (let k = 0; k < 10; k++) e = answerModule(e, 'errada', k > 1, '1');
    expect(e).toMatchObject({ i: 1, ult: [] });
    for (let k = 0; k < 10; k++) e = answerModule(e, 'errada', k > 5, '1');
    expect(e).toMatchObject({ i: 0, melhor: 1 });
  });
});

describe('medida do ouvido', () => {
  const levels = EAR.modulos[0]!.niveis.map((n) => n.valor as number);

  it.each([300, 100, 35])('acha de perto o limiar de quem ouve %i cents', (real) => {
    const found: number[] = [];
    for (let s = 1; s <= 200; s++) {
      const rnd = seeded(s * 97);
      let t = newEarTest();
      while (!earTestDone(t)) {
        // de 50% (chute) a 98%, passando por 71% quando a diferença é igual ao limiar real
        const p = 0.5 + 0.48 * (1 - 2 ** -((levels[t.i]! / real) ** 1.5 * 0.83));
        t = answerModule(t, 'direcao', rnd() < p, 'sobe');
      }
      expect(t.n).toBeLessThanOrEqual(50);
      const c = threshold(t);
      if (c !== null) found.push(c);
    }
    found.sort((a, b) => a - b);
    const middle = found[Math.floor(found.length / 2)]!;
    expect(found.length).toBeGreaterThanOrEqual(190);
    expect(middle > real / 1.6 && middle < real * 1.6, `medido ${middle}`).toBe(true);
  });

  it('quem responde no chute quase nunca recebe um limiar fino', () => {
    let fine = 0;
    for (let s = 1; s <= 1000; s++) {
      const rnd = seeded(s * 131);
      let t = newEarTest();
      while (!earTestDone(t)) t = answerModule(t, 'direcao', rnd() < 0.5, 'sobe');
      const c = threshold(t);
      if (c !== null && c <= 100) fine++;
    }
    expect(fine).toBeLessThan(50);
  });

  it('a leitura cobre as faixas, sem repetir', () => {
    expect(new Set([null, 300, 150, 60, 20].map(readEarTest)).size).toBe(5);
  });
});

it('sessão: começa com o básico, abre o resto aos poucos e sempre intercala só ouvir', () => {
  const e = newEarState();
  expect(unlocked(e)).toEqual(['direcao', 'desenho']);
  const far = newEarState();
  Object.assign(far.mods.direcao, { melhor: 9, i: 9 });
  far.mods.afinacao.melhor = 2;
  expect(unlocked(far)).toHaveLength(EAR.modulos.length);
  for (const s of [e, far]) {
    const blocks = buildEarSession(s);
    expect(blocks.map((b) => b.kind)).toEqual([0, 1, 2].flatMap(() => ['perguntas', 'ouvir']));
  }
  expect(buildEarSession(far)[0]!.id).toBe('afinacao');
});
