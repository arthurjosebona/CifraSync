import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** Cartão do treino. */
export function Card({
  title,
  children,
  label,
}: {
  title?: ReactNode;
  children: ReactNode;
  label?: string;
}) {
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
    >
      {title && <h2 className="text-lg font-semibold">{title}</h2>}
      {children}
    </section>
  );
}

export function LinkButton({
  to,
  primary,
  children,
}: {
  to: string;
  primary?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium ${
        primary
          ? 'min-h-14 bg-accent px-6 text-base text-accent-contrast hover:opacity-90'
          : 'border border-border bg-surface hover:bg-surface-2'
      }`}
    >
      {children}
    </Link>
  );
}

export function Scale({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="flex justify-between gap-3">
        <span>{label}</span>
        <strong className="text-base tabular-nums">{value}</strong>
      </span>
      <input
        type="range"
        min={0}
        max={10}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-full accent-(--accent)"
      />
      <span className="flex justify-between text-xs text-muted" aria-hidden>
        <span>nada</span>
        <span>muito</span>
      </span>
    </label>
  );
}

export function Steps({ items }: { items: readonly string[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-2 pl-5 marker:text-muted">
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}
