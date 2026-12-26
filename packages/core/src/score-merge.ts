/**
 * Junta duas edições da mesma partitura, feitas ao mesmo tempo a partir da mesma versão.
 * Cada campo de cada compasso (e cada pauta) é comparado em separado: quem escreveu o baixo não
 * atrapalha quem mexeu nas cifras. Só o que os dois mudaram, e de forma diferente, é conflito.
 */
import type { Score, ScoreMeasure } from './score';

export interface MergedScore {
  /** Tudo junto; onde há conflito, fica o lado `mine`. */
  score: Score;
  /** Compassos (a partir de 0) que os dois mudaram. */
  measures: number[];
  /** Os dois mudaram algo que não é de um compasso só (tom, partes, quantidade de compassos). */
  general: boolean;
}

/** Texto igual para conteúdo igual, sem depender da ordem dos campos. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join()}]`;
  if (v && typeof v === 'object')
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${k}:${stable(x)}`)
      .join()}}`;
  return JSON.stringify(v) ?? '';
}
export const sameContent = (a: unknown, b: unknown) => stable(a) === stable(b);

type Dict = Record<string, unknown>;

/** Mescla campo a campo; `deep` são os campos que também se mesclam por dentro. */
function mergeFields(
  base: Dict,
  mine: Dict,
  theirs: Dict,
  onConflict: (key: string) => void,
  deep: readonly string[] = [],
): Dict {
  const out: Dict = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    let value: unknown;
    if (sameContent(mine[k], base[k])) value = theirs[k];
    else if (sameContent(theirs[k], base[k]) || sameContent(mine[k], theirs[k])) value = mine[k];
    else if (deep.includes(k)) {
      value = mergeFields(
        (base[k] ?? {}) as Dict,
        (mine[k] ?? {}) as Dict,
        (theirs[k] ?? {}) as Dict,
        onConflict,
      );
      if (k !== 'notes' && !Object.keys(value as Dict).length) value = undefined;
    } else {
      onConflict(k);
      value = mine[k];
    }
    if (value !== undefined) out[k] = value;
  }
  return out;
}

/** Pauta vazia escrita como texto vazio é o mesmo que pauta ausente. */
function tidy(m: ScoreMeasure): Dict {
  return { ...m, notes: Object.fromEntries(Object.entries(m.notes).filter(([, v]) => v)) };
}

/** Entrou compasso no meio (ou no começo)? Aí o número do compasso já não diz qual é qual. */
function insertedInside(base: Score, longer: Score): boolean {
  const by = longer.measures.length - base.measures.length;
  return base.measures.some((m, i) => {
    const was = tidy(m);
    return (
      !sameContent(was, tidy(longer.measures[i]!)) &&
      !sameContent(was, { notes: {} }) &&
      longer.measures.slice(i + 1, i + by + 1).some((x) => sameContent(was, tidy(x)))
    );
  });
}

export function mergeScores(base: Score, mine: Score, theirs: Score): MergedScore {
  let general = false;
  const conflict = () => {
    general = true;
  };
  const head = ({ measures: _m, parts: _p, ...rest }: Score): Dict => rest;
  const merged = mergeFields(head(base), head(mine), head(theirs), (k) => {
    // a sincronia tem lugar próprio fora da partitura: aqui vale a última
    if (k !== 'playback') conflict();
  });

  const byId = (s: Score) => Object.fromEntries(s.parts.map((p) => [p.id, p])) as Dict;
  const parts = mergeFields(byId(base), byId(mine), byId(theirs), conflict, [
    ...base.parts.map((p) => p.id),
  ]);

  const conflicts: number[] = [];
  let measures: ScoreMeasure[];
  const [n, a, b] = [base.measures.length, mine.measures.length, theirs.measures.length];
  if (a === n && b === n) {
    measures = base.measures.map((m, i) => {
      let clash = false;
      const out = mergeFields(
        tidy(m),
        tidy(mine.measures[i]!),
        tidy(theirs.measures[i]!),
        () => {
          clash = true;
        },
        ['notes', 'lyrics'],
      );
      if (clash) conflicts.push(i);
      return out as unknown as ScoreMeasure;
    });
  } else if (sameContent(base.measures.map(tidy), mine.measures.map(tidy))) {
    measures = theirs.measures;
  } else if (sameContent(base.measures.map(tidy), theirs.measures.map(tidy))) {
    measures = mine.measures;
  } else if (
    (b === n && a > n && !insertedInside(base, mine)) ||
    (a === n && b > n && !insertedInside(base, theirs))
  ) {
    // um lado só acrescentou compassos no fim: os antigos ainda se correspondem
    const longer = a > b ? mine : theirs;
    const cut = (s: Score): Score => ({ ...s, measures: s.measures.slice(0, n) });
    const inner = mergeScores(base, cut(mine), cut(theirs));
    conflicts.push(...inner.measures);
    measures = [...inner.score.measures, ...longer.measures.slice(n)];
  } else {
    general = true;
    measures = mine.measures;
  }

  const order = [...new Set([...theirs.parts, ...mine.parts].map((p) => p.id))];
  return {
    score: {
      ...(merged as unknown as Omit<Score, 'parts' | 'measures'>),
      parts: order.flatMap((id) => (parts[id] ? [parts[id] as Score['parts'][number]] : [])),
      measures,
    },
    measures: conflicts,
    general,
  };
}
