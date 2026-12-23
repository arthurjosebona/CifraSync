import { formatPitch } from '@cifrasync/core';
import { useEffect, useMemo, useRef, type PointerEvent } from 'react';

import { pitchFromMidi } from '../../lib/score-edit';

const WHITE = 40;

/** Teclado de piano de dó2 a dó7, para tocar com o dedo ou o mouse. */
export function Piano({
  center,
  onPress,
  onHold,
  onRelease,
  held,
  labels,
}: {
  center: number;
  /** Toque simples (editor). */
  onPress?: (midi: number) => void;
  /** Apertar e soltar (gravação). */
  onHold?: (midi: number, timeStamp: number) => void;
  onRelease?: (midi: number, timeStamp: number) => void;
  /** Teclas apertadas agora. */
  held?: ReadonlySet<number>;
  /** Letra do computador que toca cada nota. */
  labels?: ReadonlyMap<number, string>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const whites = useMemo(
    () =>
      Array.from({ length: 61 }, (_, i) => 36 + i).filter(
        (m) => ![1, 3, 6, 8, 10].includes(m % 12),
      ),
    [],
  );
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollLeft = whites.findIndex((m) => m >= center) * WHITE - el.clientWidth / 2;
    // só ao abrir ou trocar de clave: rolar a cada nota atrapalharia quem está digitando
  }, [center, whites]);

  const handlers = (midi: number) => {
    if (!onHold) return { onClick: () => onPress?.(midi) };
    const up = (e: PointerEvent) => onRelease?.(midi, e.timeStamp);
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        // o dedo pode escorregar para fora da tecla antes de soltar
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(midi, e.timeStamp);
      },
      onPointerUp: up,
      onPointerCancel: up,
    };
  };
  const touch = onHold ? 'touch-none' : '';

  return (
    <div ref={box} className="overflow-x-auto rounded-lg border border-border">
      <div className="relative flex h-28" style={{ width: whites.length * WHITE }}>
        {whites.map((m, i) => (
          <div key={m} className="relative" style={{ width: WHITE }}>
            <button
              type="button"
              aria-label={formatPitch(pitchFromMidi(m, 'C'))}
              {...handlers(m)}
              className={`flex h-full w-full flex-col items-center justify-end border-r border-neutral-300 pb-1 text-[10px] text-neutral-500 active:bg-amber-200 ${touch} ${held?.has(m) ? 'bg-amber-200' : 'bg-white'}`}
            >
              <strong className="text-sm text-neutral-800">{labels?.get(m)}</strong>
              {m % 12 === 0 ? `C${m / 12 - 1}` : ''}
            </button>
            {i < whites.length - 1 && [0, 2, 5, 7, 9].includes(m % 12) && (
              <button
                type="button"
                aria-label={formatPitch(pitchFromMidi(m + 1, 'G'))}
                {...handlers(m + 1)}
                className={`absolute top-0 right-0 z-10 flex h-16 w-7 translate-x-1/2 items-end justify-center rounded-b-md pb-1 text-xs font-semibold text-white active:bg-amber-600 ${touch} ${held?.has(m + 1) ? 'bg-amber-600' : 'bg-neutral-900'}`}
              >
                {labels?.get(m + 1)}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
