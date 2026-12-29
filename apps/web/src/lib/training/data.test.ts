import type { TrainingProfile } from '@cifrasync/sync';
import { describe, expect, it } from 'vitest';

import { exportTraining, outOf44, readTraining, TrainingFileError } from './data';
import { position, trackOf } from './engine';

const file = (extra: object = {}) =>
  JSON.stringify({
    formato: 'cifrasync-treino-dados',
    versao: 1,
    medidas: [
      {
        data: '2026-01-10',
        transposicao: -4,
        nota1Midi: 51,
        graveClara: 45,
        agudaPeito: 63,
        agudaCabeca: 72,
        quebra: 65,
      },
    ],
    testesIniciais: [
      {
        data: '2026-01-10',
        origem: 'informado',
        transposicao: -4,
        total: 44,
        certas: 25,
        secoes: {
          soltas: { certas: 6, de: 8 },
          duasNotas: { certas: 10, de: 16 },
          cincoNotas: { certas: 9, de: 20 },
        },
        lados: { acima: 11, abaixo: 8 },
      },
    ],
    ...extra,
  });

describe('arquivo de dados do treino', () => {
  it('leva e traz a etapa 2, as dicas e os problemas marcados', () => {
    const profile = {
      id: 'eu',
      instrument: 'violao',
      troubles: [{ id: 'falta-ar', day: '2027-01-04' }],
      uselessTips: ['x'],
      seenTips: ['gravacao'],
    } as unknown as TrainingProfile;
    const test = {
      id: 't',
      day: '2027-01-04',
      createdAt: '2027-01-04T10:00:00Z',
      origin: 'medido',
      kind: 'etapa',
      stage: 2,
      part: 1,
      retest: false,
      shift: -6,
      results: { musica: { right: 30, of: 34 }, canone: { right: 20, of: 34 } },
      failed: ['canone'],
      strained: false,
      passed: false,
    } as const;
    const back = readTraining(exportTraining(profile, [{ ...test, failed: [...test.failed] }], []));
    expect(back.records).toEqual([test]);
    const { instrument, troubles, uselessTips, seenTips } = profile;
    expect(back.profile).toMatchObject({ instrument, troubles, uselessTips, seenTips });
  });

  it('lê o exemplo do formato e leva à trilha certa', () => {
    const { records } = readTraining(file());
    expect(records[0]).toMatchObject({
      kind: 'voz',
      low: 45,
      chest: 63,
      head: 72,
      break: 65,
      home: -4,
    });
    expect(records[1]).toMatchObject({
      kind: 'inicial',
      origin: 'informado',
      right: 25,
      sides: { above: 11, below: 8 },
    });
    expect(
      position(trackOf({ records, sessions: [] })!, [], new Map(), () => true).current!.id,
    ).toBe('padrao-1');
  });

  it('importar duas vezes dá os mesmos ids', () => {
    const ids = () => readTraining(file()).records.map((r) => r.id);
    expect(ids()).toEqual(ids());
    expect(new Set(ids()).size).toBe(2);
  });

  it('exportar e importar devolve o mesmo', () => {
    const { records } = readTraining(file());
    const session = {
      id: 's',
      day: '2026-01-11',
      startedAt: '2026-01-11T10:00:00.000Z',
      content: '1',
      kind: 'completa' as const,
      trackId: 'padrao-1',
      check: { effort: 1, discomfort: 0, high: 2, condition: 'normal' as const },
      blocks: [{ id: 'novo' as const, minutes: 6, items: ['par-3-1'] }],
      block: 0,
      bump: 0,
      technique: 'respirar',
      extras: [],
      attempts: [
        {
          id: 'a',
          at: '2026-01-11T10:01:00.000Z',
          block: 'novo' as const,
          itemId: 'par-3-1',
          shift: -4,
          bpm: 60,
          passed: true,
          right: 2,
          total: 2,
          notes: [{ midi: 55, verdict: 'afinada' as const, cents: -12 }],
          cause: null,
          tip: 'escorregou',
          judged: 'certo',
          revealed: true,
          voiceSeconds: 4,
        },
      ],
    };
    const back = readTraining(exportTraining(undefined, records, [session]));
    expect(back.records).toEqual(records);
    expect(back.sessions).toEqual([session]);
  });

  it.each([
    ['{', 'JSON'],
    ['{}', 'não é de dados'],
    [file({ versao: 2 }), 'mais nova'],
    [file({ medidas: [{ graveClara: 45 }] }), 'data'],
    [file({ medidas: [{ data: '2026-01-10', graveClara: 70, agudaPeito: 50 }] }), 'acima da aguda'],
    [file({ testesIniciais: [{ data: '2026-01-10', total: 44, certas: 50 }] }), 'total'],
    [file({ medidas: [], testesIniciais: [] }), 'não tem'],
  ])('recusa arquivo ruim %#', (text, message) => {
    expect(() => readTraining(text)).toThrow(TrainingFileError);
    expect(() => readTraining(text)).toThrow(message);
  });

  it('converte outros totais para 44', () => {
    const t = readTraining(file()).records[1]!;
    expect(t.kind === 'inicial' && outOf44({ ...t, right: 20, total: 40 })).toBe(22);
  });
});
