/**
 * Avaliação do canto: compara a altura medida (sem arredondar e sem afinação de instrumento) com
 * a nota pedida. Funções puras.
 */
import type { VocalNoteResult, VocalVerdict } from '@cifrasync/sync';

import type { TargetNote } from './singing';

export interface SungPoint {
  /** Segundos desde o começo do trecho, com os atrasos já descontados. */
  time: number;
  /** Semitons com fração; null = sem voz. */
  pitch: number | null;
}

export const median = (values: readonly number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/** Separa a voz do ruído de fundo, que é medido enquanto ninguém canta. */
export class VoiceGate {
  private noise = 0.001;

  push(f: { level: number; heard: number | null }): number | null {
    if (f.heard === null) this.noise += (Math.min(f.level, 0.02) - this.noise) * 0.05;
    return f.level > Math.max(0.003, this.noise * 3) ? f.heard : null;
  }
}

/** Começo da nota que não conta: consoante, ataque e deslize até a altura. */
const ATTACK = { most: 0.15, share: 0.3 };
/** Fim que não conta: a voz já vai para a próxima nota. */
const RELEASE = { most: 0.08, share: 0.15 };
/** Parte da nota que precisa ter voz para ela valer como cantada. */
const SUNG = 0.25;

function verdictOf(
  pitch: number,
  midi: number,
  others: readonly number[],
  tolerance: number,
): { verdict: VocalVerdict; cents: number } {
  const off = pitch - midi;
  const cents = Math.round(off * 100);
  if (Math.abs(cents) <= tolerance) return { verdict: 'afinada', cents };
  // vozes a um semitom: só vale como a outra quando está mesmo em cima dela
  if (
    others.some((o) => o !== midi && Math.abs(pitch - o) <= Math.min(0.5, Math.abs(o - midi) / 3))
  )
    return { verdict: 'outra-voz', cents };
  const octaves = Math.round(off / 12);
  if (octaves && Math.abs(off - 12 * octaves) <= 0.5) return { verdict: 'outra-oitava', cents };
  if (Math.abs(cents) > 100) return { verdict: 'outra-nota', cents };
  return { verdict: cents < 0 ? 'baixa' : 'alta', cents };
}

/** Resultado de cada nota do trecho. `until`: até onde se cantou, se parou antes do fim. */
export function evaluate(
  targets: readonly TargetNote[],
  other: readonly TargetNote[],
  sung: readonly SungPoint[],
  tolerance: number,
  until = Infinity,
): VocalNoteResult[] {
  return targets
    .filter((n) => !n.lead && n.end <= until + 0.05)
    .map((n) => {
      const length = n.end - n.start;
      const from = n.start + Math.min(ATTACK.most, length * ATTACK.share);
      const to = n.end - Math.min(RELEASE.most, length * RELEASE.share);
      const inside = sung.filter((p) => p.time >= from && p.time <= to);
      const voiced = inside.flatMap((p) => (p.pitch === null ? [] : [p.pitch]));
      const { midi, measure, lastMeasure, start, end } = n;
      const base = { midi, measure, lastMeasure, start, end };
      if (!voiced.length || voiced.length < inside.length * SUNG)
        return { ...base, verdict: 'nao-cantada' as const, cents: null };
      const middle = (from + to) / 2;
      const others = other.filter((o) => o.start <= middle && o.end > middle).map((o) => o.midi);
      return { ...base, ...verdictOf(median(voiced), midi, others, tolerance) };
    });
}

export interface Summary {
  total: number;
  inTune: number;
  /** Porcentagem de notas afinadas. */
  percent: number;
  /** Desvio típico das notas que chegaram perto, em cents; null = nenhuma chegou. */
  trend: number | null;
}

export function summarize(result: readonly VocalNoteResult[]): Summary {
  const inTune = result.filter((n) => n.verdict === 'afinada').length;
  const near = result.flatMap((n) =>
    n.cents !== null && ['afinada', 'baixa', 'alta'].includes(n.verdict) ? [n.cents] : [],
  );
  return {
    total: result.length,
    inTune,
    // para baixo: 100% só quando todas estão afinadas
    percent: result.length ? Math.floor((inTune / result.length) * 100) : 0,
    trend: near.length ? Math.round(median(near)) : null,
  };
}

export function trendLabel(trend: number | null): string {
  if (trend === null) return 'Sem notas perto o bastante para medir a tendência';
  if (Math.abs(trend) < 10) return 'Sem tendência: você fica no centro da nota';
  return trend < 0
    ? `Tendência de cantar baixo (${-trend} cents)`
    : `Tendência de cantar alto (${trend} cents)`;
}

export const VERDICTS: Record<VocalVerdict, { label: string; mark: string }> = {
  afinada: { label: 'Afinada', mark: '✓' },
  baixa: { label: 'Baixa', mark: '▼' },
  alta: { label: 'Alta', mark: '▲' },
  'outra-nota': { label: 'Outra nota', mark: '✕' },
  'outra-oitava': { label: 'Outra oitava', mark: '8ª' },
  'outra-voz': { label: 'Foi para a outra voz', mark: '⇄' },
  'nao-cantada': { label: 'Não cantada', mark: '–' },
};

// ---------------------------------------------------------------------------
// Modo 1: segurar a nota
// ---------------------------------------------------------------------------

export type Hint = 'up' | 'down' | 'ok' | 'octave';

export interface HoldState {
  hint: Hint | null;
  /** Altura cantada, já suavizada. */
  pitch: number | null;
  cents: number | null;
  /** Quanto do tempo pedido a nota já ficou afinada, de 0 a 1. */
  progress: number;
}

/** Janela da mediana: mais de um ciclo de vibrato. */
const SMOOTH = 0.25;
/** Falha curta (respiro, consoante) não zera o tempo. */
const FORGIVE = 0.3;

export class HoldTracker {
  private recent: { time: number; pitch: number }[] = [];
  private since: number | null = null;
  private last = 0;

  constructor(
    private midi: number,
    private tolerance: number,
    private seconds: number,
  ) {}

  push(time: number, pitch: number | null): HoldState {
    if (pitch !== null) this.recent.push({ time, pitch });
    this.recent = this.recent.filter((r) => time - r.time <= SMOOTH);
    const steady = this.recent.length >= 5 ? median(this.recent.map((r) => r.pitch)) : null;
    const off = steady === null ? null : steady - this.midi;
    const cents = off === null ? null : Math.round(off * 100);
    let hint: Hint | null = null;
    if (off !== null && cents !== null) {
      const octaves = Math.round(off / 12);
      if (Math.abs(cents) <= this.tolerance) hint = 'ok';
      else if (octaves && Math.abs(off - 12 * octaves) <= 0.5) hint = 'octave';
      else hint = off < 0 ? 'up' : 'down';
    }
    if (hint === 'ok') {
      this.since ??= time;
      this.last = time;
    } else if (this.since !== null && time - this.last > FORGIVE) this.since = null;
    const progress = this.since === null ? 0 : Math.min(1, (this.last - this.since) / this.seconds);
    return { hint, pitch: steady, cents, progress };
  }
}
