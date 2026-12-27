/**
 * Diagnóstico de uma tentativa: uma causa por vez, da mais grave para a mais fina, e as medidas
 * que ensinam (começo, deriva, pedal, vogal). Os cortes são escolhas do método. Funções puras.
 */
import type { TrainingNote, VocalNoteResult } from '@cifrasync/sync';

import type { SingingPlan, TargetNote } from '../singing';
import { median, type SungPoint } from '../singing-eval';
import type { Item } from './content';

export const CUTS = {
  tolerance: 50,
  shiftedSpread: 60,
  width: 50,
  contour: 50,
  trend: 20,
  onset: 80,
  drift: 30,
  driftSeconds: 1.5,
  escapeSeconds: 0.5,
  vowel: 50,
};

export type Cause =
  | 'nao-cantada'
  | 'outra-oitava'
  | 'contorno'
  | 'deslocado'
  | 'intervalo-largo'
  | 'intervalo-estreito'
  | 'alto'
  | 'baixo'
  | 'foi-puxado';
export type Tip = 'escorregou' | 'caiu-no-fim' | 'subiu-no-fim' | 'vogal-mudou';

export interface Diagnosis {
  right: number;
  total: number;
  above: number;
  below: number;
  otherOctave: number;
  /** Notas em que a melodia foi para o lado errado. */
  contour: number[];
  trend: number | null;
  cause: Cause | null;
}

export function diagnose(notes: readonly { midi: number; cents: number | null }[]): Diagnosis {
  const sung = notes.flatMap((n, i) => {
    if (n.cents === null) return [];
    const octave = Math.round(n.cents / 1200);
    return [{ midi: n.midi, i, octave, cents: n.cents - 1200 * octave }];
  });
  const inTune = (c: number) => Math.abs(c) <= CUTS.tolerance;
  const right = notes.filter((n) => n.cents !== null && inTune(n.cents)).length;
  const out: Diagnosis = {
    right,
    total: notes.length,
    above: sung.filter((n) => n.cents > CUTS.tolerance).length,
    below: sung.filter((n) => n.cents < -CUTS.tolerance).length,
    otherOctave: sung.filter((n) => n.octave && inTune(n.cents)).length,
    contour: [],
    trend: sung.length ? Math.round(median(sung.map((n) => n.cents))) : null,
    cause: null,
  };
  let wide = 0;
  let narrow = 0;
  for (let j = 1; j < sung.length; j++) {
    const a = sung[j - 1]!;
    const b = sung[j]!;
    const asked = (b.midi - a.midi) * 100;
    // só vale entre vizinhas, as duas cantadas
    if (b.i !== a.i + 1 || !asked) continue;
    const got = asked + b.cents - a.cents;
    if (Math.sign(got) !== Math.sign(asked) || Math.abs(got) < CUTS.contour) out.contour.push(b.i);
    else if (Math.abs(got) - Math.abs(asked) > CUTS.width) wide++;
    else if (Math.abs(got) - Math.abs(asked) < -CUTS.width) narrow++;
  }
  if (right === notes.length) return out;
  const cents = sung.map((n) => n.cents);
  const trend = out.trend ?? 0;
  if (sung.length < notes.length / 2) out.cause = 'nao-cantada';
  else if (out.otherOctave > sung.length / 2) out.cause = 'outra-oitava';
  else if (out.contour.length) out.cause = 'contorno';
  else if (
    cents.length > 1 &&
    Math.abs(trend) > CUTS.tolerance &&
    Math.max(...cents) - Math.min(...cents) <= CUTS.shiftedSpread
  )
    out.cause = 'deslocado';
  else if (wide || narrow) out.cause = wide >= narrow ? 'intervalo-largo' : 'intervalo-estreito';
  else if (Math.abs(trend) > CUTS.trend) out.cause = trend > 0 ? 'alto' : 'baixo';
  return out;
}

const quantile = (sorted: readonly number[], q: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;

/** Começo, deriva e firmeza da nota, a partir da curva cantada. */
export function noteDetail(note: TargetNote, result: VocalNoteResult, sung: readonly SungPoint[]) {
  const out: TrainingNote = { midi: note.midi, verdict: result.verdict, cents: result.cents };
  const voiced = sung.flatMap((p) =>
    p.pitch !== null && p.time >= note.start && p.time <= note.end - 0.05
      ? [{ time: p.time, cents: (p.pitch - note.midi) * 100 }]
      : [],
  );
  if (result.cents === null || voiced.length < 10) return out;
  const first = voiced[0]!.time;
  const start = voiced.filter((p) => p.time <= first + 0.15).map((p) => p.cents);
  const slide = median(start) - result.cents;
  if (Math.abs(slide) > CUTS.onset) out.onset = slide > 0 ? 'acima' : 'abaixo';
  const body = voiced.filter((p) => p.time > first + 0.15);
  if (body.length < 10) return out;
  const third = Math.floor(body.length / 3);
  const drift =
    median(body.slice(-third).map((p) => p.cents)) -
    median(body.slice(0, third).map((p) => p.cents));
  if (note.end - note.start >= CUTS.driftSeconds && Math.abs(drift) > CUTS.drift)
    out.drift = drift > 0 ? 'subiu' : 'caiu';
  // tira a deriva, que não é tremor
  const flat = body.map((p, i) => p.cents - (drift * i) / body.length).sort((a, b) => a - b);
  out.spread = Math.round(quantile(flat, 0.75) - quantile(flat, 0.25));
  return out;
}

export interface HeldBar {
  measure: number;
  sung: boolean;
  /** Maior fuga contínua além da tolerância, em segundos. */
  escape: number;
  /** A fuga foi na direção da outra voz. */
  pulled: boolean;
}

/** Quem segura é avaliado por compasso: a mediana da nota inteira esconderia uma fuga curta. */
export function heldBars(plan: SingingPlan, sung: readonly SungPoint[]): HeldBar[] {
  return plan.passage.bars.flatMap((bar, i) => {
    const from = plan.map.times[i]!;
    const to = plan.map.times[i + 1]!;
    const parts = plan.mine.filter((n) => n.start < to - 0.01 && n.end > from + 0.01);
    if (!parts.length || bar.lead) return [];
    let voiced = 0;
    let all = 0;
    let escape = 0;
    let pulled = false;
    for (const n of parts) {
      // ataque e fim da nota não contam; a virada do compasso no meio dela, sim
      const a = Math.max(from, n.start + 0.15);
      const b = Math.min(to, n.end - 0.08);
      let since: number | null = null;
      let run: SungPoint[] = [];
      for (const p of sung) {
        if (p.time < a || p.time >= b) continue;
        all++;
        // respiro não é fuga: só interrompe a contagem
        if (p.pitch === null) {
          since = null;
          run = [];
          continue;
        }
        voiced++;
        if (Math.abs(p.pitch - n.midi) * 100 <= CUTS.tolerance) {
          since = null;
          run = [];
          continue;
        }
        since ??= p.time;
        run.push(p);
        if (p.time - since <= escape) continue;
        escape = p.time - since;
        const other = plan.other.find((o) => o.start <= p.time && o.end > p.time);
        const where = median(run.map((r) => r.pitch!));
        pulled =
          !!other && other.midi !== n.midi
            ? Math.sign(where - n.midi) === Math.sign(other.midi - n.midi)
            : false;
      }
    }
    return [{ measure: bar.measure, sung: voiced > all * 0.25 && voiced > 0, escape, pulled }];
  });
}

export const isFirmBar = (b: HeldBar) => b.sung && b.escape < CUTS.escapeSeconds;

/** Compassos seguidos sem sair da nota. */
export function firmRun(bars: readonly HeldBar[]): number {
  let now = 0;
  let best = 0;
  for (const b of bars) {
    now = isFirmBar(b) ? now + 1 : 0;
    best = Math.max(best, now);
  }
  return best;
}

/** Vogal que mudou a altura, comparando as vogais cantadas na mesma nota. */
export function shiftedVowel(
  notes: readonly { midi: number; cents: number | null }[],
): number | null {
  for (let i = 0; i < notes.length;) {
    let end = i;
    while (end < notes.length && notes[end]!.midi === notes[i]!.midi) end++;
    const group = notes
      .slice(i, end)
      .flatMap((n, k) => (n.cents === null ? [] : [{ k, c: n.cents }]));
    if (group.length > 1) {
      const cents = group.map((g) => g.c);
      if (Math.max(...cents) - Math.min(...cents) > CUTS.vowel) {
        const middle = median(cents);
        const worst = group.reduce((a, b) =>
          Math.abs(b.c - middle) > Math.abs(a.c - middle) ? b : a,
        );
        return i + worst.k;
      }
    }
    i = end;
  }
  return null;
}

export interface Judged {
  passed: boolean;
  right: number;
  total: number;
  notes: TrainingNote[];
  cause: Cause | null;
  tip: Tip | null;
  /** Nota em que a causa ou a dica aparece. */
  at: number | null;
  firmBars?: number;
  bars?: HeldBar[];
}

/** Meta de uma tentativa: até 3 notas, todas; acima, 80% e a última afinada. */
export function passesNotes(verdicts: readonly string[]): boolean {
  const right = verdicts.filter((v) => v === 'afinada').length;
  if (verdicts.length <= 3) return verdicts.length > 0 && right === verdicts.length;
  return right >= Math.ceil(verdicts.length * 0.8) && verdicts.at(-1) === 'afinada';
}

export function judge(
  item: Pick<Item, 'id' | 'papel' | 'passa'>,
  plan: SingingPlan,
  result: readonly VocalNoteResult[],
  sung: readonly SungPoint[],
  /** Trecho cortado para facilitar: a meta escrita do item não se aplica. */
  shortened = false,
): Judged {
  const targets = plan.mine.filter((n) => !n.lead);
  const notes = result.map((r, i) => noteDetail(targets[i]!, r, sung));
  const complete = result.length === targets.length;
  const d = diagnose(notes);
  const base = { right: d.right, total: d.total, notes };
  if (item.papel === 'segurar') {
    const bars = heldBars(plan, sung);
    const firm = firmRun(bars);
    const goal = Math.min(item.passa?.compassosSeguidosSemTroca ?? 4, bars.length);
    const passed = complete && firm >= goal;
    const pulled = bars.findIndex((b) => !isFirmBar(b) && b.pulled);
    const heard = bars.filter((b) => b.sung).length >= bars.length / 2;
    const cause: Cause | null = passed
      ? null
      : !heard
        ? 'nao-cantada'
        : pulled >= 0
          ? 'foi-puxado'
          : d.cause;
    return {
      ...base,
      passed,
      cause,
      tip: passed ? tipOf(notes).tip : null,
      at: null,
      firmBars: firm,
      bars,
    };
  }
  const { passa } = item;
  const passed =
    complete &&
    (passa?.afinadas !== undefined && !shortened
      ? d.right >= passa.afinadas && (!passa.ultimaAfinada || notes.at(-1)?.verdict === 'afinada')
      : passesNotes(notes.map((n) => n.verdict)));
  const vowel = item.id.startsWith('vogal-') ? shiftedVowel(notes) : null;
  if (d.cause && !(passed && d.cause !== 'nao-cantada'))
    return { ...base, passed, cause: d.cause, tip: null, at: d.contour[0] ?? null };
  if (vowel !== null) return { ...base, passed, cause: null, tip: 'vogal-mudou', at: vowel };
  return { ...base, passed, cause: null, ...tipOf(notes) };
}

function tipOf(notes: readonly TrainingNote[]): { tip: Tip | null; at: number | null } {
  const slid = notes.findIndex((n) => n.onset);
  if (slid >= 0) return { tip: 'escorregou', at: slid };
  const moved = notes.findIndex((n) => n.drift);
  if (moved >= 0)
    return { tip: notes[moved]!.drift === 'caiu' ? 'caiu-no-fim' : 'subiu-no-fim', at: moved };
  return { tip: null, at: null };
}

const CAUSE_TEXT: Record<Cause, string> = {
  'nao-cantada': 'Não ouvi quase nada. Confira o microfone.',
  'outra-oitava': 'Notas certas, em outra oitava.',
  contorno: 'Aqui a melodia muda de direção.',
  deslocado: 'O intervalo está certo. Faltou firmar a primeira nota.',
  'intervalo-largo': 'A segunda nota passou do ponto.',
  'intervalo-estreito': 'Faltou chegar à segunda nota.',
  alto: 'Saiu um pouco alto. Menos volume.',
  baixo: 'Saiu um pouco baixo. Vogal mais clara.',
  'foi-puxado': 'Você foi para a outra voz. Ouça a sua nota antes de ela entrar.',
};
const TIP_TEXT: Record<Tip, string> = {
  escorregou: 'Certo. O começo escorregou até a nota: ouça, espere e só então cante.',
  'caiu-no-fim': 'Certo. A nota caiu no fim: mantenha o ar até acabar.',
  'subiu-no-fim': 'Certo. A nota subiu no fim: não empurre.',
  'vogal-mudou': 'A nota mudou junto com a vogal. Mexa menos a boca.',
};

/** Uma frase por tentativa. `plan` afina a frase quando ela depende do desenho pedido. */
export function feedback(j: Judged): string {
  if (j.cause === 'contorno' && j.at !== null && j.at > 0)
    return j.notes[j.at]!.midi > j.notes[j.at - 1]!.midi
      ? 'Aqui a melodia volta a subir.'
      : 'Aqui a melodia volta a descer.';
  if (j.cause === 'outra-oitava') {
    const c = median(j.notes.flatMap((n) => (n.cents === null ? [] : [n.cents])));
    return `Notas certas, uma oitava ${c > 0 ? 'acima' : 'abaixo'}.`;
  }
  if (j.cause) return CAUSE_TEXT[j.cause];
  if (j.tip)
    return j.passed || j.tip === 'vogal-mudou' ? TIP_TEXT[j.tip] : TIP_TEXT[j.tip].slice(7);
  return j.passed ? 'Certo.' : 'Quase todas certas. Cuide da última nota.';
}

/** A pessoa percebeu o que saiu? `null` quando não dá para comparar. */
export function perceived(a: {
  judged: string | null;
  passed: boolean;
  cause: string | null;
  notes: readonly TrainingNote[];
}): boolean | null {
  if (!a.judged || a.cause === 'nao-cantada') return null;
  if (a.notes.length === 1) {
    const c = a.notes[0]!.cents;
    if (c === null) return null;
    const side = Math.abs(c) <= CUTS.tolerance ? 'certo' : c > 0 ? 'alto' : 'baixo';
    return a.judged === side;
  }
  if (a.judged === 'certo') return a.passed;
  if (a.judged === 'perdi') return a.cause === 'contorno';
  return !a.passed && a.cause !== 'contorno';
}
