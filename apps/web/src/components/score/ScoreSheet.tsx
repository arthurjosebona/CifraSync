import { type Score } from '@cifrasync/core';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';

import { engrave, tickAtX, xAtTick, type Engraving, type NoteRef } from './engrave';

export interface ScoreSheetApi {
  /** Move o cursor de reprodução; `null` esconde. `tick` é relativo ao começo do compasso. */
  setCursor(at: { measure: number; tick: number } | null, follow?: boolean): void;
}

/** O clique caiu num compasso e, se houver, na nota mais próxima. */
export interface SheetPick {
  measure: number;
  part: string;
  note: NoteRef | null;
  /** Cifra clicada (ordem dela no compasso). */
  chord: number | null;
  /** Lugar do clique dentro do compasso, em ticks. */
  tick: number;
  shift: boolean;
  /** Ctrl no Windows e Linux, ⌘ no Mac. */
  ctrl: boolean;
}

interface Props {
  score: Score;
  zoom?: number;
  /** Partes visíveis (padrão: todas). */
  parts?: string[];
  selected?: { measure: number; note: NoteRef | null } | null;
  /** Notas de uma seleção múltipla. */
  multi?: NoteRef[] | undefined;
  /** Compassos inteiros selecionados. */
  bars?: { from: number; to: number } | null | undefined;
  /** Cifra selecionada. */
  chord?: { measure: number; index: number } | null | undefined;
  /** Algo posto na linha das cifras de um compasso (o campo de digitar cifra). */
  overlay?: { measure: number; tick: number; content: ReactNode } | null | undefined;
  onPick?: (pick: SheetPick) => void;
  onDouble?: (pick: SheetPick) => void;
  /** Arrastar com o mouse de um compasso a outro. */
  onDrag?: (from: number, to: number) => void;
  ref?: Ref<ScoreSheetApi>;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement;
  while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  return p;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function ScoreSheet({
  score,
  zoom = 1,
  parts,
  selected,
  multi,
  bars,
  chord,
  overlay,
  onPick,
  onDouble,
  onDrag,
  ref,
}: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const layout = useRef<Engraving | null>(null);
  const lit = useRef<Set<SVGElement>>(new Set());
  const lastTop = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  const [fonts, setFonts] = useState(false);
  const failed = useRef<HTMLParagraphElement>(null);
  const [marks, setMarks] = useState<Box[]>([]);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ from: number; to: number } | null>(null);

  useEffect(() => {
    // o desenho mede os símbolos: espera a fonte musical (embutida no app) carregar
    let alive = true;
    void Promise.allSettled([
      document.fonts.load('30px Bravura', '\uE050'),
      document.fonts.ready,
    ]).then(() => alive && setFonts(true));
    return () => {
      alive = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = wrap.current!;
    const measure = () => setWidth(Math.floor(el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const partsKey = parts?.join('|');
  useLayoutEffect(() => {
    if (!host.current || !width || !fonts) return;
    lit.current.clear();
    lastTop.current = null;
    try {
      layout.current = engrave(host.current, score, {
        width,
        zoom,
        ...(partsKey !== undefined ? { parts: partsKey.split('|') } : {}),
      });
      failed.current!.hidden = true;
    } catch (e) {
      console.error('Falha ao desenhar a partitura', e);
      layout.current = null;
      failed.current!.hidden = false;
    }
  }, [score, width, zoom, partsKey, fonts]);

  // seleção (editor): fundo nos compassos e cor na nota
  const [first, last] = bars
    ? [bars.from, bars.to]
    : selected
      ? [selected.measure, selected.measure]
      : [0, -1];
  useLayoutEffect(() => {
    const boxes = (layout.current?.measures ?? []).slice(first, last + 1);
    setMarks(
      boxes.map((b) => ({
        x: b.x * zoom,
        y: b.top * zoom,
        w: b.width * zoom,
        h: b.height * zoom,
      })),
    );
  }, [first, last, score, width, zoom, partsKey, fonts]);

  useLayoutEffect(() => {
    const el =
      chord &&
      layout.current?.chords.find((c) => c.measure === chord.measure && c.index === chord.index)
        ?.el;
    el?.classList.add('score-chord-selected');
    return () => el?.classList.remove('score-chord-selected');
  }, [chord, score, width, zoom, partsKey, fonts]);

  const overMeasure = overlay?.measure;
  const overTick = overlay?.tick ?? 0;
  useLayoutEffect(() => {
    const m = overMeasure === undefined ? undefined : layout.current?.measures[overMeasure];
    setSpot(
      m
        ? {
            x: Math.max(0, Math.min(xAtTick(m.stops, overTick) * zoom - 14, width - 170)),
            y: Math.max(0, m.chordY * zoom - 26),
          }
        : null,
    );
  }, [overMeasure, overTick, score, width, zoom, partsKey, fonts]);

  useLayoutEffect(() => {
    const l = layout.current;
    const n = selected?.note;
    const el =
      n &&
      l?.notes.find(
        (b) =>
          b.measure === n.measure &&
          b.part === n.part &&
          b.voice === n.voice &&
          b.index === n.index,
      )?.el;
    el?.classList.add('score-selected');
    return () => el?.classList.remove('score-selected');
  }, [selected, score, width, zoom, partsKey, fonts]);

  useLayoutEffect(() => {
    if (!multi?.length) return;
    const key = (n: NoteRef) => `${n.part}|${n.voice}|${n.measure}|${n.index}`;
    const chosen = new Set(multi.map(key));
    const els = (layout.current?.notes ?? []).flatMap((n) =>
      n.el && chosen.has(key(n)) ? [n.el] : [],
    );
    for (const el of els) el.classList.add('score-multi');
    return () => {
      for (const el of els) el.classList.remove('score-multi');
    };
  }, [multi, score, width, zoom, partsKey, fonts]);

  useImperativeHandle(
    ref,
    () => ({
      setCursor(at, follow = true) {
        const l = layout.current;
        const bar = cursor.current;
        const box = at && l?.measures[at.measure];
        if (!bar) return;
        if (!box || !l) {
          bar.style.display = 'none';
          for (const el of lit.current) el.classList.remove('score-playing');
          lit.current.clear();
          return;
        }
        const x = xAtTick(box.stops, at.tick);
        bar.style.display = 'block';
        bar.style.height = `${box.height * zoom}px`;
        bar.style.transform = `translate(${x * zoom}px, ${box.top * zoom}px)`;

        const now = new Set<SVGElement>();
        for (const n of l.notes)
          if (
            n.el &&
            n.measure === at.measure &&
            n.tick <= at.tick + 1 &&
            at.tick < n.tick + n.duration
          )
            now.add(n.el);
        for (const el of lit.current) if (!now.has(el)) el.classList.remove('score-playing');
        for (const el of now) if (!lit.current.has(el)) el.classList.add('score-playing');
        lit.current = now;

        // só rola quando muda de sistema: a página não treme durante a leitura
        if (follow && lastTop.current !== box.top) {
          lastTop.current = box.top;
          const scroller = scrollParent(wrap.current!);
          if (scroller) {
            const offset =
              wrap.current!.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top +
              scroller.scrollTop;
            scroller.scrollTo({
              top: offset + box.top * zoom - scroller.clientHeight * 0.18,
              behavior: 'smooth',
            });
          }
        }
      },
    }),
    [zoom],
  );

  const pointAt = (e: MouseEvent) => {
    const rect = wrap.current!.getBoundingClientRect();
    const x = (e.clientX - rect.left) / zoom;
    const y = (e.clientY - rect.top) / zoom;
    const measure = (layout.current?.measures ?? []).findIndex(
      (m) => x >= m.x && x < m.x + m.width && y >= m.top - 5 && y < m.top + m.height + 5,
    );
    return { x, y, measure };
  };
  const pickAt = (e: MouseEvent): SheetPick | null => {
    const l = layout.current;
    if (!l) return null;
    const { x, y, measure } = pointAt(e);
    if (measure < 0) return null;
    const onChord = l.chords.find(
      (c) =>
        c.measure === measure &&
        x >= c.x - 4 &&
        x <= c.x + c.width + 4 &&
        y >= c.y - 17 &&
        y <= c.y + 7,
    );
    const staves = l.measures[measure]!.staves;
    const gap = (s: { top: number; bottom: number }) => Math.abs(y - (s.top + s.bottom) / 2);
    const part = staves.reduce((a, b) => (gap(b) < gap(a) ? b : a)).part;
    const near = l.notes
      .filter((n) => n.measure === measure && n.part === part && Math.abs(n.x - x) < 22)
      .sort((a, b) => Math.hypot(a.x - x, (a.y - y) / 3) - Math.hypot(b.x - x, (b.y - y) / 3))[0];
    return {
      measure,
      part,
      note: near && !onChord ? { measure, part, voice: near.voice, index: near.index } : null,
      chord: onChord?.index ?? null,
      tick: tickAtX(l.measures[measure]!.stops, x),
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
    };
  };
  const click = (e: MouseEvent) => {
    // o clique que termina um arrasto não é uma escolha
    const dragged = drag.current && drag.current.from !== drag.current.to;
    drag.current = null;
    if (dragged) return;
    const p = pickAt(e);
    if (p) onPick?.(p);
  };
  const press = (e: PointerEvent) => {
    drag.current = null;
    // no toque, arrastar é rolar a página
    if (!onDrag || e.pointerType !== 'mouse' || e.button || e.shiftKey || e.ctrlKey || e.metaKey)
      return;
    const { measure } = pointAt(e);
    if (measure >= 0) drag.current = { from: measure, to: measure };
  };
  const slide = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !(e.buttons & 1)) return;
    const { measure } = pointAt(e);
    if (measure < 0 || measure === d.to) return;
    d.to = measure;
    onDrag?.(d.from, measure);
  };

  return (
    // o clique é um atalho do mouse; pelo teclado há os botões e as setas nas telas que usam isto
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      ref={wrap}
      className={`score-sheet relative w-full ${onDouble ? 'touch-manipulation select-none' : ''}`}
      onClick={onPick ? click : undefined}
      onDoubleClick={
        onDouble &&
        ((e) => {
          const p = pickAt(e);
          if (p) onDouble(p);
        })
      }
      onPointerDown={onDrag && press}
      onPointerMove={onDrag && slide}
    >
      {marks.map((m, i) => (
        <div
          key={i}
          className={`pointer-events-none absolute ${bars ? 'score-bars' : 'score-mark'}`}
          style={{ left: m.x, top: m.y, width: m.w, height: m.h }}
        />
      ))}
      <div ref={host} className="relative" />
      <div ref={cursor} className="score-cursor pointer-events-none absolute top-0 left-0 hidden" />
      {overlay && spot && (
        // o que está aqui em cima não é clique na pauta
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
        <div
          className="absolute z-10"
          style={{ left: spot.x, top: spot.y }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {overlay.content}
        </div>
      )}
      <p ref={failed} role="alert" hidden className="p-4 text-sm text-danger">
        Não foi possível desenhar esta partitura. Confira as notas no editor.
      </p>
    </div>
  );
}
