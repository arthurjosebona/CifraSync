import {
  READING_INSTRUMENTS,
  readingInstrument,
  scoreForReading,
  type Score,
} from '@cifrasync/core';
import { FileDown, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { slug } from '../../lib/transfer';
import { platform } from '../../platform';
import { Button, Field, IconButton, Select } from '../ui';

/** Lista de instrumentos para quem a partitura pode ser escrita. */
export function ReadingOptions() {
  return (
    <>
      <option value="">Como está escrita</option>
      {READING_INSTRUMENTS.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name}
        </option>
      ))}
    </>
  );
}

/** Gera a folha para imprimir: escolhe o instrumento, as partes e a oitava. */
export function PdfDialog({
  score,
  title,
  artist,
  reading = '',
  shown,
  onClose,
}: {
  /** Já no tom em que a música é tocada. */
  score: Score;
  title: string;
  artist: string;
  reading?: string;
  /** Partes marcadas ao abrir (padrão: todas). */
  shown?: string[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [instrument, setInstrument] = useState(readingInstrument(reading)?.id ?? '');
  const [octave, setOctave] = useState(0);
  const [melodyOnly, setMelodyOnly] = useState(false);
  const [parts, setParts] = useState(() => shown ?? score.parts.map((p) => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    // os atalhos da tela de trás não valem aqui
    const keep = (e: KeyboardEvent) => e.stopPropagation();
    el.addEventListener('keydown', keep);
    // sem fechar aqui: o aviso de fechamento chegaria à tela, que desmontaria a janela recém-aberta
    return () => el.removeEventListener('keydown', keep);
  }, []);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const { scorePdf } = await import('../../lib/score-pdf');
      const to = readingInstrument(instrument);
      const only = score.parts.filter((p) => parts.includes(p.id));
      const label =
        to?.name ?? (score.parts.length > 1 ? only.map((p) => p.name).join(', ') : undefined);
      const pdf = await scorePdf(scoreForReading(score, { instrument, octave, melodyOnly }), {
        title,
        artist,
        parts: only.map((p) => p.id),
        ...(label ? { label } : {}),
      });
      await platform().saveFile(`${slug(title)}${to ? `-${to.id}` : ''}.pdf`, pdf);
      onClose();
    } catch (e) {
      console.error('Falha ao gerar o PDF', e);
      setError('Não foi possível gerar o PDF. Tente de novo.');
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Gerar PDF"
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100vw-1.5rem))] rounded-2xl border border-border bg-surface p-4 text-text backdrop:bg-black/50"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Gerar PDF</h2>
        <IconButton label="Fechar" onClick={onClose}>
          <X className="size-5" />
        </IconButton>
      </div>
      <div className="flex flex-col gap-3">
        <Field label="Escrever para">
          <Select value={instrument} onChange={(e) => setInstrument(e.target.value)}>
            <ReadingOptions />
          </Select>
        </Field>
        {instrument ? (
          <>
            <Field label="Oitava">
              <Select value={octave} onChange={(e) => setOctave(Number(e.target.value))}>
                <option value={1}>Uma acima</option>
                <option value={0}>Automática</option>
                <option value={-1}>Uma abaixo</option>
              </Select>
            </Field>
            <p className="text-sm text-muted">
              Notas, armadura e cifras saem como esse instrumento lê, para soar no tom da música.
              Onde há notas juntas, fica a mais aguda.
            </p>
          </>
        ) : (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={melodyOnly}
              onChange={(e) => setMelodyOnly(e.target.checked)}
              className="size-5 accent-(--accent)"
            />
            Só a melodia (a nota mais aguda)
          </label>
        )}
        {score.parts.length > 1 && (
          <fieldset>
            <legend className="text-xs font-medium text-muted">Partes</legend>
            {score.parts.map((p) => (
              <label key={p.id} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={parts.includes(p.id)}
                  onChange={(e) =>
                    setParts((all) =>
                      e.target.checked ? [...all, p.id] : all.filter((id) => id !== p.id),
                    )
                  }
                  className="size-5 accent-(--accent)"
                />
                {p.name}
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button variant="primary" disabled={busy || !parts.length} onClick={() => void save()}>
          <FileDown className="size-4" aria-hidden />
          {busy ? 'Gerando…' : 'Gerar PDF'}
        </Button>
      </div>
    </dialog>
  );
}
