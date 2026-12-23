import { type Score } from '@cifrasync/core';
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type Ref,
} from 'react';

import { engrave, xAtTick, type Engraving, type NoteRef } from './engrave';

export interface ScoreSheetApi {
  /** Move o cursor de reprodução; `null` esconde. `tick` é relativo ao começo do compasso. */
  setCursor(at: { measure: number; tick: number } | null, follow?: boolean): void;
}

/** O clique caiu num compasso e, se houver, na nota mais próxima. */
export interface SheetPick {
  measure: number;
  part: string;
  note: NoteRef | null;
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
  onPick?: (pick: SheetPick) => void;
  ref?: Ref<ScoreSheetApi>;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement;
  while (p && !/(auto|scroll)/.test(getComputedStyle(p).overflowY)) p = p.parentElement;
  return p;
}

export function ScoreSheet({ score, zoom = 1, parts, selected, multi, onPick, ref }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const layout = useRef<Engraving | null>(null);
  const lit = useRef<Set<SVGElement>>(new Set());
  const lastTop = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  const [fonts, setFonts] = useState(false);
  const failed = useRef<HTMLParagraphElement>(null);
  const [mark, setMark] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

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

  // seleção (editor): fundo no compasso e cor na nota
  useLayoutEffect(() => {
    const l = layout.current;
    const box = selected && l?.measures[selected.measure];
    setMark(
      box
        ? { x: box.x * zoom, y: box.top * zoom, w: box.width * zoom, h: box.height * zoom }
        : null,
    );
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

  const pick = (e: MouseEvent) => {
    const l = layout.current;
    if (!l || !onPick) return;
    const rect = wrap.current!.getBoundingClientRect();
    const x = (e.clientX - rect.left) / zoom;
    const y = (e.clientY - rect.top) / zoom;
    const measure = l.measures.findIndex(
      (m) => x >= m.x && x < m.x + m.width && y >= m.top - 5 && y < m.top + m.height + 5,
    );
    if (measure < 0) return;
    const staves = l.measures[measure]!.staves;
    const gap = (s: { top: number; bottom: number }) => Math.abs(y - (s.top + s.bottom) / 2);
    const part = staves.reduce((a, b) => (gap(b) < gap(a) ? b : a)).part;
    const near = l.notes
      .filter((n) => n.measure === measure && n.part === part && Math.abs(n.x - x) < 22)
      .sort((a, b) => Math.hypot(a.x - x, (a.y - y) / 3) - Math.hypot(b.x - x, (b.y - y) / 3))[0];
    onPick({
      measure,
      part,
      note: near ? { measure, part, voice: near.voice, index: near.index } : null,
      shift: e.shiftKey,
      ctrl: e.ctrlKey || e.metaKey,
    });
  };

  return (
    // o clique é um atalho do mouse; pelo teclado há os botões e as setas nas telas que usam isto
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div ref={wrap} className="score-sheet relative w-full" onClick={onPick ? pick : undefined}>
      {mark && (
        <div
          className="score-mark pointer-events-none absolute"
          style={{ left: mark.x, top: mark.y, width: mark.w, height: mark.h }}
        />
      )}
      <div ref={host} className="relative" />
      <div ref={cursor} className="score-cursor pointer-events-none absolute top-0 left-0 hidden" />
      <p ref={failed} role="alert" hidden className="p-4 text-sm text-danger">
        Não foi possível desenhar esta partitura. Confira as notas no editor.
      </p>
    </div>
  );
}
