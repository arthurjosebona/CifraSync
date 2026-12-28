/**
 * Partitura em PDF, pronta para imprimir: usa o mesmo desenho da tela, em 300 pontos por
 * polegada. Tudo acontece no aparelho, sem internet.
 */
import type { Score } from '@cifrasync/core';

import { engrave, type Engraving } from '../components/score/engrave';
import { buildPdf, type PdfPage } from './pdf';

const DPI = 300;
const mm = (n: number) => (n / 25.4) * DPI;
const PAGE = { width: Math.round(mm(210)), height: Math.round(mm(297)) };
const MARGIN = { side: mm(12), top: mm(12), bottom: mm(14) };
/** Largura da pauta na medida do desenho: define o tamanho das notas no papel. */
const WIDTH = 800;
const HEADER = mm(20);
/** Folga acima de cada linha: a casa de repetição encosta no topo. */
const SLACK = 4;
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'Inter, system-ui, sans-serif';

export interface ScorePdfOptions {
  title: string;
  artist?: string;
  /** Para quem é a folha: "Sax tenor (Si♭)". */
  label?: string;
  /** Partes que entram (padrão: todas). */
  parts?: string[];
}

export interface PageLines {
  /** Começo e fim do trecho do desenho que vai nesta página. */
  from: number;
  to: number;
}

/** Distribui as linhas da partitura pelas páginas, sem cortar nenhuma. */
export function splitPages(
  lines: readonly { top: number; height: number }[],
  first: number,
  others: number,
): PageLines[] {
  const pages: PageLines[] = [];
  for (const { top, height } of lines) {
    const page = pages.at(-1);
    const room = pages.length > 1 ? others : first;
    if (page && top + height - page.from <= room) page.to = top + height;
    else pages.push({ from: top, to: top + height });
  }
  return pages;
}

function newPage(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.width;
  canvas.height = PAGE.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Este aparelho não conseguiu desenhar a página.');
  return ctx;
}

function toGray(ctx: CanvasRenderingContext2D): PdfPage {
  const { data } = ctx.getImageData(0, 0, PAGE.width, PAGE.height);
  const gray = new Uint8Array(PAGE.width * PAGE.height);
  for (let i = 0; i < gray.length; i++)
    gray[i] = data[i * 4]! * 0.299 + data[i * 4 + 1]! * 0.587 + data[i * 4 + 2]! * 0.114;
  return { ...PAGE, gray };
}

/** Escreve numa linha só, diminuindo a letra se não couber. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  o: { size: number; font: string; bold?: boolean; align: CanvasTextAlign; max: number },
) {
  const font = (size: number) => `${o.bold ? 'bold ' : ''}${size}px ${o.font}`;
  ctx.font = font(o.size);
  const width = ctx.measureText(text).width;
  if (width > o.max) ctx.font = font((o.size * o.max) / width);
  ctx.textAlign = o.align;
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

/**
 * O que vai para o papel: com o andamento no começo e sem as marcações do acompanhamento (trecho,
 * virada, ataques), que são instruções para o app e não para quem lê.
 */
export function printedScore(score: Score): Score {
  return {
    ...score,
    measures: score.measures.map((m, i) => {
      const { rhythm: _, ...rest } = m;
      // o andamento só aparece quando está escrito num compasso
      return i || m.bpm ? rest : { ...rest, bpm: Math.round(score.bpm) };
    }),
  };
}

export async function scorePdf(score: Score, opts: ScorePdfOptions): Promise<Blob> {
  // o desenho mede os símbolos: precisa da fonte musical carregada
  await document.fonts.load('30px Bravura', '\uE050');
  await document.fonts.ready;

  const printed = printedScore(score);
  const ctx = newPage();
  const usable = PAGE.width - 2 * MARGIN.side;
  const body = PAGE.height - MARGIN.top - MARGIN.bottom;
  const linesOf = (e: Engraving) => [...new Map(e.measures.map((m) => [m.top, m])).values()];
  const draw = (width: number) =>
    engrave(ctx, printed, {
      width,
      zoom: 1,
      lineNumbers: true,
      ...(opts.parts ? { parts: opts.parts } : {}),
    });

  // muitas pautas: diminui até uma linha caber na primeira página
  let width = WIDTH;
  let lines = linesOf(draw(width));
  for (let tries = 0; tries < 6; tries++) {
    const tallest = Math.max(...lines.map((l) => l.height)) + 2 * SLACK;
    const room = ((body - HEADER) * width) / usable;
    if (tallest <= room) break;
    width *= Math.max(1.05, tallest / room);
    lines = linesOf(draw(width));
  }
  const scale = usable / width;
  const pages = splitPages(lines, (body - HEADER) / scale - 2 * SLACK, body / scale - 2 * SLACK);

  function* render(): Generator<PdfPage> {
    for (const [i, page] of pages.entries()) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, PAGE.width, PAGE.height);
      ctx.fillStyle = '#000';
      const top = MARGIN.top + (i ? 0 : HEADER);
      const [middle, right] = [PAGE.width / 2, PAGE.width - MARGIN.side];
      if (!i) {
        fitText(ctx, opts.title, middle, MARGIN.top + mm(7), {
          size: mm(8),
          font: SERIF,
          bold: true,
          align: 'center',
          max: usable,
        });
        const line = { size: mm(4), font: SANS, max: usable / 2 - mm(4) };
        const y = MARGIN.top + mm(15);
        if (opts.label) fitText(ctx, opts.label, MARGIN.side, y, { ...line, align: 'left' });
        if (opts.artist) fitText(ctx, opts.artist, right, y, { ...line, align: 'right' });
      }
      if (pages.length > 1)
        fitText(
          ctx,
          [opts.title, opts.label, `${i + 1}/${pages.length}`].filter(Boolean).join(' · '),
          middle,
          PAGE.height - mm(7),
          { size: mm(3), font: SANS, align: 'center', max: usable },
        );
      // o desenho é refeito a cada página, e só o trecho dela aparece
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, PAGE.width, (page.to - page.from + 2 * SLACK) * scale);
      ctx.clip();
      ctx.translate(MARGIN.side, top - (page.from - SLACK) * scale);
      ctx.scale(scale, scale);
      draw(width);
      ctx.restore();
      yield toGray(ctx);
    }
  }
  return buildPdf([opts.title, opts.label].filter(Boolean).join(' - '), render());
}
