import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface Item {
  id: string;
  etapa: number;
  apoio?: boolean;
  reforco?: boolean;
}
const { itens } = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../src/content/treino/treino.json', import.meta.url)),
    'utf8',
  ),
) as { itens: Item[] };

/** Arquivo de dados de quem já passou da etapa 1; `open` são os itens da etapa 2 por firmar. */
export function writeStage2(path: string, open: string[]) {
  const attempt = (id: string, i: number) => ({
    id: `${id}-${i}`,
    block: 'novo',
    itemId: id,
    shift: -6,
    bpm: 72,
    passed: true,
    right: 5,
    total: 5,
    notes: [{ midi: 50, verdict: 'afinada', cents: 0 }],
    revealed: true,
    voiceSeconds: 1,
  });
  const firm = itens.filter((i) => !i.apoio && !i.reforco && !open.includes(i.id));
  const day = (n: number) => `2027-01-0${n}`;
  writeFileSync(
    path,
    JSON.stringify({
      formato: 'cifrasync-treino-dados',
      versao: 1,
      perfil: { entry: 'informado', home: -6, days: [1, 2, 3, 4, 5, 6, 0], warmup: 'canudo' },
      medidas: [{ data: day(1), transposicao: -6, graveClara: 43, agudaPeito: 61 }],
      testesIniciais: [{ data: day(1), transposicao: -6, total: 44, certas: 28 }],
      outrosTestes: [0, 1].map((part) => ({
        id: `etapa-${part}`,
        day: day(3 + part),
        createdAt: `${day(3 + part)}T10:00:00Z`,
        kind: 'etapa',
        stage: 1,
        part,
        results: Object.fromEntries(
          ['melodia', 'mover', 'segurar'].map((k) => [k, { right: 8, of: 8 }]),
        ),
        passed: true,
      })),
      sessoes: [
        {
          id: 'antes',
          day: day(5),
          startedAt: `${day(5)}T10:00:00Z`,
          endedAt: `${day(5)}T10:30:00Z`,
          kind: 'completa',
          check: { effort: 1, discomfort: 1, high: 1, condition: 'normal' },
          blocks: [],
          attempts: firm.flatMap((i) => [1, 2, 3].map((n) => attempt(i.id, n))),
        },
      ],
    }),
  );
}
