import type { VocalNoteResult, VocalVerdict } from '@cifrasync/sync';
import { useEffect, useRef, useState } from 'react';

import type { TargetNote } from '../../lib/singing';
import { VERDICTS, type SungPoint } from '../../lib/singing-eval';
import { noteName } from './parts';

const HEIGHT = 240;
/** Pixels por segundo. */
const SPEED = 90;
/** Onde fica o cursor, na largura da área. */
const CURSOR = 0.3;
const GUTTER = 34;

const TINT: Record<VocalVerdict, string> = {
  afinada: '--sing-ok',
  baixa: '--sing-near',
  alta: '--sing-near',
  'outra-nota': '--sing-off',
  'outra-oitava': '--sing-other',
  'outra-voz': '--sing-other',
  'nao-cantada': '--muted',
};

interface Props {
  mine: readonly TargetNote[];
  other: readonly TargetNote[];
  seconds: number;
  musicKey: string;
  tolerance: number;
  result?: readonly VocalNoteResult[] | undefined;
  /** Ao vivo: o instante que se ouve e a voz até agora. Sem isto, a área é rolada à mão. */
  live?: (() => { time: number; sung: readonly SungPoint[] }) | undefined;
  sung?: readonly SungPoint[] | undefined;
  /** Segundo em que o gráfico abre, quando é rolado à mão. */
  from?: number;
}

/** Notas do trecho como faixas (altura × tempo) e, por cima, a linha cantada. */
export function PitchRoll(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState(props.from ?? 0);
  const drag = useRef<{ x: number; at: number } | null>(null);
  const isLive = !!props.live;
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const el = canvas.current!;
    let frame = 0;
    const render = () => {
      const p = latest.current;
      const now = p.live?.() ?? { time: at, sung: p.sung ?? [] };
      draw(el, p, now.time, now.sung);
    };
    const loop = () => {
      frame = requestAnimationFrame(loop);
      render();
    };
    if (isLive) loop();
    else render();
    const ro = new ResizeObserver(render);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [isLive, at, props.mine, props.sung, props.result, props.tolerance]);

  const move = (t: number) => setAt(Math.max(0, Math.min(props.seconds, t)));
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      <canvas
        ref={canvas}
        role="img"
        aria-label={
          props.result
            ? 'Gráfico das notas pedidas com a linha cantada por cima'
            : 'Gráfico das notas do trecho'
        }
        style={{ height: HEIGHT }}
        className={`block w-full ${isLive ? '' : 'cursor-grab touch-pan-y'}`}
        onPointerDown={(e) => {
          if (isLive) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, at };
        }}
        onPointerMove={(e) => {
          if (drag.current) move(drag.current.at - (e.clientX - drag.current.x) / SPEED);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      {!isLive && (
        <input
          type="range"
          aria-label="Percorrer o trecho"
          min={0}
          max={props.seconds}
          step={0.05}
          value={at}
          onChange={(e) => move(Number(e.target.value))}
          className="block h-9 w-full px-3 accent-(--accent)"
        />
      )}
    </div>
  );
}

function draw(el: HTMLCanvasElement, p: Props, time: number, sung: readonly SungPoint[]) {
  const width = el.clientWidth;
  const ctx = el.getContext('2d');
  if (!ctx || !width) return;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  if (el.width !== Math.round(width * ratio)) el.width = Math.round(width * ratio);
  if (el.height !== HEIGHT * ratio) el.height = HEIGHT * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, HEIGHT);
  const css = getComputedStyle(el);
  const color = (name: string) => css.getPropertyValue(name).trim();

  const all = [...p.mine, ...p.other].map((n) => n.midi);
  const low = Math.min(...all) - 3;
  const high = Math.max(...all) + 3;
  const step = HEIGHT / (high - low);
  const y = (midi: number) => HEIGHT - (midi - low) * step;
  const x = (t: number) => width * CURSOR + (t - time) * SPEED;
  const seen = (n: { start: number; end: number }) => x(n.end) > 0 && x(n.start) < width;

  // linhas de referência só nas notas que aparecem no trecho
  ctx.font = '11px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = color('--border');
  ctx.lineWidth = 1;
  for (const midi of new Set(p.mine.map((n) => n.midi))) {
    ctx.beginPath();
    ctx.moveTo(GUTTER, y(midi));
    ctx.lineTo(width, y(midi));
    ctx.stroke();
  }

  ctx.fillStyle = color('--border');
  for (const n of p.other)
    if (seen(n)) ctx.fillRect(x(n.start), y(n.midi) - step / 2, x(n.end) - x(n.start) - 2, step);

  const band = Math.max(step * 0.6, (p.tolerance / 100) * 2 * step);
  p.mine.forEach((n) => {
    if (!seen(n)) return;
    const r = p.result?.find((k) => k.start === n.start);
    const left = x(n.start);
    const size = x(n.end) - left - 2;
    ctx.globalAlpha = n.lead ? 0.25 : r ? 0.45 : 0.55;
    ctx.fillStyle = color(r ? TINT[r.verdict] : '--accent');
    ctx.fillRect(left, y(n.midi) - band / 2, size, band);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color('--text');
    if (r) ctx.fillText(VERDICTS[r.verdict].mark, left + 4, y(n.midi) - band / 2 - 8);
    else if (size > 24) ctx.fillText(noteName(n.midi, p.musicKey), left + 4, y(n.midi));
  });

  // fora da faixa mostrada, a voz aparece na oitava mais próxima, em outra cor
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  let last: { x: number; y: number; folded: boolean } | null = null;
  const right = Math.min(width, x(time) + (p.live ? 0 : width));
  for (let i = firstAfter(sung, time - (width * CURSOR) / SPEED); i < sung.length; i++) {
    const s = sung[i]!;
    const px = x(s.time);
    if (px > right) break;
    if (s.pitch === null || Number.isNaN(s.pitch)) {
      last = null;
      continue;
    }
    let pitch = s.pitch;
    while (pitch < low) pitch += 12;
    while (pitch > high) pitch -= 12;
    if (pitch < low) {
      last = null;
      continue;
    }
    const folded = pitch !== s.pitch;
    const py = y(pitch);
    if (last && last.folded === folded && Math.abs(last.y - py) < step * 5) {
      ctx.strokeStyle = color(folded ? '--sing-other' : '--sing-line');
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(px, py);
      ctx.stroke();
    }
    last = { x: px, y: py, folded };
  }

  ctx.fillStyle = color('--accent');
  ctx.fillRect(width * CURSOR - 1, 0, 2, HEIGHT);
  ctx.fillStyle = color('--surface');
  ctx.fillRect(0, 0, GUTTER, HEIGHT);
  ctx.fillStyle = color('--muted');
  let free = Infinity;
  for (const midi of [...new Set(p.mine.map((n) => n.midi))].sort((a, b) => a - b)) {
    // notas vizinhas: não escreve um nome por cima do outro
    if (free - y(midi) < 12) continue;
    free = y(midi);
    ctx.fillText(noteName(midi, p.musicKey), 4, y(midi));
  }
}

function firstAfter(points: readonly SungPoint[], time: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.time < time) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1);
}
