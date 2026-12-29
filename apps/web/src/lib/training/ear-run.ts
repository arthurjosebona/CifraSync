/** Conduz o treino de escuta: o que toca, quando segue e o que a tela pode mostrar. Sem React. */
import type { NewListeningEvent } from '@cifrasync/sync';

import type { EarModuleId } from './content';
import {
  answerModule,
  buildEarSession,
  describeLevel,
  EAR,
  earModule,
  earTestDone,
  examples,
  labelOf,
  makeQuestion,
  newEarTest,
  REGIONS,
  threshold,
  type EarBlock,
  type EarSound,
  type EarState,
  type ModuleState,
  type Question,
} from './ear';
import type { EarTimbre } from './ear-audio';
import type { EarPrefs } from './ear-progress';

export type EarMode = 'sessao' | 'livre' | 'teste' | 'ouvir';

export interface EarView {
  phase: 'pergunta' | 'resposta' | 'exemplo' | 'fim';
  /** Só chega à tela com `open`: o desenho nunca aparece antes da resposta. */
  question: Question;
  open: boolean;
  chosen: string | null;
  /** O que muda na próxima. */
  change: 'dificil' | 'facil' | null;
  place: string;
  /** De 0 a 1. */
  progress: number;
  score: { n: number; ok: number };
  /** Medida do teste; null sem dados. */
  cents: number | null;
}

export interface EarRunSetup {
  mode: EarMode;
  /** No modo livre. */
  module?: EarModuleId;
  state: EarState;
  prefs: EarPrefs;
  /** Teste parado no meio, do mesmo dia. */
  test?: ModuleState | null;
  player: {
    play(sounds: readonly EarSound[], timbre: EarTimbre, volume: number): number;
    stop(): void;
  };
  speak(text: string): void;
  hush(): void;
  save(e: NewListeningEvent): void;
  saveTest(t: ModuleState | null): void;
  rnd?: () => number;
}

/** No modo sem tela, quantos exemplos de cada módulo. */
const HANDS_FREE = 12;

export class EarRun {
  view: EarView;
  private state: EarState;
  private readonly blocks: EarBlock[];
  private block = 0;
  private index = 0;
  private list: Question[] | null = null;
  private test: ModuleState | null;
  private timbre: EarTimbre = 'piano';
  private timers: ReturnType<typeof setTimeout>[] = [];
  private listeners = new Set<() => void>();

  constructor(private readonly setup: EarRunSetup) {
    const { mode, state, module: id = 'direcao' } = setup;
    this.state = state;
    this.test = mode === 'teste' ? (setup.test ?? newEarTest()) : null;
    const { perguntas, exemplos } = EAR.sessao;
    this.blocks =
      mode === 'teste'
        ? [{ id: 'direcao', kind: 'perguntas', n: Infinity }]
        : mode === 'livre'
          ? [
              { id, kind: 'perguntas', n: perguntas },
              { id, kind: 'ouvir', n: exemplos },
              { id, kind: 'perguntas', n: perguntas },
            ]
          : mode === 'ouvir'
            ? buildEarSession(state)
                .filter((b) => b.kind === 'ouvir')
                .map((b) => ({ ...b, n: HANDS_FREE }))
            : buildEarSession(state);
    this.view = this.prepare({ n: 0, ok: 0 });
  }

  readonly subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  readonly getView = () => this.view;
  private show(patch: Partial<EarView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((f) => f());
  }
  private later(f: () => void, seconds: number) {
    this.timers.push(setTimeout(f, seconds * 1000));
  }
  private quiet() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.setup.player.stop();
    this.setup.hush();
  }
  private play(sounds: readonly EarSound[]) {
    return this.setup.player.play(sounds, this.timbre, this.setup.prefs.volume);
  }

  private get current() {
    return this.blocks[this.block]!;
  }

  /** Monta a pergunta atual, ainda sem som. */
  private prepare(score: EarView['score']): EarView {
    const { mode, prefs, rnd = Math.random } = this.setup;
    const { id, kind, n } = this.current;
    const now = this.test ?? this.state.mods[id];
    const setup = {
      rnd,
      center: REGIONS[prefs.region].center,
      // só abre a região para quem já ouve diferenças de 70 cents
      wide: !this.test && id === 'direcao' && now.melhor >= 8,
      last: now.respostas,
    };
    if (kind === 'ouvir' && !this.list) this.list = examples(id, now.i, n, setup);
    const question = this.list?.[this.index] ?? makeQuestion(id, now.i, setup);
    // o timbre muda entre perguntas, nunca dentro de uma; nas de voz, a referência é instrumento
    this.timbre = this.test
      ? 'piano'
      : earModule(id).grupo === 'voz'
        ? prefs.timbre === 'piano'
          ? 'piano'
          : 'flauta'
        : prefs.timbre === 'varia'
          ? (['piano', 'flauta', 'voz'] as const)[Math.floor(rnd() * 3)]!
          : prefs.timbre;
    return {
      phase: kind === 'ouvir' ? 'exemplo' : 'pergunta',
      question,
      open: kind === 'ouvir' && mode !== 'ouvir',
      chosen: null,
      change: null,
      place: this.test
        ? `Medida, pergunta ${this.test.n + 1}`
        : `${earModule(id).nome} · ${describeLevel(id, question.level)}`,
      progress: this.test
        ? Math.min(1, this.test.n / 42)
        : (this.block + this.index / n) / this.blocks.length,
      score,
      cents: null,
    };
  }

  /** Toca a pergunta da tela. Também serve para retomar os exemplos. */
  start() {
    this.quiet();
    if (this.view.phase === 'exemplo') this.example();
    else if (this.view.phase === 'pergunta') this.play(this.view.question.sounds);
  }

  /** Exemplo: toca duas vezes. Sem tela, pergunta, espera, fala a resposta e repete. */
  private example() {
    const { sounds } = this.view.question;
    const length = this.play(sounds);
    if (this.setup.mode !== 'ouvir') {
      this.later(() => this.play(sounds), length + 0.7);
      this.later(() => this.next(), length * 2 + 1.7);
      return;
    }
    this.show({ open: false });
    this.later(() => {
      this.show({ open: true });
      this.setup.speak(labelOf(this.view.question));
    }, length + 2.5);
    this.later(() => this.play(sounds), length + 4.4);
    this.later(() => this.next(), length * 2 + 5.6);
  }

  replay() {
    this.start();
    if (this.view.phase === 'resposta') this.play(this.view.question.sounds);
  }

  answer(choice: string) {
    const { phase, question: q, score } = this.view;
    if (phase !== 'pergunta' || !q.options.some((o) => o[0] === choice)) return;
    this.quiet();
    const right = choice === q.answer;
    if (this.test) {
      this.test = answerModule(this.test, 'direcao', right, q.answer);
      if (earTestDone(this.test)) return this.finish();
      this.setup.saveTest(this.test);
      // sem dizer se acertou
      this.show({ phase: 'resposta', chosen: choice });
      this.later(() => this.advance(), 0.5);
      return;
    }
    const before = this.state.mods[q.id];
    const after = answerModule(before, q.id, right, q.answer);
    this.state = { ...this.state, mods: { ...this.state.mods, [q.id]: after } };
    this.setup.save({ t: 'resposta', m: q.id, ok: right, r: q.answer });
    this.show({
      phase: 'resposta',
      open: true,
      chosen: choice,
      change: after.i > before.i ? 'dificil' : after.i < before.i ? 'facil' : null,
      score: { n: score.n + 1, ok: score.ok + (right ? 1 : 0) },
    });
    if (right) this.later(() => this.next(), 1.1);
    else this.play(q.compare ?? q.sounds);
  }

  next() {
    if (this.view.phase === 'fim' || this.view.phase === 'pergunta') return;
    this.index++;
    if (this.index >= this.current.n) {
      this.index = 0;
      this.block++;
      this.list = null;
      if (this.block >= this.blocks.length) return this.finish();
    }
    this.advance();
  }

  private advance() {
    this.show(this.prepare(this.view.score));
    this.start();
  }

  private finish() {
    this.quiet();
    let cents: number | null = null;
    if (this.test) {
      const c = threshold(this.test);
      cents = c && Math.round(c);
      if (cents) this.setup.save({ t: 'teste', cents });
      this.setup.saveTest(null);
    } else if (this.setup.mode === 'sessao') this.setup.save({ t: 'sessao' });
    this.block = this.blocks.length;
    this.show({ phase: 'fim', progress: 1, cents });
  }

  /** Saiu da tela ou o app foi para trás. */
  stop() {
    this.quiet();
  }
}
