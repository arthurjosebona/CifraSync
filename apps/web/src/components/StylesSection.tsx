import { deleteStyleFile } from '@cifrasync/sync';
import { FileUp, FolderUp, Trash2 } from 'lucide-react';

import { db } from '../lib/data';
import { useScorePrefs } from '../lib/score-prefs';
import { backingFont, useSoundFonts } from '../lib/soundfont';
import { canPickFolder, useImportStyles, useStyleFiles } from '../lib/style-files';
import { Button, Field, IconButton, Select } from './ui';

/** Arquivos de ritmo deste aparelho. */
export function StylesSection() {
  const files = useStyleFiles();
  const fonts = useSoundFonts() ?? [];
  const [prefs, setPrefs] = useScorePrefs();
  const { addFiles, addFolder, busy, message } = useImportStyles();
  if (!files) return null;

  return (
    <section className="rounded-xl border border-border bg-surface p-4 text-sm">
      <h2 className="mb-2 font-semibold text-muted">Ritmos das partituras</h2>
      <p className="text-muted">
        Arquivos de ritmo de teclado Yamaha (.sty, .prs, .sst…), os mesmos do JJazzLab: eles
        acompanham as cifras da partitura. Ao escolher uma pasta, os ritmos e os arquivos de sons
        dela são adicionados juntos. Os arquivos ficam só neste aparelho; o ritmo e o mix de cada
        música vão com a sua conta e com o grupo.
      </p>
      <div className="my-3 flex flex-wrap gap-2">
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
      </div>
      {message && (
        <p role="status" className="mb-3">
          {message}
        </p>
      )}
      {fonts.length > 1 && (
        <div className="mb-3 max-w-sm">
          <Field label="Arquivo de sons que toca os ritmos">
            <Select
              value={backingFont(fonts, prefs.backingFont)?.id ?? ''}
              onChange={(e) => setPrefs({ backingFont: e.target.value })}
            >
              {fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {files.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">
            {files.length} {files.length === 1 ? 'ritmo' : 'ritmos'} neste aparelho
          </summary>
          <ul className="max-h-80 overflow-y-auto">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-2 border-t border-border pl-1">
                <span className="min-w-0 flex-1 py-1">
                  <span className="block truncate">{f.name}</span>
                  <span className="text-xs text-muted">
                    {[f.folder, f.time, `${f.bpm} BPM`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <IconButton
                  label={`Remover ${f.name}`}
                  onClick={() => {
                    if (
                      confirm(
                        `Remover “${f.name}” deste aparelho? As músicas que o usam ficam sem acompanhamento aqui até você adicioná-lo de novo.`,
                      )
                    )
                      void deleteStyleFile(db, f.id);
                  }}
                >
                  <Trash2 className="size-5" />
                </IconButton>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
