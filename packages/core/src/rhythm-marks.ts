/**
 * Marcações de acompanhamento de um compasso, num texto curto dentro da partitura:
 * "B fill", "hit+@1 go@3", "hold@1", "style2". O trecho (A–D, introdução, final) e o ritmo (style)
 * valem até a próxima troca; o resto vale só naquele compasso.
 */
export const RHYTHM_PARTS = [
  'intro',
  'intro2',
  'intro3',
  'A',
  'B',
  'C',
  'D',
  'ending',
  'ending2',
  'ending3',
] as const;
export type RhythmPart = (typeof RHYTHM_PARTS)[number];

/**
 * stop = silêncio; hit = ataque curto e silêncio; hold = ataque que fica soando;
 * crash = só um prato por cima do ritmo; go = o ritmo volta.
 */
export type RhythmAction = 'stop' | 'hit' | 'hold' | 'crash' | 'go';
const ACTIONS: readonly RhythmAction[] = ['stop', 'hit', 'hold', 'crash', 'go'];

export interface RhythmEvent {
  action: RhythmAction;
  /** Tempo do compasso, a partir de 1. */
  beat: number;
  /** Ataque com prato (hit e hold). */
  crash: boolean;
}

/** A música tem um ritmo principal (1) e pode trocar para outros (2 a 9) no meio. */
export const MAX_RHYTHM_SLOT = 9;

export interface RhythmMarks {
  /** Ritmo que entra neste compasso; qual arquivo é cada número fica no acompanhamento da música. */
  slot?: number;
  part?: RhythmPart;
  fill?: 'fill' | 'break';
  events: RhythmEvent[];
  /** Palavras que não foram entendidas. */
  unknown: string[];
}

export function parseRhythmMarks(text: string | undefined): RhythmMarks {
  const out: RhythmMarks = { events: [], unknown: [] };
  for (const token of (text ?? '').split(/\s+/).filter(Boolean)) {
    const part = RHYTHM_PARTS.find((p) => p === token);
    const m = /^([a-z]+)(\+?)@(\d+(?:[.,]\d+)?)$/.exec(token);
    const action = ACTIONS.find((a) => a === m?.[1]);
    const beat = Number(m?.[3]?.replace(',', '.'));
    if (part) out.part = part;
    else if (/^style[1-9]$/.test(token)) out.slot = Number(token.slice(5));
    else if (token === 'fill' || token === 'break') out.fill = token;
    else if (action && beat >= 1)
      out.events.push({ action, beat, crash: action === 'crash' || m![2] === '+' });
    else out.unknown.push(token);
  }
  out.events.sort((a, b) => a.beat - b.beat);
  return out;
}

export function formatRhythmMarks(m: Omit<RhythmMarks, 'unknown'>): string {
  return [
    m.slot ? `style${m.slot}` : '',
    m.part ?? '',
    m.fill ?? '',
    ...[...m.events]
      .sort((a, b) => a.beat - b.beat)
      .map((e) => `${e.action}${e.crash && e.action !== 'crash' ? '+' : ''}@${e.beat}`),
  ]
    .filter(Boolean)
    .join(' ');
}

const ACTION_LABEL: Record<RhythmAction, string> = {
  stop: 'Pausa',
  hit: 'Ataque',
  hold: 'Manter',
  crash: 'Prato',
  go: 'Volta',
};

export function rhythmPartLabel(p: RhythmPart): string {
  const n = p.slice(-1);
  if (p.startsWith('intro')) return /\d/.test(n) ? `Introdução ${n}` : 'Introdução';
  if (p.startsWith('ending')) return /\d/.test(n) ? `Final ${n}` : 'Final';
  return p;
}

/** Texto que aparece em cima do compasso: "B · Virada · Ataque+prato 3". */
export function rhythmMarksLabel(text: string | undefined): string {
  const m = parseRhythmMarks(text);
  return [
    m.slot ? `${m.slot}º ritmo` : '',
    m.part ? (m.part.length === 1 ? `Ritmo ${m.part}` : rhythmPartLabel(m.part)) : '',
    m.fill === 'fill' ? 'Virada' : m.fill === 'break' ? 'Breque' : '',
    ...m.events.map((e) => {
      const crash = e.crash && e.action !== 'crash' ? '+prato' : '';
      return `${ACTION_LABEL[e.action]}${crash}${e.beat === 1 ? '' : ` ${`${e.beat}`.replace('.', ',')}`}`;
    }),
  ]
    .filter(Boolean)
    .join(' · ');
}
