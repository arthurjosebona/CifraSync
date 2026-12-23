import { FileUp, Trash2 } from 'lucide-react';

import { useSettings } from '../lib/data';
import { forgetSoundFont, removeSoundFont, useAddSoundFont, useSoundFonts } from '../lib/soundfont';
import { Button, IconButton } from './ui';

const mb = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;

/** Arquivos de sons deste aparelho e os que a conta usa em outros. */
export function SoundsSection() {
  const fonts = useSoundFonts();
  const { settings } = useSettings();
  const { add, busy, error } = useAddSoundFont();
  if (!fonts) return null;
  const elsewhere = settings.soundfonts.filter((r) => !fonts.some((f) => f.id === r.id));

  return (
    <section className="rounded-xl border border-border bg-surface p-4 text-sm">
      <h2 className="mb-2 font-semibold text-muted">Sons das partituras</h2>
      <p className="text-muted">
        Adicione um arquivo SoundFont (.sf2 ou .sf3) para tocar as partituras com guitarra, sopros,
        cordas, acordeon e outros. O arquivo fica só neste aparelho; os sons escolhidos em cada
        partitura vão com a sua conta. Um pacote completo e gratuito é o{' '}
        <a
          href="https://schristiancollins.com/generaluser.php"
          target="_blank"
          rel="noreferrer"
          className="text-accent underline"
        >
          GeneralUser GS
        </a>
        .
      </p>
      <ul className="my-3 flex flex-col gap-2">
        {fonts.map((f) => (
          <li key={f.id} className="flex items-center gap-2 rounded-lg border border-border pl-3">
            <span className="min-w-0 flex-1 py-2">
              <span className="block truncate">{f.name}</span>
              <span className="text-xs text-muted">
                {f.presets.length} {f.presets.length === 1 ? 'som' : 'sons'} · {mb(f.size)}
              </span>
            </span>
            <IconButton
              label={`Remover ${f.name}`}
              onClick={() => {
                if (
                  confirm(
                    `Remover “${f.name}” deste aparelho? As partituras que o usam voltam a tocar com os sons do app até você adicioná-lo de novo.`,
                  )
                )
                  void removeSoundFont(f.id);
              }}
            >
              <Trash2 className="size-5" />
            </IconButton>
          </li>
        ))}
        {elsewhere.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border py-1 pr-1 pl-3"
          >
            <span className="min-w-40 flex-1 py-1">
              <span className="block truncate">{r.name}</span>
              <span className="text-xs text-muted">
                Usado na sua conta, mas não está neste aparelho · {mb(r.size)}
              </span>
            </span>
            <Button onClick={() => void add()} disabled={busy}>
              Adicionar
            </Button>
            <Button
              variant="ghost"
              title="Tira este arquivo da lista da conta"
              onClick={() => void forgetSoundFont(r.id)}
            >
              Esquecer
            </Button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mb-2 text-danger">
          {error}
        </p>
      )}
      <Button onClick={() => void add()} disabled={busy}>
        <FileUp className="size-4" aria-hidden />
        {busy ? 'Abrindo…' : 'Adicionar arquivo de sons'}
      </Button>
    </section>
  );
}
