/**
 * Robustez (fuzz) e propriedades do núcleo de cifras.
 *
 * Qualquer texto colado — de site, WhatsApp, PDF — tem que abrir sem derrubar o app, e
 * operações como transpor e voltar não podem alterar a música. Os textos aleatórios usam
 * um gerador com semente fixa: uma falha é sempre reproduzível (veja SEED no erro).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { formatChord, parseChord } from './chords';
import { fromChordPro, toChordPro } from './chordpro';
import { autoFormat } from './format';
import { chordsUsed, parseSong, serializeSong } from './song';
import { detectKey, transposeDoc } from './song-transform';

const SEED = Number(process.env.FUZZ_SEED ?? 20261207);
const RUNS = Number(process.env.FUZZ_RUNS ?? 300);

/** mulberry32: gerador pseudoaleatório pequeno e determinístico. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHORDS = [
  'C',
  'G',
  'D/F#',
  'Em7',
  'A7(9)',
  'Bb',
  'F#m7(b5)',
  'E7M',
  'C#dim',
  'Ab+',
  'Dsus4',
  'G5',
];
const WORDS = [
  'Senhor',
  'tende',
  'piedade',
  'de',
  'nós',
  'Glória',
  'Aleluia',
  'ó',
  'ação',
  'Cristo',
];
const ODD = [
  '\t',
  '\r\n',
  '\r',
  ' ',
  '​',
  '🎸',
  '♯',
  '♭',
  '|',
  '{',
  '}',
  '[',
  ']',
  '#',
  '//',
  '-',
  'x2',
  '...',
];

function randomCifra(r: () => number): string {
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  const lines: string[] = [];
  const n = 1 + Math.floor(r() * 40);
  for (let i = 0; i < n; i++) {
    const kind = r();
    if (kind < 0.3) {
      lines.push(
        Array.from({ length: 1 + Math.floor(r() * 6) }, () => pick(CHORDS)).join(
          ' '.repeat(1 + Math.floor(r() * 6)),
        ),
      );
    } else if (kind < 0.6) {
      lines.push(Array.from({ length: 1 + Math.floor(r() * 10) }, () => pick(WORDS)).join(' '));
    } else if (kind < 0.7) {
      lines.push(`[${pick(['Refrão', 'Verso', 'Intro', 'Solo', 'Ponte'])}]`);
    } else if (kind < 0.78) {
      lines.push(`E|--${Math.floor(r() * 12)}--${Math.floor(r() * 12)}--|`);
    } else if (kind < 0.85) {
      lines.push('');
    } else {
      // lixo: caracteres estranhos misturados
      lines.push(
        Array.from({ length: Math.floor(r() * 30) }, () =>
          pick([...ODD, ...WORDS, ...CHORDS]),
        ).join(''),
      );
    }
  }
  return lines.join(r() < 0.2 ? '\r\n' : '\n');
}

const FIXTURES_DIR = fileURLToPath(new URL('../fixtures/', import.meta.url));
const fixtures = readdirSync(FIXTURES_DIR)
  .filter((f) => f.endsWith('.txt'))
  .map((f) => ({
    name: f,
    text: readFileSync(join(FIXTURES_DIR, f), 'utf8')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .filter((l) => l !== '')
      .map((l) => l.slice(2))
      .join('\n'),
  }));

/** Ignora espaço no fim das linhas (invisível na tela). */
const trimEnds = (t: string) => t.replace(/[^\S\n]+$/gm, '');
const LONG = { timeout: 120_000 };

function rootPcs(text: string): number[] {
  return chordsUsed(parseSong(text)).map((c) => parseChord(c)?.root.pc ?? -1);
}

describe(`fuzz (semente ${SEED}, ${RUNS} cifras aleatórias)`, () => {
  it('formatar, ler, gravar e converter nunca lançam erro', LONG, () => {
    const r = rng(SEED);
    for (let i = 0; i < RUNS; i++) {
      const input = randomCifra(r);
      try {
        const { text } = autoFormat(input);
        const doc = parseSong(text);
        serializeSong(doc);
        transposeDoc(doc, Math.floor(r() * 23) - 11);
        detectKey(doc);
        const cp = toChordPro(doc, { title: 'x' });
        fromChordPro(cp);
        parseSong(input); // texto cru, sem formatar, também precisa abrir
      } catch (e) {
        throw new Error(`falhou na cifra #${i} (FUZZ_SEED=${SEED}):\n${input}\n\n${String(e)}`, {
          cause: e,
        });
      }
    }
  });

  it('gravar e ler de novo é estável (sem perda nem duplicação)', LONG, () => {
    const r = rng(SEED + 1);
    for (let i = 0; i < RUNS; i++) {
      const { text } = autoFormat(randomCifra(r));
      const doc = parseSong(text);
      const once = serializeSong(doc);
      expect(trimEnds(serializeSong(parseSong(once))), `cifra #${i} (FUZZ_SEED=${SEED + 1})`).toBe(
        trimEnds(once),
      );
    }
  });

  it('formatar duas vezes dá o mesmo resultado (idempotente)', LONG, () => {
    const r = rng(SEED + 2);
    for (let i = 0; i < RUNS; i++) {
      const once = autoFormat(randomCifra(r)).text;
      expect(trimEnds(autoFormat(once).text), `cifra #${i} (FUZZ_SEED=${SEED + 2})`).toBe(
        trimEnds(once),
      );
    }
  });
});

describe('regressões encontradas pelo fuzz', () => {
  it.each([
    'C#dim   G\nde🎸🎸 Cristo ação',
    'C       G\nCafé 😀 com leite',
    'D    A\n🙏 Senhor, ((tende piedade)) 🙏',
  ])('acorde depois de emoji não anda a cada gravação: %j', (text) => {
    const once = serializeSong(parseSong(text));
    expect(once).toBe(text);
    expect(serializeSong(parseSong(once))).toBe(text);
  });
});

describe('propriedades da transposição (cifras de teste)', () => {
  it.each(fixtures.map((f) => [f.name, f.text] as const))(
    '%s: subir n e descer n volta às mesmas notas; 12 semitons é a mesma música',
    (_name, raw) => {
      const doc = parseSong(autoFormat(raw).text);
      const original = rootPcs(serializeSong(doc));
      for (let n = -11; n <= 11; n++) {
        const back = transposeDoc(transposeDoc(doc, n), -n);
        expect(rootPcs(serializeSong(back))).toEqual(original);
      }
      expect(rootPcs(serializeSong(transposeDoc(doc, 12)))).toEqual(original);
      // transpor n semitons desloca cada fundamental exatamente n
      const up = rootPcs(serializeSong(transposeDoc(doc, 5)));
      expect(up).toEqual(original.map((pc) => (pc < 0 ? pc : (pc + 5) % 12)));
    },
  );
});

describe('acordes', () => {
  const ROOTS = [
    'C',
    'C#',
    'Db',
    'D',
    'D#',
    'Eb',
    'E',
    'F',
    'F#',
    'Gb',
    'G',
    'G#',
    'Ab',
    'A',
    'A#',
    'Bb',
    'B',
  ];
  const SUFFIXES = [
    '',
    'm',
    '7',
    'm7',
    '7M',
    'sus4',
    'sus2',
    'dim',
    'º',
    '+',
    '5',
    '6',
    '9',
    'm7(b5)',
    '7(9)',
    'add9',
    '/E',
    'm/G',
  ];

  it('todo acorde comum é reconhecido e reescrito sem mudar a fundamental', () => {
    const problems: string[] = [];
    for (const root of ROOTS)
      for (const suf of SUFFIXES) {
        const name = root + suf;
        const c = parseChord(name);
        if (!c) {
          problems.push(`não reconheceu ${name}`);
          continue;
        }
        const again = parseChord(formatChord(c));
        if (!again || again.root.pc !== c.root.pc) problems.push(`ida e volta mudou ${name}`);
      }
    expect(problems).toEqual([]);
  });
});

describe('desempenho com cifras grandes', () => {
  it('uma cifra no limite de 100 mil caracteres abre em menos de 2 s', () => {
    const block = fixtures.map((f) => f.text).join('\n\n');
    let big = '';
    while (big.length < 100_000) big += `${block}\n\n`;
    big = big.slice(0, 100_000);
    const t0 = performance.now();
    const doc = parseSong(autoFormat(big).text);
    transposeDoc(doc, 3);
    serializeSong(doc);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(2000);
  });

  it('uma linha gigante sem quebras não trava', () => {
    const line = 'G D Em C '.repeat(5_000);
    const t0 = performance.now();
    parseSong(autoFormat(line).text);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
