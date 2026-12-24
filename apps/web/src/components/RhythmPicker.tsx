import type { StyleFile } from '@cifrasync/sync';
import { Check, FileUp, FolderUp, Pause, Play, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { matches } from '../lib/sound-catalog';
import { canPickFolder, useImportStyles } from '../lib/style-files';
import { Button, IconButton, Input } from './ui';

/** Escolha do ritmo: cada toque já troca, para ouvir na própria música. */
export function RhythmPicker({
  files,
  current,
  time,
  playing,
  onToggle,
  onPick,
  onClose,
}: {
  files: StyleFile[];
  current: string | undefined;
  /** Fórmula de compasso da música: os ritmos iguais vêm primeiro. */
  time: string;
  playing: boolean;
  onToggle: () => void;
  onPick: (file: StyleFile) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const fits = files.some((f) => f.time === time);
  const [all, setAll] = useState(false);
  const { addFiles, addFolder, busy, message } = useImportStyles();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    // os atalhos da tela de trás não valem aqui
    const keep = (e: KeyboardEvent) => e.stopPropagation();
    const outside = (e: MouseEvent) => {
      if (e.target === el) el.close();
    };
    el.addEventListener('keydown', keep);
    el.addEventListener('click', outside);
    return () => {
      el.removeEventListener('keydown', keep);
      el.removeEventListener('click', outside);
      el.close();
    };
  }, []);

  const shown = files.filter(
    (f) =>
      (all || !!query || !fits || f.time === time || f.id === current) &&
      matches(query, `${f.name} ${f.folder}`),
  );
  const folders = [...new Set(shown.map((f) => f.folder))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );

  return (
    <dialog
      ref={dialog}
      aria-label="Escolher ritmo"
      onClose={onClose}
      className="m-auto h-[min(40rem,90dvh)] w-[min(40rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b border-border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Escolher ritmo</h2>
            <IconButton label="Fechar" onClick={onClose}>
              <X className="size-5" />
            </IconButton>
          </div>
          <Input
            type="search"
            aria-label="Buscar ritmo"
            placeholder="Buscar: guarânia, vaneira, valsa…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {fits && !query && (
            <label className="mt-2 flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={!all}
                onChange={(e) => setAll(!e.target.checked)}
                className="size-5 accent-(--accent)"
              />
              Só os ritmos em {time}, como a música
            </label>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {folders.map((folder) => (
            <section key={folder} className="mb-4">
              {folder && <h3 className="mb-2 text-xs font-medium text-muted">{folder}</h3>}
              <div className="grid gap-2 sm:grid-cols-2">
                {shown
                  .filter((f) => f.folder === folder)
                  .map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      aria-pressed={f.id === current}
                      onClick={() => onPick(f)}
                      className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1 text-left text-sm ${f.id === current ? 'border-accent bg-surface-2' : 'border-border hover:bg-surface-2'}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{f.name}</span>
                        <span className="block text-xs text-muted">
                          {f.time} · {f.bpm} BPM original
                        </span>
                      </span>
                      {f.id === current && (
                        <Check className="size-4 shrink-0 text-accent" aria-hidden />
                      )}
                    </button>
                  ))}
              </div>
            </section>
          ))}
          {files.length > 0 && !shown.length && (
            <p className="py-6 text-center text-sm text-muted">Nenhum ritmo encontrado.</p>
          )}
          {!files.length && (
            <p className="text-sm text-muted">
              Adicione os seus arquivos de ritmo de teclado Yamaha (.sty, .prs, .sst…), os mesmos do
              JJazzLab. Você pode escolher a pasta inteira.
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-3">
          {canPickFolder() && (
            <Button onClick={() => void addFolder()} disabled={busy}>
              <FolderUp className="size-4" aria-hidden />
              {busy ? 'Lendo…' : 'Adicionar pasta'}
            </Button>
          )}
          <Button onClick={() => void addFiles()} disabled={busy}>
            <FileUp className="size-4" aria-hidden />
            Adicionar arquivos
          </Button>
          <span className="flex-1" />
          <Button onClick={onToggle} disabled={!current}>
            {playing ? (
              <Pause className="size-4" aria-hidden />
            ) : (
              <Play className="size-4" aria-hidden />
            )}
            {playing ? 'Pausar' : 'Ouvir na música'}
          </Button>
          <Button variant="primary" onClick={onClose}>
            Pronto
          </Button>
          {message && (
            <p role="status" className="w-full text-sm text-muted">
              {message}
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}
