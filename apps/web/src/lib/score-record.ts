/** Transforma teclas apertadas durante a gravação em compassos escritos. Funções puras. */
import {
  formatVoices,
  measureContexts,
  parseVoices,
  PPQ,
  type PlayedBar,
  type Score,
  type ScoreElement,
} from '@cifrasync/core';

import { pitchFromMidi, setElements, type Line } from './score-edit';
import { spellTicks } from './score-rhythm';

/** Nota tocada: início e fim em ticks, contados do começo do primeiro compasso gravado. */
export interface RecordedNote {
  midi: number;
  start: number;
  end: number;
}

const SPARE_BARS = 200;

/** O que toca durante a gravação: do compasso `from` em diante, reto, sem a linha gravada. */
export function recordingScore(score: Score, line: Line, from: number, bpm: number): Score {
  const { time } = measureContexts(score)[from]!;
  const measures = score.measures.slice(from).map((m, i) => {
    const { voices } = parseVoices(m.notes[line.part]);
    if (voices[line.voice]) voices[line.voice] = [];
    const t = i === 0 ? `${time.num}/${time.den}` : m.time;
    return { notes: { ...m.notes, [line.part]: formatVoices(voices) }, ...(t ? { time: t } : {}) };
  });
  const spare = Array.from({ length: SPARE_BARS }, () => ({ notes: {} }));
  return { ...score, bpm, measures: [...measures, ...spare] };
}

interface Group {
  start: number;
  end: number;
  midis: number[];
  raw: RecordedNote;
}

/** Encaixa as notas na grade: junta acordes e tira os buraquinhos entre uma nota e outra. */
function quantize(notes: readonly RecordedNote[], bars: readonly PlayedBar[], grid: number) {
  const snap = (t: number) => {
    const b = bars.findLast((x) => x.start <= t) ?? bars[0]!;
    return b.start + Math.min(b.length, Math.round((t - b.start) / grid) * grid);
  };
  const groups: Group[] = [];
  const sorted = [...notes].filter((n) => n.end > n.start).sort((a, b) => a.start - b.start);
  sorted.forEach((n, i) => {
    let start = snap(n.start);
    const last = groups.at(-1);
    if (last && start <= last.start) {
      const together = Math.min(last.raw.end, n.end) - n.start;
      const shorter = Math.min(last.raw.end - last.raw.start, n.end - n.start);
      const following = sorted[i + 1];
      const free = !following || snap(following.start) > last.start + grid;
      if (together > shorter / 2 || !free) {
        // tocadas juntas: acorde
        if (!last.midis.includes(n.midi)) last.midis.push(n.midi);
        last.end = Math.max(last.end, n.end);
        return;
      }
      start = last.start + grid;
    }
    groups.push({ start, end: n.end, midis: [n.midi], raw: n });
  });
  return groups.map((g, i) => {
    const next = groups[i + 1]?.start ?? Infinity;
    // ninguém segura até o último instante: um respiro curto não é pausa
    const gap = next - g.end;
    if (gap < Math.min(0.3 * (next - g.start), 0.45 * PPQ)) return { ...g, end: next };
    // nota longa: soltar um pouco antes ou depois do tempo ainda é o tempo
    const beat = Math.round(g.end / PPQ) * PPQ;
    const slack = g.end - g.start > 1.5 * PPQ ? 0.35 : g.end < beat ? 0.2 : 0;
    const end = Math.abs(beat - g.end) < slack * PPQ ? beat : snap(g.end);
    return { ...g, end: Math.min(next, Math.max(g.start + grid, end)) };
  });
}

export interface Take {
  score: Score;
  /** Primeiro e último compasso escritos. */
  first: number;
  last: number;
}

/**
 * Escreve a gravação na partitura. Só troca do primeiro ao último compasso com nota tocada;
 * notas que passam da barra saem ligadas. `null` se nada foi tocado.
 */
export function transcribe(
  score: Score,
  line: Line,
  from: number,
  bars: readonly PlayedBar[],
  notes: readonly RecordedNote[],
  grid: number,
): Take | null {
  const limit = bars.at(-1)!;
  const groups = quantize(notes, bars, grid).filter((g) => g.start < limit.start + limit.length);
  if (!groups.length) return null;
  const barOf = (t: number) => bars.findLastIndex((b) => b.start <= t);
  const first = barOf(groups[0]!.start);
  const last = barOf(Math.max(...groups.map((g) => g.end)) - 1);

  let next = score;
  if (from + last >= score.measures.length) {
    const missing = from + last + 1 - score.measures.length;
    const extra = Array.from({ length: missing }, () => ({ notes: {} }));
    next = { ...score, measures: [...score.measures, ...extra] };
  }
  const contexts = measureContexts(next);
  for (let i = first; i <= last; i++) {
    const bar = bars[i]!;
    const barEnd = bar.start + bar.length;
    const els: ScoreElement[] = [];
    let at = bar.start;
    const write = (to: number, g: Group | null) => {
      const figures = spellTicks(at - bar.start, to - at, bar.time, !g) ?? [];
      const key = g && contexts[from + barOf(g.start)]!.key;
      const pitches = g ? g.midis.sort((a, b) => a - b).map((m) => pitchFromMidi(m, key!)) : [];
      figures.forEach((f, k) =>
        els.push({ ...f, pitches, tie: !!g && (k < figures.length - 1 || to < g.end) }),
      );
      at = to;
    };
    for (const g of groups) {
      if (g.end <= bar.start || g.start >= barEnd) continue;
      if (g.start > at) write(g.start, null);
      write(Math.min(g.end, barEnd), g);
    }
    // compasso todo em silêncio fica vazio: o desenho já mostra a pausa inteira
    if (els.length && at < barEnd) write(barEnd, null);
    next = setElements(next, { ...line, measure: from + i }, els);
    if (next.measures[from + i]!.partial) {
      const { partial: _p, ...rest } = next.measures[from + i]!;
      next = { ...next, measures: next.measures.with(from + i, rest) };
    }
  }
  return { score: next, first: from + first, last: from + last };
}
