/**
 * Desenha a partitura em SVG com o VexFlow e devolve onde ficou cada coisa (para o cursor, o
 * destaque e o clique). Só este arquivo conhece o VexFlow.
 */
import {
  beatToTick,
  elementTicks,
  lyricSyllables,
  lyricVerses,
  measureContexts,
  parseChordMarks,
  parseKey,
  parseVoices,
  pitchToStep,
  rhythmMarksLabel,
  timeTicks,
  keyFromPc,
  type Score,
  type ScoreClef,
  type ScoreElement,
} from '@cifrasync/core';
import {
  Accidental,
  Annotation,
  Barline,
  Beam,
  CanvasContext,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Stem,
  Tuplet,
  Voice,
  type RenderContext,
} from 'vexflow/bravura';

export interface NoteRef {
  measure: number;
  part: string;
  voice: number;
  index: number;
}

export interface NoteBox extends NoteRef {
  x: number;
  y: number;
  /** Posição dentro do compasso, em ticks. */
  tick: number;
  duration: number;
  el: SVGElement | undefined;
}

export interface MeasureBox {
  x: number;
  width: number;
  /** Topo e altura do sistema em que o compasso está. */
  top: number;
  height: number;
  /** Pares (tick, x) para mover o cursor dentro do compasso. */
  stops: { tick: number; x: number }[];
  staves: { part: string; top: number; bottom: number }[];
  /** Linha de base das cifras. */
  chordY: number;
}

export interface ChordBox {
  measure: number;
  /** Ordem dentro do compasso, pelo tempo. */
  index: number;
  x: number;
  y: number;
  width: number;
  el: SVGElement | undefined;
}

export interface Engraving {
  measures: MeasureBox[];
  notes: NoteBox[];
  chords: ChordBox[];
  height: number;
}

/** Nota da linha do meio de cada clave (em passos diatônicos) e deslocamento de oitava. */
const CLEFS: Record<
  ScoreClef,
  { vex: string; annotation?: string; middle: number; octave: number }
> = {
  treble: { vex: 'treble', middle: 4 * 7 + 6, octave: 0 },
  treble8: { vex: 'treble', annotation: '8vb', middle: 3 * 7 + 6, octave: 1 },
  bass: { vex: 'bass', middle: 3 * 7 + 1, octave: 0 },
  alto: { vex: 'alto', middle: 4 * 7, octave: 0 },
  tenor: { vex: 'tenor', middle: 3 * 7 + 5, octave: 0 },
};
const LETTERS = 'cdefgab';
const ACC = { [-2]: 'bb', [-1]: 'b', 0: '', 1: '#', 2: '##' } as Record<number, string>;
const DURATION: Record<number, string> = { 1: 'w', 2: 'h', 4: 'q', 8: '8', 16: '16', 32: '32' };

const SPACE = 10; // altura entre linhas da pauta
const CHORD_FONT = 15;
const LYRIC_FONT = 13;
const LYRIC_LINE = 17;
const TEXT = 'Inter, system-ui, sans-serif';

const stepKey = (step: number) => `${LETTERS[((step % 7) + 7) % 7]}/${Math.floor(step / 7)}`;

/** Armadura que o VexFlow conhece; tons impossíveis (G#) viram o enarmônico usual. */
function keySpec(name: string): string {
  const key = parseKey(name) ?? parseKey('C')!;
  const valid = key.minor
    ? [
        'Am',
        'Em',
        'Bm',
        'F#m',
        'C#m',
        'G#m',
        'D#m',
        'A#m',
        'Dm',
        'Gm',
        'Cm',
        'Fm',
        'Bbm',
        'Ebm',
        'Abm',
      ]
    : ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'];
  const spec = key.tonic.name + (key.minor ? 'm' : '');
  if (valid.includes(spec)) return spec;
  const usual = keyFromPc(key.tonic.pc, key.minor);
  return usual.tonic.name + (usual.minor ? 'm' : '');
}

const textWidth = (() => {
  let ctx: CanvasRenderingContext2D | null = null;
  return (text: string, font: string) => {
    ctx ??= document.createElement('canvas').getContext('2d');
    if (!ctx) return text.length * 8;
    ctx.font = font;
    return ctx.measureText(text).width;
  };
})();

interface BuiltVoice {
  part: string;
  voice: number;
  elements: ScoreElement[];
  notes: StaveNote[];
  vex: Voice;
  beams: Beam[];
  tuplets: Tuplet[];
  /** Alturas (passos) da mais aguda e da mais grave, para reservar espaço. */
  high: number;
  low: number;
}

interface BuiltMeasure {
  index: number;
  parts: { part: string; voices: BuiltVoice[] }[];
  minWidth: number;
  chords: { text: string; tick: number }[];
  length: number;
}

function buildVoice(
  part: { id: string; clef: ScoreClef },
  elements: ScoreElement[],
  voice: number,
  voiceCount: number,
  timeSpec: string,
  syllables: string[][],
): BuiltVoice {
  const clef = CLEFS[part.clef];
  const direction = voiceCount > 1 ? (voice === 0 ? Stem.UP : Stem.DOWN) : undefined;
  const restStep = clef.middle + clef.octave * 7 + (voiceCount > 1 ? (voice === 0 ? 4 : -4) : 0);
  const middleStep = clef.middle + clef.octave * 7;
  let high = -Infinity;
  let low = Infinity;
  let sung = 0;

  const notes = (elements.length ? elements : [null]).map((e, i) => {
    if (!e)
      // pauta vazia: pausa do compasso inteiro, no centro
      return new StaveNote({
        keys: [stepKey(clef.middle + clef.octave * 7)],
        duration: 'wr',
        clef: clef.vex,
        alignCenter: true,
      });
    const steps = e.pitches.map((p) => pitchToStep(p) + clef.octave * 7);
    // espaço da haste (3 espaços e meio = 7 passos), da barra e do número da quiáltera
    const extra = 7 + (e.tuplet ? 4 : 0);
    const near = e.base >= 8 ? 2 : 0; // numa barra, a haste segue o grupo
    for (const s of steps) {
      const up = direction ? direction === Stem.UP : steps[0]! < middleStep + near;
      const down = direction ? direction === Stem.DOWN : steps.at(-1)! >= middleStep - near;
      high = Math.max(high, s + (up ? extra : 1));
      low = Math.min(low, s - (down ? extra : 1));
    }
    const note = new StaveNote({
      keys: steps.length
        ? e.pitches.map((p, k) => {
            const [letter, octave] = stepKey(steps[k]!).split('/');
            return `${letter}${ACC[p.acc] ?? ''}/${octave}`;
          })
        : [stepKey(restStep)],
      duration: DURATION[e.base]! + (steps.length ? '' : 'r'),
      dots: e.dots,
      clef: clef.vex,
      ...(direction ? { stemDirection: direction } : { autoStem: true }),
    });
    for (let d = 0; d < e.dots; d++) Dot.buildAndAttach([note], { all: true });
    // a letra entra como anotação só para reservar largura; o texto é desenhado depois,
    // alinhado embaixo da pauta
    if (voice === 0 && steps.length && !elements[i - 1]?.tie) {
      const widest = syllables
        .map((v) => v[sung] ?? '')
        .reduce((a, b) => (b.length > a.length ? b : a), '');
      if (widest && widest !== '_') {
        const a = new Annotation(`${widest} `);
        a.setFont(TEXT, LYRIC_FONT);
        a.setVerticalJustification(Annotation.VerticalJustify.BOTTOM);
        a.draw = () => undefined;
        note.addModifier(a);
      }
      sung++;
    }
    return note;
  });

  // quiálteras antes da voz: mudam a duração das notas
  const tuplets: Tuplet[] = [];
  for (let i = 0; i < elements.length;) {
    const t = elements[i]!.tuplet;
    if (!t) {
      i++;
      continue;
    }
    let j = i;
    while (j < elements.length && elements[j]!.tuplet?.id === t.id) j++;
    tuplets.push(
      new Tuplet(notes.slice(i, j), {
        numNotes: t.num,
        notesOccupied: t.den,
        ...(direction ? { location: direction } : {}),
      }),
    );
    i = j;
  }
  const beams = elements.length
    ? Beam.generateBeams(notes, {
        groups: Beam.getDefaultBeamGroups(timeSpec),
        ...(direction ? { stemDirection: direction } : {}),
      })
    : [];
  const vex = new Voice({ numBeats: 4, beatValue: 4 }).setMode(Voice.Mode.SOFT).addTickables(notes);
  return { part: part.id, voice, elements, notes, vex, beams, tuplets, high, low };
}

/** Desenha numa página da tela (SVG) ou num canvas já posicionado e com escala (PDF). */
export function engrave(
  target: HTMLDivElement | CanvasRenderingContext2D,
  score: Score,
  opts: {
    width: number;
    zoom: number;
    parts?: string[];
    /** Número só no começo de cada linha, como no papel (padrão: em todos os compassos). */
    lineNumbers?: boolean;
  },
): Engraving {
  const container = target instanceof HTMLDivElement ? target : null;
  container?.replaceChildren();
  const width = Math.max(260, opts.width / opts.zoom);
  const parts = score.parts.filter((p) => !opts.parts || opts.parts.includes(p.id));
  const contexts = measureContexts(score);
  const verses = Math.max(
    0,
    ...score.measures.flatMap((m) => parts.map((p) => lyricVerses(m.lyrics?.[p.id]).length)),
  );
  const hasLyrics = (part: string) =>
    score.measures.some((m) => lyricVerses(m.lyrics?.[part]).length > 0);

  const renderer = container && new Renderer(container, Renderer.Backends.SVG);
  const ctx: RenderContext =
    renderer?.getContext() ?? new CanvasContext(target as CanvasRenderingContext2D);
  ctx.setFillStyle('currentColor');
  ctx.setStrokeStyle('currentColor');

  // ------------------------------------------------------------ compassos
  const built = score.measures.map((m, index): BuiltMeasure => {
    const { time, key } = contexts[index]!;
    const timeSpec = `${time.num}/${time.den}`;
    const bParts = parts.map((part) => {
      const { voices } = parseVoices(m.notes[part.id]);
      // segunda voz vazia não ocupa a pauta
      const used = voices.filter((v, i) => i === 0 || v.length);
      const syllables = lyricVerses(m.lyrics?.[part.id]).map(lyricSyllables);
      return {
        part: part.id,
        voices: used.map((els, v) => buildVoice(part, els, v, used.length, timeSpec, syllables)),
      };
    });
    const formatter = new Formatter();
    for (const p of bParts) {
      const vex = p.voices.map((v) => v.vex);
      Accidental.applyAccidentals(vex, keySpec(key));
      formatter.joinVoices(vex);
    }
    const all = bParts.flatMap((p) => p.voices.map((v) => v.vex));
    const chords = parseChordMarks(m.chords)
      .sort((a, c) => a.beat - c.beat)
      .map((c) => ({ text: c.text, tick: beatToTick(c.beat, time) }));
    const chordsWidth = chords.reduce(
      (sum, c) => sum + textWidth(c.text, `bold ${CHORD_FONT}px ${TEXT}`) + 12,
      0,
    );
    const written = Math.max(
      0,
      ...bParts.flatMap((p) =>
        p.voices.map((v) => v.elements.reduce((s, e) => s + elementTicks(e), 0)),
      ),
    );
    const nominal = timeTicks(time);
    return {
      index,
      parts: bParts,
      chords,
      length: m.partial && written ? written : Math.max(nominal, written),
      minWidth:
        Math.max(all.length ? formatter.preCalculateMinTotalWidth(all) : 0, chordsWidth, 50) + 26,
    };
  });

  /** Clave, armadura e fórmula no começo do compasso. */
  const decorate = (stave: Stave, partClef: ScoreClef, i: number, systemStart: boolean) => {
    const c = contexts[i]!;
    const prev = contexts[i - 1];
    const m = score.measures[i]!;
    if (systemStart) stave.addClef(CLEFS[partClef].vex, undefined, CLEFS[partClef].annotation);
    if (systemStart || prev?.key !== c.key)
      stave.addKeySignature(keySpec(c.key), !systemStart && prev ? keySpec(prev.key) : undefined);
    if (!prev || prev.time.num !== c.time.num || prev.time.den !== c.time.den)
      stave.addTimeSignature(`${c.time.num}/${c.time.den}`);
    if (m.repeatStart) stave.setBegBarType(Barline.type.REPEAT_BEGIN);
    if (m.repeatEnd) stave.setEndBarType(Barline.type.REPEAT_END);
    else if (i === score.measures.length - 1 || m.fine) stave.setEndBarType(Barline.type.END);
  };
  const headerWidth = (i: number, systemStart: boolean) =>
    Math.max(
      0,
      ...parts.map((p) => {
        const s = new Stave(0, 0, 400);
        decorate(s, p.clef, i, systemStart);
        return s.getNoteStartX() - s.getX();
      }),
    );

  // ------------------------------------------------------------ quebra em sistemas
  const systems: { items: BuiltMeasure[]; widths: number[] }[] = [];
  const left = parts.length > 1 ? 18 : 8; // o colchete fica à esquerda das pautas
  const usable = width - left - 8;
  for (const b of built) {
    const inner = headerWidth(b.index, false) + b.minWidth;
    const current = systems[systems.length - 1];
    if (current && current.widths.reduce((a, w) => a + w, 0) + inner <= usable) {
      current.items.push(b);
      current.widths.push(inner);
    } else {
      systems.push({ items: [b], widths: [headerWidth(b.index, true) + b.minWidth] });
    }
  }

  // ------------------------------------------------------------ desenho
  const measures: MeasureBox[] = [];
  const noteBoxes: NoteBox[] = [];
  const chordBoxes: ChordBox[] = [];
  const drawn = new Map<string, { note: StaveNote; system: number; element: ScoreElement }>();
  const refKey = (r: NoteRef) => `${r.measure}|${r.part}|${r.voice}|${r.index}`;
  let y = 6;

  systems.forEach((system, s) => {
    const total = system.widths.reduce((a, b) => a + b, 0);
    // último sistema curto não é esticado até a margem
    const isLast = s === systems.length - 1;
    const stretch = isLast && total < usable * 0.6 ? 1.15 : usable / total;
    const hasTop = system.items.some(({ index }) => {
      const m = score.measures[index]!;
      return m.section || m.ending || m.segno || m.coda || m.bpm || m.rhythm;
    });
    const top = y;

    // altura de cada pauta conforme as notas mais agudas e mais graves
    let staffY = y + (hasTop ? 26 : 4) + (system.items.some((b) => b.chords.length) ? 24 : 6);
    const rows = parts.map((part) => {
      const middle = CLEFS[part.clef].middle + CLEFS[part.clef].octave * 7;
      const voices = system.items.flatMap((b) => b.parts.find((p) => p.part === part.id)!.voices);
      const high = Math.max(...voices.map((v) => v.high), middle);
      const low = Math.min(...voices.map((v) => v.low), middle);
      const over = (Math.max(0, high - middle - 4) / 2) * SPACE;
      const under = (Math.max(0, middle - 4 - low) / 2) * SPACE;
      const staffTop = staffY + over;
      const staffBottom = staffTop + 4 * SPACE;
      const lyricY = staffBottom + under + 18;
      staffY = hasLyrics(part.id)
        ? lyricY + (verses - 1) * LYRIC_LINE + 16
        : staffBottom + under + 22;
      return { part, staffTop, staffBottom, lyricY, over };
    });
    const bottom = staffY;

    let x = left;
    const firstStaves: Stave[] = [];
    system.items.forEach((b, col) => {
      const m = score.measures[b.index]!;
      const w = system.widths[col]! * stretch;
      const staves = rows.map(({ part, staffTop }) => {
        const stave = new Stave(x, staffTop, w, { spaceAboveStaffLn: 0 });
        decorate(stave, part.clef, b.index, col === 0);
        return stave;
      });
      // notas de todas as pautas começam no mesmo lugar
      const startX = Math.max(...staves.map((st) => st.getNoteStartX()));
      staves.forEach((st) => st.setNoteStartX(startX));
      for (const st of staves) {
        st.setStyle({ strokeStyle: 'currentColor', fillStyle: 'currentColor' });
        st.setContext(ctx).drawWithStyle();
      }
      if (col === 0) firstStaves.push(...staves);
      else if (staves.length > 1)
        new StaveConnector(staves[0]!, staves[staves.length - 1]!)
          .setType('singleLeft')
          .setContext(ctx)
          .draw();
      if (col === system.items.length - 1 && staves.length > 1)
        new StaveConnector(staves[0]!, staves[staves.length - 1]!)
          .setType('singleRight')
          .setContext(ctx)
          .draw();

      const all = b.parts.flatMap((p) => p.voices.map((v) => v.vex));
      b.parts.forEach((p, k) => p.voices.forEach((v) => v.vex.setStave(staves[k]!)));
      const formatter = new Formatter();
      b.parts.forEach((p) => formatter.joinVoices(p.voices.map((v) => v.vex)));
      if (all.length) formatter.format(all, Math.max(40, x + w - startX - 18));

      const stops = new Map<number, number>();
      b.parts.forEach((p, k) => {
        for (const v of p.voices) {
          v.vex.draw(ctx, staves[k]!);
          v.beams.forEach((beam) => beam.setContext(ctx).draw());
          v.tuplets.forEach((t) => t.setContext(ctx).draw());
          let tick = 0;
          let sung = 0;
          const lines = lyricVerses(m.lyrics?.[p.part]).map(lyricSyllables);
          v.notes.forEach((note, i) => {
            const element = v.elements[i];
            const duration = element ? elementTicks(element) : b.length;
            const cx = element
              ? (note.getNoteHeadBeginX() + note.getNoteHeadEndX()) / 2
              : (startX + x + w) / 2;
            if (element) {
              stops.set(tick, Math.min(stops.get(tick) ?? Infinity, cx));
              const ref = { measure: b.index, part: p.part, voice: v.voice, index: i };
              const ys = note.getYs();
              noteBoxes.push({
                ...ref,
                x: cx,
                y: ys.reduce((a, c) => a + c, 0) / ys.length,
                tick,
                duration,
                el: note.getSVGElement(),
              });
              drawn.set(refKey(ref), { note, system: s, element });
              if (v.voice === 0 && element.pitches.length && !v.elements[i - 1]?.tie) {
                drawLyrics(ctx, lines, sung, cx, rows[k]!.lyricY);
                sung++;
              }
            }
            tick += duration;
          });
        }
      });

      const list = [...stops]
        .map(([tick, sx]) => ({ tick, x: sx }))
        .sort((a, c) => a.tick - c.tick);
      if (!list.length || list[0]!.tick > 0) list.unshift({ tick: 0, x: startX + 6 });
      list.push({ tick: b.length, x: x + w });
      const chordY = rows[0]!.staffTop - rows[0]!.over - 10;
      drawMarks(ctx, score, b, list, chordBoxes, {
        x,
        right: x + w,
        top,
        staffTop: rows[0]!.staffTop,
        chordY,
        systemStart: col === 0,
        numbered: col === 0 || !opts.lineNumbers,
      });
      measures[b.index] = {
        x,
        width: w,
        top,
        height: bottom - top,
        stops: list,
        chordY,
        staves: rows.map((r) => ({ part: r.part.id, top: r.staffTop, bottom: r.staffBottom })),
      };
      x += w;
    });
    if (firstStaves.length > 1) {
      const ends = [firstStaves[0]!, firstStaves[firstStaves.length - 1]!] as const;
      new StaveConnector(...ends).setType('singleLeft').setContext(ctx).draw();
      new StaveConnector(...ends).setType('bracket').setContext(ctx).draw();
    }
    y = bottom + 10;
  });

  drawTies(
    ctx,
    score,
    parts.map((p) => p.id),
    drawn,
    refKey,
  );

  renderer?.resize(width * opts.zoom, y * opts.zoom);
  const svg = container?.querySelector('svg');
  svg?.setAttribute('viewBox', `0 0 ${width} ${y}`);
  svg?.setAttribute('aria-hidden', 'true');
  return { measures, notes: noteBoxes, chords: chordBoxes, height: y };
}

function text(
  ctx: RenderContext,
  value: string,
  x: number,
  y: number,
  o: { size: number; bold?: boolean; center?: boolean; className?: string; font?: string },
) {
  ctx.save();
  ctx.setFont(o.font ?? TEXT, o.size, o.bold ? 'bold' : 'normal');
  const w = o.center
    ? textWidth(value, `${o.bold ? 'bold ' : ''}${o.size}px ${o.font ?? TEXT}`)
    : 0;
  const group = ctx.openGroup(o.className ?? 'score-text') as SVGElement | undefined;
  ctx.fillText(value, x - w / 2, y);
  ctx.closeGroup();
  ctx.restore();
  return group;
}

function drawLyrics(ctx: RenderContext, verses: string[][], index: number, x: number, y: number) {
  verses.forEach((syllables, v) => {
    const s = syllables[index];
    if (s && s !== '_') text(ctx, s, x, y + v * LYRIC_LINE, { size: LYRIC_FONT, center: true });
  });
}

function drawMarks(
  ctx: RenderContext,
  score: Score,
  b: BuiltMeasure,
  stops: { tick: number; x: number }[],
  boxes: ChordBox[],
  at: {
    x: number;
    right: number;
    top: number;
    staffTop: number;
    chordY: number;
    systemStart: boolean;
    numbered: boolean;
  },
) {
  const m = score.measures[b.index]!;
  let free = -Infinity; // cifras próximas não se encavalam: sempre sobra um espaço
  b.chords.forEach((c, index) => {
    const cx = Math.max(xAtTick(stops, c.tick) - 5, free);
    const width = textWidth(c.text, `bold ${CHORD_FONT}px ${TEXT}`);
    free = cx + width + 8;
    const el = text(ctx, c.text, cx, at.chordY, {
      size: CHORD_FONT,
      bold: true,
      className: 'score-chord',
    });
    boxes.push({ measure: b.index, index, x: cx, y: at.chordY, width, el });
  });
  let x = at.x + 2;
  const y = at.top + 14;
  if (m.ending) {
    // casa de repetição: contínua enquanto os compassos vizinhos tiverem a mesma
    const first = score.measures[b.index - 1]?.ending !== m.ending;
    const last = score.measures[b.index + 1]?.ending !== m.ending;
    ctx.save();
    ctx.setLineWidth(1.2);
    ctx.beginPath();
    if (first) ctx.moveTo(at.x + 1, at.top + 16).lineTo(at.x + 1, at.top);
    else ctx.moveTo(at.x, at.top);
    ctx.lineTo(at.right - (last ? 3 : 0), at.top);
    if (last && m.repeatEnd) ctx.lineTo(at.right - 3, at.top + 16);
    ctx.stroke();
    ctx.restore();
    if (first) {
      const label = `${m.ending.replace(/,/g, '. ')}.`;
      text(ctx, label, at.x + 6, y, { size: 12, bold: true });
      x += textWidth(label, `bold 12px ${TEXT}`) + 14;
    }
  }
  const put = (
    value: string,
    o: { size: number; bold?: boolean; font?: string; className?: string },
  ) => {
    text(ctx, value, x, y, o);
    x += textWidth(value, `${o.bold ? 'bold ' : ''}${o.size}px ${o.font ?? TEXT}`) + 10;
  };
  if (m.segno) put('\uE047', { size: 22, font: 'Bravura' });
  if (m.coda) put('\uE048', { size: 22, font: 'Bravura' });
  if (m.section) put(m.section, { size: 13, bold: true, className: 'score-section' });
  if (m.bpm) put(`♩ = ${m.bpm}`, { size: 12 });
  if (m.rhythm) put(rhythmMarksLabel(m.rhythm), { size: 11, className: 'score-rhythm' });
  // na virada de linha o número sobe, para não bater na clave
  if (b.index > 0 && at.numbered)
    text(ctx, String(b.index + 1), at.x + 1, at.staffTop - (at.systemStart ? 16 : 4), {
      size: 9,
      className: 'score-number',
    });
  const end = [
    m.toCoda ? 'Ao Coda' : '',
    m.fine ? 'Fine' : '',
    m.jump ? m.jump.replace(/^D([CS])/, 'D.$1.') : '',
    typeof m.repeatEnd === 'number' && m.repeatEnd > 2 ? `${m.repeatEnd}×` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  if (end) {
    const w = textWidth(end, `bold 12px ${TEXT}`);
    text(ctx, end, at.right - w - 4, at.staffTop + 4 * SPACE + 20, { size: 12, bold: true });
  }
}

/** Ligaduras entre notas iguais, inclusive na virada de compasso e de sistema. */
function drawTies(
  ctx: RenderContext,
  score: Score,
  parts: string[],
  drawn: Map<string, { note: StaveNote; system: number; element: ScoreElement }>,
  refKey: (r: NoteRef) => string,
) {
  for (const part of parts)
    for (const voice of [0, 1, 2, 3])
      for (let measure = 0; measure < score.measures.length; measure++)
        for (let index = 0; ; index++) {
          const from = drawn.get(refKey({ measure, part, voice, index }));
          if (!from) break;
          if (!from.element.tie) continue;
          const to =
            drawn.get(refKey({ measure, part, voice, index: index + 1 })) ??
            drawn.get(refKey({ measure: measure + 1, part, voice, index: 0 }));
          if (!to) continue;
          const steps = to.element.pitches.map(pitchToStep);
          from.element.pitches.forEach((p, i) => {
            const j = steps.indexOf(pitchToStep(p));
            if (j < 0) return;
            const tie = (firstNote?: StaveNote, lastNote?: StaveNote) =>
              new StaveTie({
                firstNote,
                lastNote,
                firstIndexes: [i],
                lastIndexes: [j],
              } as ConstructorParameters<typeof StaveTie>[0])
                .setContext(ctx)
                .draw();
            if (from.system === to.system) tie(from.note, to.note);
            else {
              tie(from.note, undefined);
              tie(undefined, to.note);
            }
          });
        }
}

/** Posição horizontal de um tick dentro do compasso. */
/** O contrário de `xAtTick`: a posição no compasso de um ponto da tela. */
export function tickAtX(stops: { tick: number; x: number }[], x: number): number {
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (x <= b.x)
      return b.x === a.x
        ? a.tick
        : a.tick + Math.max(0, (x - a.x) / (b.x - a.x)) * (b.tick - a.tick);
  }
  return stops[stops.length - 1]!.tick;
}

export function xAtTick(stops: { tick: number; x: number }[], tick: number): number {
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1]!;
    const b = stops[i]!;
    if (tick <= b.tick)
      return (
        a.x +
        (b.tick === a.tick ? 0 : Math.max(0, (tick - a.tick) / (b.tick - a.tick)) * (b.x - a.x))
      );
  }
  return stops[stops.length - 1]!.x;
}
