import { useEffect, useRef, useState } from 'react';

/** Campo que abre em cima do compasso para digitar as cifras dele. */
export function ChordEntry({
  measure,
  text,
  select,
  onCommit,
  onCancel,
}: {
  measure: number;
  text: string;
  /** Trecho já selecionado ao abrir (ou só a posição do cursor). */
  select: [number, number];
  /** `go`: Tab pede para seguir no próximo compasso (1) ou voltar um (−1). */
  onCommit: (text: string, go: 0 | 1 | -1) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(text);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const [from, to] = select;
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.setSelectionRange(from, to);
  }, [from, to]);
  const finish = (fn: () => void) => {
    if (done.current) return;
    done.current = true;
    fn();
  };
  return (
    <input
      ref={input}
      aria-label={`Cifras do compasso ${measure + 1}`}
      title="Espaço separa as cifras; D@3 escolhe o tempo. Enter confirma, Tab vai para o próximo compasso, Esc cancela."
      placeholder="G  D/F#"
      value={value}
      size={Math.max(9, value.length + 2)}
      autoCapitalize="characters"
      autoCorrect="off"
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(() => onCommit(value, 0))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(() => onCommit(value, 0));
        else if (e.key === 'Tab') finish(() => onCommit(value, e.shiftKey ? -1 : 1));
        else if (e.key === 'Escape') finish(onCancel);
        else return;
        e.preventDefault();
      }}
      className="h-9 rounded-lg border-2 border-accent bg-surface px-2 text-base font-bold text-text shadow-lg focus:outline-none"
    />
  );
}
