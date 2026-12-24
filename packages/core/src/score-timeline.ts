/**
 * Linha do tempo da partitura: repetições desdobradas, notas com duração real, metrônomo e
 * a conversão posição ↔ segundos — pelo BPM ou pelos pontos de sincronia do playback.
 */
import {
  beatTicks,
  beatUnitTicks,
  elementTicks,
  elementsTicks,
  measureContexts,
  parseVoices,
  pitchToMidi,
  timeTicks,
  type Score,
  type SyncPoint,
  type TimeSig,
} from './score';

const MAX_BARS = 4000;

/** Ordem em que os compassos são tocados (índices), com repetições, casas, D.C. e D.S. */
export function unrollMeasures(score: Score): number[] {
  const ms = score.measures;
  const out: number[] = [];
  const endings = ms.map((m) => m.ending?.split(',').map(Number) ?? null);
  /** Maior número de casa do grupo de casas vizinho a `i`. */
  const lastEnding = (i: number) => {
    let max = 0;
    for (let k = i; k >= 0 && endings[k]; k--) max = Math.max(max, ...endings[k]!);
    for (let k = i + 1; k < ms.length && endings[k]; k++) max = Math.max(max, ...endings[k]!);
    return max;
  };

  let pos = 0;
  let start = 0;
  let pass = 1;
  let jumped: string | null = null;
  const advance = () => {
    // saiu do grupo de casas: a próxima repetição começa do zero
    if (endings[pos] && !endings[pos + 1]) {
      start = pos + 1;
      pass = 1;
    }
    pos++;
  };

  while (pos < ms.length && out.length < MAX_BARS) {
    const m = ms[pos]!;
    if (m.repeatStart && start !== pos) {
      start = pos;
      pass = 1;
    }
    const wanted = jumped ? lastEnding(pos) : pass;
    if (endings[pos] && !endings[pos]!.includes(wanted)) {
      advance();
      continue;
    }
    out.push(pos);
    if (jumped) {
      // depois do D.C./D.S. as repetições não são refeitas
      if (m.fine && jumped.endsWith('Fine')) break;
      const coda = ms.findIndex((x) => x.coda);
      if (m.toCoda && jumped.endsWith('Coda') && coda >= 0) {
        jumped = 'coda';
        pos = coda;
        continue;
      }
      pos++;
      continue;
    }
    if (m.repeatEnd) {
      const times = typeof m.repeatEnd === 'number' ? m.repeatEnd : Math.max(2, lastEnding(pos));
      if (pass < times) {
        pass++;
        pos = start;
        continue;
      }
      if (!endings[pos + 1]) {
        start = pos + 1;
        pass = 1;
      }
    }
    if (m.jump) {
      jumped = m.jump;
      pos = m.jump.startsWith('DS')
        ? Math.max(
            0,
            ms.findIndex((x) => x.segno),
          )
        : 0;
      continue;
    }
    advance();
  }
  return out;
}

export interface PlayedBar {
  /** Índice do compasso escrito. */
  measure: number;
  start: number;
  length: number;
  time: TimeSig;
  bpm: number;
}

export interface TimelineNote {
  part: string;
  midi: number;
  start: number;
  duration: number;
}

export interface Click {
  tick: number;
  accent: boolean;
}

export interface Timeline {
  bars: PlayedBar[];
  notes: TimelineNote[];
  clicks: Click[];
  /** Fim da partitura, em ticks. */
  end: number;
}

export function buildTimeline(score: Score): Timeline {
  const contexts = measureContexts(score);
  const parsed = score.measures.map((m) =>
    score.parts.map((p) => ({ part: p.id, voices: parseVoices(m.notes[p.id]).voices })),
  );
  const bars: PlayedBar[] = [];
  const notes: TimelineNote[] = [];
  const clicks: Click[] = [];
  /** Notas com ligadura aberta, por parte e voz. */
  let open = new Map<string, Map<number, TimelineNote>>();
  let cursor = 0;

  for (const index of unrollMeasures(score)) {
    const { time, bpm } = contexts[index]!;
    const nominal = timeTicks(time);
    const written = Math.max(
      0,
      ...parsed[index]!.flatMap((p) => p.voices.map((v) => elementsTicks(v))),
    );
    const partial = !!score.measures[index]!.partial && written > 0 && written < nominal;
    // compasso com notas demais se estende: nada se sobrepõe ao compasso seguinte
    const length = partial ? written : Math.max(nominal, written);
    // anacruse no começo: os tempos contam a partir do fim do compasso
    const phase = partial && bars.length === 0 ? nominal - written : 0;
    const beat = beatTicks(time);
    for (let t = Math.ceil(phase / beat) * beat; t < phase + length; t += beat)
      clicks.push({ tick: cursor + t - phase, accent: t === 0 });

    const nextOpen = new Map<string, Map<number, TimelineNote>>();
    for (const { part, voices } of parsed[index]!) {
      voices.forEach((els, v) => {
        const voiceKey = `${part}:${v}`;
        let ties = open.get(voiceKey) ?? new Map<number, TimelineNote>();
        let t = cursor;
        for (const e of els) {
          const duration = elementTicks(e);
          const held = new Map<number, TimelineNote>();
          for (const p of e.pitches) {
            const midi = pitchToMidi(p);
            let note = ties.get(midi);
            if (note) note.duration += duration;
            else {
              note = { part, midi, start: t, duration };
              notes.push(note);
            }
            if (e.tie) held.set(midi, note);
          }
          ties = held;
          t += duration;
        }
        // a ligadura só alcança o próximo compasso se a voz chegou ao fim deste
        if (ties.size && t >= cursor + length) nextOpen.set(voiceKey, ties);
      });
    }
    open = nextOpen;
    bars.push({ measure: index, start: cursor, length, time, bpm });
    cursor += length;
  }
  notes.sort((a, b) => a.start - b.start);
  return { bars, notes, clicks, end: cursor };
}

/** Compasso tocado em que cai o tick. */
export function barAt(timeline: Timeline, tick: number): number {
  let lo = 0;
  let hi = timeline.bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline.bars[mid]!.start <= tick) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

// ---------------------------------------------------------------------------
// Posição ↔ segundos
// ---------------------------------------------------------------------------

/** Função linear por partes: `ticks` e `times` crescentes, com ao menos dois pontos. */
export interface TimeMap {
  ticks: number[];
  times: number[];
}

function interpolate(xs: number[], ys: number[], x: number): number {
  let lo = 0;
  let hi = xs.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  const dx = xs[lo + 1]! - xs[lo]!;
  return ys[lo]! + (dx ? ((x - xs[lo]!) / dx) * (ys[lo + 1]! - ys[lo]!) : 0);
}

export const tickToTime = (map: TimeMap, tick: number) => interpolate(map.ticks, map.times, tick);
export const timeToTick = (map: TimeMap, time: number) => interpolate(map.times, map.ticks, time);

/**
 * Tempo pelo BPM da música. Mudanças de andamento escritas na partitura acompanham na mesma
 * proporção: se a partitura diz 80 e a música está em 100, um trecho em 60 toca em 75.
 */
export function bpmTimeMap(score: Score, timeline: Timeline, bpm: number): TimeMap {
  const unit = score.beatUnit
    ? beatUnitTicks(score.beatUnit)
    : beatTicks(measureContexts(score)[0]!.time);
  const factor = bpm / score.bpm;
  const ticks = [0];
  const times = [0];
  for (const bar of timeline.bars) {
    ticks.push(bar.start + bar.length);
    times.push(times[times.length - 1]! + ((bar.length / unit) * 60) / (bar.bpm * factor));
  }
  return { ticks, times };
}

/** Pontos em ordem, sem repetição e sempre avançando no áudio. */
export function cleanSyncPoints(points: readonly SyncPoint[], bars: number): SyncPoint[] {
  const out: SyncPoint[] = [];
  for (const p of [...points].sort((a, b) => a.bar - b.bar)) {
    if (p.bar < 1 || p.bar > bars) continue;
    const last = out[out.length - 1];
    if (last && (p.bar === last.bar || p.time <= last.time)) continue;
    out.push(p);
  }
  return out;
}

/** Quanto o áudio é mais lento (>1) ou mais rápido (<1) que o BPM. */
export function syncScale(
  nominal: TimeMap,
  timeline: Timeline,
  points: readonly SyncPoint[],
): number {
  const clean = cleanSyncPoints(points, timeline.bars.length);
  if (clean.length < 2) return 1;
  const a = clean[0]!;
  const b = clean[clean.length - 1]!;
  const nom = (p: SyncPoint) => tickToTime(nominal, timeline.bars[p.bar - 1]!.start);
  return (b.time - a.time) / (nom(b) - nom(a));
}

/**
 * Andamento constante que melhor explica as marcas, em BPM inteiro. As marcas são toques à mão, com
 * erro de centésimos: medir por elas dá 80,3 onde a gravação tem 80, e a diferença se acumula até o
 * fim da música. O começo é a média de todas, já no BPM inteiro.
 */
export function steadySync(
  score: Score,
  timeline: Timeline,
  points: readonly SyncPoint[],
): { bpm: number; start: number } | null {
  const clean = cleanSyncPoints(points, timeline.bars.length);
  if (clean.length < 2) return null;
  const nominal = bpmTimeMap(score, timeline, score.bpm);
  const xs = clean.map((p) => tickToTime(nominal, timeline.bars[p.bar - 1]!.start));
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(xs);
  const mt = mean(clean.map((p) => p.time));
  const slope =
    clean.reduce((n, p, i) => n + (xs[i]! - mx) * (p.time - mt), 0) /
    xs.reduce((n, x) => n + (x - mx) ** 2, 0);
  const bpm = Math.max(20, Math.min(400, Math.round(score.bpm / slope)));
  return { bpm, start: mt - (mx * score.bpm) / bpm };
}

/**
 * Tempo pelo áudio. Com um ponto, só desloca o começo e segue o BPM. Com vários, a partitura
 * acompanha a gravação entre um ponto e outro, mesmo que o andamento varie.
 */
export function syncedTimeMap(
  nominal: TimeMap,
  timeline: Timeline,
  points: readonly SyncPoint[],
): TimeMap {
  const clean = cleanSyncPoints(points, timeline.bars.length);
  if (!clean.length) return nominal;
  const scale = syncScale(nominal, timeline, clean);
  const anchors = clean.map((p) => ({
    nominal: tickToTime(nominal, timeline.bars[p.bar - 1]!.start),
    time: p.time,
  }));
  const first = anchors[0]!;
  const last = anchors[anchors.length - 1]!;
  const warp = (t: number) => {
    if (t <= first.nominal) return first.time + (t - first.nominal) * scale;
    if (t >= last.nominal) return last.time + (t - last.nominal) * scale;
    return interpolate(
      anchors.map((a) => a.nominal),
      anchors.map((a) => a.time),
      t,
    );
  };
  return { ticks: nominal.ticks, times: nominal.times.map(warp) };
}
