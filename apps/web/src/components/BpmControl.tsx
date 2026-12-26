import { useEffect, useRef, useState, type ReactNode } from 'react';

import { MAX_BPM, MIN_BPM } from '../lib/score-prefs';

const clamp = (n: number) => Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(n)));

/** Espera antes de disparar, intervalo entre passos e quando os passos ficam maiores. */
const HOLD = { delay: 350, every: 60, faster: 20 };

/**
 * BPM que se digita, com − e +. Segurando o botão, muda rápido; o valor só é aplicado ao soltar,
 * para a música que está tocando não recomeçar a conta a cada passo.
 */
export function BpmControl({
  value,
  onChange,
  suffix = 'BPM',
  /** Complemento dos nomes dos botões ("da gravação"). */
  of = '',
  /** Mostra também −5 e +5. */
  fives = false,
}: {
  value: number;
  onChange: (bpm: number) => void;
  suffix?: ReactNode;
  of?: string;
  fives?: boolean;
}) {
  /** Enquanto digita ou segura um botão. */
  const [draft, setDraft] = useState<string | null>(null);
  const hold = useRef<{ timer: ReturnType<typeof setTimeout>; now: number } | null>(null);
  const name = of ? ` ${of}` : '';

  useEffect(() => () => clearTimeout(hold.current?.timer), []);

  const start = (step: number) => {
    let count = 0;
    const tick = () => {
      const h = hold.current!;
      h.now = clamp(h.now + step * (count > HOLD.faster ? 3 : 1));
      setDraft(String(h.now));
      h.timer = setTimeout(tick, count++ ? HOLD.every : HOLD.delay);
    };
    clearTimeout(hold.current?.timer);
    hold.current = { timer: setTimeout(() => undefined), now: clamp(value) };
    tick();
  };
  const stop = () => {
    const h = hold.current;
    if (!h) return;
    clearTimeout(h.timer);
    hold.current = null;
    setDraft(null);
    if (h.now !== value) onChange(h.now);
  };
  const commit = () => {
    if (draft === null || hold.current) return;
    const n = Number(draft.replace(',', '.'));
    setDraft(null);
    if (draft.trim() && Number.isFinite(n) && clamp(n) !== value) onChange(clamp(n));
  };

  const button = (step: number) => {
    const label = `${step > 0 ? 'Aumentar' : 'Diminuir'}${Math.abs(step) > 1 ? ` ${Math.abs(step)}` : ''} BPM${name}`;
    return (
      <button
        type="button"
        aria-label={label}
        title={`${label} (segure para ir mais rápido)`}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          start(step);
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onContextMenu={(e) => e.preventDefault()}
        // pelo teclado não há pointerdown: o clique vem com detail 0
        onClick={(e) => {
          if (e.detail === 0) onChange(clamp(value + step));
        }}
        className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-lg text-muted transition select-none hover:bg-surface-2 hover:text-text"
      >
        {step > 0 ? '+' : '−'}
        {Math.abs(step) > 1 && Math.abs(step)}
      </button>
    );
  };

  return (
    <div className="flex items-center">
      {fives && button(-5)}
      {button(-1)}
      <label className="flex min-w-20 items-center justify-center gap-1 text-sm tabular-nums">
        <input
          inputMode="numeric"
          aria-label={`BPM${name}`}
          value={draft ?? String(Math.round(value))}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))}
          onBlur={commit}
          onKeyDown={(e) => {
            // as setas e o espaço são atalhos da tela: aqui valem para o campo
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            else if (e.key === 'Escape') setDraft(null);
            else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const from = Number(draft) || value;
              setDraft(null);
              onChange(clamp(from + (e.key === 'ArrowUp' ? 1 : -1)));
            }
          }}
          className="h-9 w-12 rounded-md border border-border bg-surface text-center font-bold focus:border-accent focus:outline-none"
        />
        <span className="text-muted">{suffix}</span>
      </label>
      {button(1)}
      {fives && button(5)}
    </div>
  );
}
