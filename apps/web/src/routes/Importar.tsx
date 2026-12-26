import { ArrowLeft, Check, ClipboardCopy, FileUp } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router';

import { Page } from '../components/Page';
import { Button, Field, Textarea } from '../components/ui';
import {
  applyImport,
  IMPORT_TYPES,
  planImport,
  readSources,
  type ImportPlan,
  type TextSource,
} from '../lib/bulk-import';
import { db } from '../lib/data';
import { takeFiles } from '../lib/pending-files';
import { platform } from '../platform';

const MODEL = `=== Nome da música
Artista: Nome do artista
Tom: G
Estilo: Pop
Capotraste: 2
BPM: 80

G              D
Primeira linha da letra

{refrao:1}
C              G
Letra do refrão
{/refrao}

=== Outra música
Tom: Am

Am             F
Letra da outra música

=== Repertório: Show de sábado
Data: 20/02/2027
1. Nome da música
2. Outra música | Bm
[Intervalo]
3. Nome da música | Nome do artista | A
`;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function Importar() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [done, setDone] = useState<{
    songs: number;
    setlists: number;
    existing?: number;
    issues?: string[];
  } | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /** Evita toques repetidos e mostra a falha em vez de engolir. */
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível importar.');
    } finally {
      setBusy(false);
    }
  };

  const prepare = async (sources: TextSource[]) => {
    const next = await planImport(db, sources);
    // um arquivo com uma música só: importa e abre direto, sem conferência
    const [only] = next.songs;
    if (sources.length === 1 && only && next.songs.length === 1 && !next.setlists.length) {
      if (!next.issues.length) {
        await applyImport(db, next);
        navigate(`/musicas/${only.id}`);
        return;
      }
    }
    // vários arquivos só de músicas: entra tudo de uma vez, e o que houver para ver aparece depois
    if (sources.length > 1 && next.songs.length && !next.setlists.length) {
      const result = await applyImport(db, next);
      setDone({ ...result, existing: next.existing.length, issues: next.issues });
      return;
    }
    setDone(null);
    setPlan(next);
  };
  const importFiles = (files: File[]) =>
    run(async () => {
      if (files.length) await prepare(await readSources(files));
    });

  // arquivos escolhidos noutra tela (Nova música, editor de partitura)
  const first = useRef(importFiles);
  useEffect(() => {
    const files = takeFiles();
    if (files.length) void first.current(files);
  }, []);

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const wanted = [...e.dataTransfer.files].filter((f) =>
      IMPORT_TYPES.some((t) => f.name.toLowerCase().endsWith(t)),
    );
    if (wanted.length) void importFiles(wanted);
    else setError('Solte arquivos de cifra (.txt, .cho) ou de partitura (.json).');
  };

  const newSetlists = plan?.setlists.filter((s) => !s.exists) ?? [];
  const oldSetlists = plan?.setlists.filter((s) => s.exists) ?? [];
  const nothing = !!plan && !plan.songs.length && !newSetlists.length;

  if (done) {
    return (
      <Page title="Importar">
        <div role="status" className="rounded-xl border border-border bg-surface p-5">
          <p className="flex items-center gap-2 font-medium">
            <Check className="size-5 text-accent" aria-hidden />
            Pronto: {count(done.songs, 'música', 'músicas')}
            {done.setlists > 0 || !done.issues
              ? ` e ${count(done.setlists, 'repertório', 'repertórios')}`
              : ''}
            .
          </p>
          {!!done.existing && (
            <p className="mt-2 text-sm text-muted">
              {count(
                done.existing,
                'já estava na biblioteca e não foi repetida',
                'já estavam na biblioteca e não foram repetidas',
              )}
              .
            </p>
          )}
          {!!done.issues?.length && (
            <div className="mt-3 text-sm">
              <h2 className="mb-1 font-semibold">Para conferir ({done.issues.length})</h2>
              <ul className="max-h-60 list-disc space-y-1 overflow-y-auto pl-5">
                {done.issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => navigate('/')}>
              Ver músicas
            </Button>
            {done.setlists > 0 && (
              <Button onClick={() => navigate('/repertorios')}>Ver repertórios</Button>
            )}
          </div>
        </div>
      </Page>
    );
  }

  if (plan) {
    return (
      <Page title="Conferir importação">
        <div className="flex flex-col gap-4">
          <p>
            {nothing
              ? 'Não há nada novo para importar.'
              : `Vão entrar ${count(plan.songs.length, 'música', 'músicas')} e ${count(newSetlists.length, 'repertório', 'repertórios')}.`}
          </p>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {!nothing && (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void run(async () => setDone(await applyImport(db, plan)))}
              >
                {busy ? 'Importando…' : 'Importar tudo'}
              </Button>
            )}
            <Button disabled={busy} onClick={() => setPlan(null)}>
              <ArrowLeft className="size-4" aria-hidden />
              Voltar
            </Button>
          </div>
          {plan.issues.length > 0 && (
            <section className="rounded-xl border border-border bg-surface p-4">
              <h2 className="mb-2 text-sm font-semibold">Confira antes ({plan.issues.length})</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {plan.issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            </section>
          )}
          {plan.songs.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted">Músicas</h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {plan.songs.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 px-4 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{s.title}</div>
                      <div className="truncate text-sm text-muted">
                        {[s.artist, s.style, s.capo ? `capo ${s.capo}` : '']
                          .filter(Boolean)
                          .join(' · ') || 'Sem artista'}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold text-accent">
                      {s.key ?? 'sem tom'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {newSetlists.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted">Repertórios</h2>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {newSetlists.map((s, i) => (
                  <li key={i} className="px-4 py-2">
                    <span className="font-medium">{s.name}</span>{' '}
                    <span className="text-sm text-muted">
                      {count(
                        s.items.filter((it) => it.kind === 'song').length,
                        'música',
                        'músicas',
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(plan.existing.length > 0 || oldSetlists.length > 0) && (
            <details className="text-sm text-muted">
              <summary className="cursor-pointer py-2">
                Já existem e não serão repetidos ({plan.existing.length + oldSetlists.length})
              </summary>
              <p>{[...plan.existing, ...oldSetlists.map((s) => s.name)].join(', ')}</p>
            </details>
          )}
        </div>
      </Page>
    );
  }

  return (
    <Page title="Importar">
      <div className="flex flex-col gap-4">
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
          className={`rounded-xl border bg-surface p-4 ${over ? 'border-accent ring-2 ring-accent' : 'border-border'}`}
        >
          <h2 className="mb-1 font-semibold">De arquivos</h2>
          <p className="mb-3 text-sm text-muted">
            Cifra (.txt), ChordPro (.cho) ou partitura (.json). Escolha quantos quiser: na janela,
            Ctrl+A marca todos. Ou arraste os arquivos para cá. Um único .txt também pode ter várias
            músicas e repertórios, no modelo abaixo.
          </p>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void platform().openFiles(IMPORT_TYPES).then(importFiles)}
          >
            <FileUp className="size-4" aria-hidden />
            {busy ? 'Importando…' : 'Escolher arquivos'}
          </Button>
        </section>

        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="mb-2 font-semibold">Colando o texto</h2>
          <Field label="Texto com as músicas e os repertórios">
            <Textarea
              rows={8}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="=== Nome da música"
              className="font-mono"
              spellCheck={false}
            />
          </Field>
          <Button
            className="mt-3"
            disabled={busy || !text.trim()}
            onClick={() => void run(() => prepare([{ name: 'Texto colado', text }]))}
          >
            Conferir
          </Button>
        </section>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}

        <section className="rounded-xl border border-border bg-surface p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Modelo para várias músicas</h2>
            <Button
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(MODEL);
                  setCopied(true);
                })
              }
            >
              <ClipboardCopy className="size-4" aria-hidden />
              {copied ? 'Copiado' : 'Copiar'}
            </Button>
          </div>
          <p className="mb-2 text-sm text-muted">
            Cada música começa com <code>===</code> e o nome. Os outros campos são opcionais. No
            repertório, o tom depois da barra vale só para ele. O que já está na sua biblioteca não
            é repetido.
          </p>
          <pre className="overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs">{MODEL}</pre>
        </section>
        <p className="text-sm text-muted">
          Tem um backup do CifraSync? Restaure em{' '}
          <Link to="/configuracoes" className="text-accent underline">
            Configurações
          </Link>
          .
        </p>
      </div>
    </Page>
  );
}
