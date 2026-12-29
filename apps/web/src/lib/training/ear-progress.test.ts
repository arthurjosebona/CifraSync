import type {
  ListeningDay,
  ListeningEvent,
  TrainingAttempt,
  TrainingSession,
} from '@cifrasync/sync';
import { describe, expect, it } from 'vitest';

import { newEarState } from './ear';
import {
  earHint,
  earStateOf,
  earTestDue,
  readEarState,
  readEarText,
  suggestFromVoice,
} from './ear-progress';
import { exportTraining, readTraining } from './data';

const day = (d: string, ...events: object[]): ListeningDay => ({
  id: d,
  day: d,
  events: events.map(
    (e, i) => ({ at: `${d}T10:00:0${i}.000Z`, ...e }) as unknown as ListeningEvent,
  ),
});
const said = (ok: boolean, m = 'direcao') => ({ t: 'resposta', m, ok, r: 'sobe' });

/** Como a página de referência escreve. */
const reference = () => {
  const s = newEarState();
  Object.assign(s.mods.direcao, { i: 8, melhor: 9, n: 120, ok: 85, viradas: [70, 50, 70, 50] });
  s.dias['2027-01-02'] = { n: 30, ok: 21 };
  s.testes = [{ data: '2027-01-02', cents: 140 }];
  s.sessoes = 4;
  return { ...s, cfg: { reg: 'aguda', tim: 'piano', vol: 35 } };
};

describe('estado a partir do histórico', () => {
  it('soma respostas, dias, testes e sessões; ignora módulo desconhecido', () => {
    const s = earStateOf([
      day('2027-01-05', said(true), said(true), said(false), { t: 'sessao' }),
      day('2027-01-06', said(true, 'futuro'), { t: 'teste', cents: 80 }),
    ]);
    expect(s.mods.direcao).toMatchObject({ n: 3, ok: 2, i: 2, melhor: 3 });
    expect(s.dias).toEqual({ '2027-01-05': { n: 3, ok: 2 } });
    expect(s.testes).toEqual([{ data: '2027-01-06', cents: 80 }]);
    expect(s.sessoes).toBe(1);
  });

  it('colar o progresso traz tudo, e colar de novo não muda nada', () => {
    const { state, prefs } = readEarText(JSON.stringify(reference()))!;
    expect(prefs).toEqual({ region: 'aguda', timbre: 'piano', volume: 35 });
    const paste = { t: 'progresso', estado: state };
    const once = earStateOf([day('2027-01-05', said(true), paste, said(false))]);
    expect(once.mods.direcao).toMatchObject({ n: 121, i: 7 });
    expect(once.dias).toEqual({
      '2027-01-02': { n: 30, ok: 21 },
      '2027-01-05': { n: 2, ok: 1 },
    });
    expect(once.testes).toHaveLength(1);
    expect(once.sessoes).toBe(4);
    expect(earStateOf([day('2027-01-05', said(true), paste, said(false), paste)])).toEqual(once);
  });

  it('recusa o que não é progresso e não confia nos campos', () => {
    for (const bad of ['', '{', '[]', '{}', '{"v":2,"mods":{}}', 'null'])
      expect(readEarText(bad), bad).toBeNull();
    const odd = readEarState({
      v: 1,
      mods: { direcao: { i: 99 }, afinacao: { i: 2, n: -4, viradas: ['x', 50], respostas: 7 } },
      dias: { ontem: { n: 3 }, '2027-01-01': { n: 2, ok: 9 } },
      testes: [{ data: 'x', cents: 3 }, { data: '2027-01-01', cents: -1 }, null],
    })!;
    expect(odd.mods.direcao.i).toBe(2);
    expect(odd.mods.afinacao).toMatchObject({
      i: 2,
      melhor: 2,
      n: 0,
      viradas: [50],
      respostas: [],
    });
    expect(odd.dias).toEqual({ '2027-01-01': { n: 2, ok: 2 } });
    expect(odd.testes).toEqual([]);
  });

  it('vai e volta pelo arquivo de dados do treino', () => {
    const days = [day('2027-01-05', said(true), { t: 'teste', cents: 80 }, { t: 'sessao' })];
    expect(readTraining(exportTraining(undefined, [], [], days)).listening).toEqual(days);
  });

  it('medir de novo depois de uma semana', () => {
    const s = newEarState();
    expect(earTestDue(s, '2027-01-08')).toBe(true);
    s.testes = [{ data: '2027-01-02', cents: 90 }];
    expect(earTestDue(s, '2027-01-08')).toBe(false);
    expect(earTestDue(s, '2027-01-09')).toBe(true);
  });
});

const sung = (over: Partial<TrainingAttempt>) =>
  ({ cause: null, tip: null, judged: null, passed: false, notes: [], ...over }) as TrainingAttempt;
const session = (d: string, attempts: TrainingAttempt[]) =>
  ({ id: d, day: d, attempts }) as unknown as TrainingSession;

describe('ligação com o canto', () => {
  const today = '2027-01-06';
  const note = (cents: number) => [{ midi: 55, verdict: 'alta' as const, cents }];

  it.each([
    ['escorregou', 'inicio'],
    ['caiu-no-fim', 'segura'],
    ['subiu-no-fim', 'segura'],
  ])('%s sugere %s', (tip, id) => {
    const s = session(
      today,
      [0, 1, 2].map(() => sung({ tip, passed: true })),
    );
    expect(suggestFromVoice([s], today)?.id).toBe(id);
  });
  it.each([
    ['intervalo-largo', 'salto'],
    ['contorno', 'desenho'],
    ['foi-puxado', 'vozes'],
  ])('%s sugere %s', (cause, id) => {
    const s = session(
      today,
      [0, 1, 2].map(() => sung({ cause })),
    );
    expect(suggestFromVoice([s], today)?.id).toBe(id);
  });

  it('erros para um lado só sugerem julgar a voz; para os dois lados, não', () => {
    const at = (c: number) => sung({ cause: c > 0 ? 'alto' : 'baixo', notes: note(c) });
    expect(suggestFromVoice([session(today, [80, 90, 70].map(at))], today)?.id).toBe('afinacao');
    expect(suggestFromVoice([session(today, [80, -90, 70, -80].map(at))], today)).toBeNull();
  });

  it('julgamento que não bate sugere achar a nota errada; pouco ou antigo não sugere nada', () => {
    const wrong = sung({ judged: 'certo', passed: false, notes: note(80) });
    expect(suggestFromVoice([session(today, [wrong, wrong, wrong])], today)?.id).toBe('errada');
    expect(suggestFromVoice([session(today, [wrong, wrong])], today)).toBeNull();
    expect(suggestFromVoice([session('2026-12-20', [wrong, wrong, wrong])], today)).toBeNull();
  });

  it('linha de Hoje: convida a medir num dia só e respeita quem dispensa', () => {
    const hint = (days: ListeningDay[], s?: TrainingSession) =>
      earHint(days, earStateOf(days), s, today);
    expect(hint([])).toBe('medir');
    expect(hint([day(today, { t: 'convite' })])).toBe('medir');
    expect(hint([day('2027-01-05', { t: 'convite' })])).toBeNull();
    expect(hint([day(today, { t: 'convite' }, { t: 'dispensou', o: 'medir' })])).toBeNull();

    const test = (cents: number) => day('2027-01-04', { t: 'teste', cents });
    expect(hint([test(140)])).toBe('direcao');
    expect(hint([test(100)])).toBeNull();
    expect(hint([test(140), day(today, { t: 'dispensou', o: 'direcao' })])).toBeNull();

    const lost = session(
      today,
      [0, 1, 2].map(() => sung({ cause: 'contorno' })),
    );
    expect(hint([test(60)], lost)).toBe('desenho');
    expect(hint([test(60), day(today, { t: 'dispensou', o: 'desenho' })], lost)).toBeNull();
  });
});
