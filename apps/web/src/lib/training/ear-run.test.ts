import type { NewListeningEvent } from '@cifrasync/sync';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { newEarState, type EarSound, type ModuleState } from './ear';
import { EAR_DEFAULTS } from './ear-progress';
import { EarRun, type EarRunSetup } from './ear-run';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function start(over: Partial<EarRunSetup>) {
  const saved: NewListeningEvent[] = [];
  const played: (readonly EarSound[])[] = [];
  const spoken: string[] = [];
  let half: ModuleState | null | undefined;
  const run = new EarRun({
    mode: 'livre',
    module: 'afinacao',
    state: newEarState(),
    prefs: EAR_DEFAULTS,
    player: { play: (s) => (played.push(s), 2), stop: () => undefined },
    speak: (t) => void spoken.push(t),
    hush: () => undefined,
    save: (e) => void saved.push(e),
    saveTest: (t) => void (half = t),
    ...over,
  });
  run.start();
  const right = () => run.view.question.answer;
  const wrong = () => run.view.question.options.find((o) => o[0] !== right())![0];
  return { run, saved, played, spoken, right, wrong, half: () => half };
}

it('o desenho só abre com a resposta, que é guardada na hora', () => {
  const { run, saved, right } = start({});
  expect(run.view).toMatchObject({ phase: 'pergunta', open: false });
  const answer = right();
  run.answer(answer);
  expect(run.view).toMatchObject({ phase: 'resposta', open: true, score: { n: 1, ok: 1 } });
  expect(saved).toEqual([{ t: 'resposta', m: 'afinacao', ok: true, r: answer }]);
  // segundo toque na mesma pergunta não conta
  run.answer(answer);
  expect(saved).toHaveLength(1);
  vi.advanceTimersByTime(1100);
  expect(run.view).toMatchObject({ phase: 'pergunta', open: false });
});

it('errou: toca a comparação e espera a pessoa', () => {
  const { run, played, right, wrong } = start({});
  while (right() === 'certa') {
    run.answer('certa');
    run.next();
  }
  const q = run.view.question;
  run.answer(wrong());
  expect(played.at(-1)).toBe(q.compare);
  vi.advanceTimersByTime(60_000);
  expect(run.view.phase).toBe('resposta');
  run.replay();
  expect(played.at(-1)).toBe(q.sounds);
  run.next();
  expect(run.view.phase).toBe('pergunta');
});

it('a sessão intercala perguntas e exemplos, e só conta ao chegar ao fim', () => {
  const { run, saved, right } = start({ mode: 'sessao' });
  const seen: string[] = [];
  for (let i = 0; run.view.phase !== 'fim' && i < 100; i++) {
    seen.push(run.view.phase);
    if (run.view.phase === 'pergunta') run.answer(right());
    run.next();
  }
  expect(seen.filter((p) => p === 'pergunta')).toHaveLength(30);
  expect(seen.filter((p) => p === 'exemplo')).toHaveLength(12);
  expect(saved.filter((e) => e.t === 'sessao')).toHaveLength(1);
  expect(run.view.score).toEqual({ n: 30, ok: 30 });
});

it('sem tela: espera antes de falar, repete, segue sozinho e não conta acerto', () => {
  const { run, saved, spoken, played } = start({ mode: 'ouvir' });
  const first = run.view.question;
  expect(run.view.open).toBe(false);
  vi.advanceTimersByTime(4400);
  expect(spoken).toEqual([]);
  vi.advanceTimersByTime(200);
  expect(spoken).toHaveLength(1);
  expect(run.view.open).toBe(true);
  vi.advanceTimersByTime(5100);
  expect(played.slice(0, 2)).toEqual([first.sounds, first.sounds]);
  expect(run.view.question).not.toBe(first);
  vi.advanceTimersByTime(10 * 60_000);
  expect(run.view.phase).toBe('fim');
  expect(saved).toEqual([]);
});

it('medida: não diz se acertou, guarda o meio do caminho e termina com os cents', () => {
  const { run, saved, right, wrong, half } = start({ mode: 'teste' });
  run.answer(wrong());
  expect(run.view).toMatchObject({ phase: 'resposta', open: false, change: null });
  expect(half()!.n).toBe(1);
  vi.advanceTimersByTime(500);

  const again = start({ mode: 'teste', test: half() });
  expect(again.run.view.place).toBe('Medida, pergunta 2');
  // ouve até 100 cents e chuta errado abaixo disso
  for (let i = 0; run.view.phase !== 'fim' && i < 60; i++) {
    const [a, b] = run.view.question.line as [number, number];
    run.answer(Math.abs(b - a) >= 0.99 ? right() : wrong());
    vi.advanceTimersByTime(500);
  }
  expect(run.view.phase).toBe('fim');
  expect(run.view.cents).toBeGreaterThanOrEqual(70);
  expect(run.view.cents).toBeLessThanOrEqual(100);
  expect(saved).toEqual([{ t: 'teste', cents: run.view.cents }]);
  expect(half()).toBeNull();
});
