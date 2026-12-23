import {
  SCORE_INSTRUMENTS,
  type ScoreInstrument,
  type ScorePart,
  type ScoreSound,
} from '@cifrasync/core';

import { Check, FileUp, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { ScorePlayer } from '../lib/score-player';
import { chooseSound, groupSounds, INSTRUMENT_NAME, matches } from '../lib/sound-catalog';
import { soundSource, useAddSoundFont, useSoundFonts } from '../lib/soundfont';
import { Button, IconButton, Input } from './ui';

export interface SoundChoice {
  instrument: ScoreInstrument;
  sound?: ScoreSound | undefined;
}

/** Aviso de que a partitura pede um arquivo que não está neste aparelho. */
export function MissingSounds({ missing }: { missing: ScoreSound[] }) {
  const [wrong, setWrong] = useState(false);
  const { add, busy, error } = useAddSoundFont(() => setWrong(true));
  if (!missing.length) return null;
  const files = [...new Set(missing.map((m) => `“${m.fileName}”`))].join(' e ');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <p className="min-w-48 flex-1 text-muted" role="status">
        {error ??
          (wrong
            ? `Ainda falta ${files}. O arquivo adicionado ficou guardado, mas não é este.`
            : `Esta partitura usa sons de ${files}, que não está neste aparelho. Por enquanto, toca com os sons do app.`)}
      </p>
      <Button onClick={() => void add()} disabled={busy}>
        <FileUp className="size-4" aria-hidden />
        {busy ? 'Abrindo…' : 'Adicionar arquivo'}
      </Button>
    </div>
  );
}

function Option({
  selected,
  label,
  detail,
  onClick,
}: {
  selected: boolean;
  label: string;
  detail?: string | undefined;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 py-1 text-left text-sm ${selected ? 'border-accent bg-surface-2' : 'border-border hover:bg-surface-2'}`}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate">{label}</span>
        {detail && <span className="block truncate text-xs text-muted">{detail}</span>}
      </span>
      {selected && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-2 text-xs font-medium text-muted">{title}</h3>
      <div className="grid gap-2 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** Escolha do som de uma parte: cada toque já seleciona e toca uma amostra. */
export function SoundPicker({
  part,
  player,
  onChange,
  onClose,
}: {
  part: ScorePart;
  player: ScorePlayer;
  onChange: (choice: SoundChoice) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fonts = useSoundFonts() ?? [];
  const [query, setQuery] = useState('');
  const { add, busy, error } = useAddSoundFont();
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    // os atalhos da tela de trás (setas, espaço, letras) não valem aqui
    const keep = (e: KeyboardEvent) => e.stopPropagation();
    // toque fora da caixa fecha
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

  const pick = (choice: SoundChoice) => {
    onChange(choice);
    // com a música tocando, a troca já se ouve nela
    if (player.isPlaying()) return;
    const low = choice.instrument === 'bass' || part.clef === 'bass' ? -24 : 0;
    void player.preview(
      [60, 64, 67, 72].map((m) => m + low),
      choice.instrument,
      choice.sound && soundSource(choice.sound, fonts),
      0.3,
    );
  };

  const own = SCORE_INSTRUMENTS.filter((i) => matches(query, INSTRUMENT_NAME[i]));
  const files = fonts.map((font) => ({ font, groups: groupSounds(font, query) }));
  const empty = !own.length && files.every((f) => !f.groups.length);

  return (
    <dialog
      ref={dialog}
      aria-label={`Som de ${part.name}`}
      onClose={onClose}
      className="m-auto h-[min(40rem,90dvh)] w-[min(40rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-surface p-0 text-text backdrop:bg-black/50"
    >
      <div className="flex h-full flex-col">
        <div className="shrink-0 border-b border-border p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="truncate font-semibold">Som de {part.name}</h2>
            <IconButton label="Fechar" onClick={onClose}>
              <X className="size-5" />
            </IconButton>
          </div>
          <Input
            type="search"
            aria-label="Buscar som"
            placeholder="Buscar: acordeon, sax, violino…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {own.length > 0 && (
            <Group title="Sons do app">
              {own.map((i) => (
                <Option
                  key={i}
                  label={INSTRUMENT_NAME[i]}
                  selected={!part.sound && part.instrument === i}
                  onClick={() => pick({ instrument: i })}
                />
              ))}
            </Group>
          )}
          {files.map(
            ({ font, groups }) =>
              groups.length > 0 && (
                <div key={font.id}>
                  <h3 className="mb-2 truncate text-sm font-semibold">{font.name}</h3>
                  {groups.map((g) => (
                    <Group key={g.title} title={g.title}>
                      {g.sounds.map((s) => (
                        <Option
                          key={s.key}
                          label={s.label}
                          detail={s.detail}
                          selected={part.sound?.file === font.id && part.sound.preset === s.key}
                          onClick={() => pick(chooseSound(font, s, part.instrument))}
                        />
                      ))}
                    </Group>
                  ))}
                </div>
              ),
          )}
          {empty && <p className="py-6 text-center text-sm text-muted">Nenhum som encontrado.</p>}
          {!fonts.length && (
            <p className="text-sm text-muted">
              Quer sons mais reais, como guitarra, sopros, cordas e acordeon? Adicione um arquivo
              SoundFont (.sf2 ou .sf3). Em Ajustes, na seção “Sons das partituras”, há a indicação
              de um gratuito.
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border p-3">
          <Button onClick={() => void add()} disabled={busy}>
            <FileUp className="size-4" aria-hidden />
            {busy ? 'Abrindo…' : 'Adicionar arquivo'}
          </Button>
          {error && (
            <p role="alert" className="min-w-40 flex-1 text-sm text-danger">
              {error}
            </p>
          )}
          <Button variant="primary" onClick={onClose}>
            Pronto
          </Button>
        </div>
      </div>
    </dialog>
  );
}
