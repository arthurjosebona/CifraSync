import { deleteVocalTakes, listVocalTakes, type VocalTake } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, FileDown, Mic, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { Empty, Page } from '../components/Page';
import { HeadphoneNotice, megabytes } from '../components/singing/parts';
import { RangeEditor } from '../components/singing/RangeEditor';
import { TrainingToday } from '../components/training/TrainingToday';
import { LinkButton } from '../components/training/ui';
import { Button, IconButton } from '../components/ui';
import { db, useSongs } from '../lib/data';
import { ScorePlayer } from '../lib/score-player';
import { groupBy } from '../lib/singing';
import { useSingingPrefs } from '../lib/singing-prefs';
import { isTrainingSong } from '../lib/training/content';
import { VoiceFileError } from '../lib/voice-audio';
import { exportTake } from '../lib/voice-files';

const total = (takes: VocalTake[]) => takes.reduce((n, t) => n + t.size, 0);

export default function Canto() {
  const songs = useSongs()?.filter((s) => s.score);
  const takes = useLiveQuery(() => listVocalTakes(db), []);
  const [prefs, setPrefs] = useSingingPrefs();
  const [player] = useState(() => new ScorePlayer());
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => player.dispose(), [player]);

  const groups = groupBy(takes ?? [], (t) => t.songId);
  const remove = (list: VocalTake[], what: string) => {
    if (confirm(`Apagar ${what}? Elas só existem neste aparelho.`))
      void deleteVocalTakes(
        db,
        list.map((t) => t.id),
      );
  };

  return (
    <Page title="Canto">
      <div className="flex flex-col gap-6">
        <TrainingToday />
        <nav aria-label="Canto" className="flex flex-wrap gap-2">
          <LinkButton to="/canto/escuta">Treino de escuta</LinkButton>
          <LinkButton to="/canto/visor">Visor de afinação</LinkButton>
          <LinkButton to="/canto/tecnicas">Técnicas</LinkButton>
          <LinkButton to="/canto/treino/progresso">Progresso</LinkButton>
          <LinkButton to="/canto/treino/dupla">Dupla</LinkButton>
          <LinkButton to="/canto/treino/perfil">Perfil do treino</LinkButton>
        </nav>
        <HeadphoneNotice />
        <section className="rounded-xl border border-border bg-surface p-4">
          <h2 className="mb-1 font-semibold">Minha voz</h2>
          <p className="mb-3 text-sm text-muted">
            Com a nota mais grave e a mais aguda que você canta sem esforço, o app sugere o tom de
            cada trecho.
          </p>
          <RangeEditor context={() => player.context()} prefs={prefs} setPrefs={setPrefs} />
        </section>

        <Link
          to="/canto/notas"
          className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 hover:bg-surface-2"
        >
          <Mic className="size-5 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Acertar notas soltas</span>
            <span className="block text-sm text-muted">O app toca uma nota e você canta.</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
        </Link>

        <section>
          <h2 className="mb-2 font-semibold">Cantar uma partitura</h2>
          {songs === undefined ? null : songs.length === 0 ? (
            <Empty>
              Nenhuma música com partitura ainda. Crie ou importe uma em{' '}
              <Link to="/" className="text-accent underline">
                Músicas
              </Link>
              .
            </Empty>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
              {songs.map((s) => (
                <li key={s.id}>
                  <Link
                    to={`/canto/${s.id}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-2"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.title}</span>
                      <span className="block truncate text-sm text-muted">
                        {s.artist || 'Sem artista'}
                      </span>
                    </span>
                    <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {takes && takes.length > 0 && (
          <section>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">
                Gravações neste aparelho
                <span className="font-normal text-muted">
                  {' '}
                  · {takes.length} · {megabytes(total(takes))}
                </span>
              </h2>
              <Button
                variant="danger"
                onClick={() => remove(takes, 'todas as gravações de canto, de todas as músicas')}
              >
                Apagar todas
              </Button>
            </div>
            {error && (
              <p role="alert" className="mb-2 text-sm text-danger">
                {error}
              </p>
            )}
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
              {groups.map(([songId, list]) => {
                const here = songs?.some((s) => s.id === songId);
                const title = list[0]!.title;
                return (
                  <li key={songId} className="flex items-center gap-2 py-1 pr-1 pl-4 text-sm">
                    <span className="min-w-0 flex-1 py-1">
                      <span className="block truncate">{title}</span>
                      <span className="text-xs text-muted">
                        {list.length} {list.length === 1 ? 'gravação' : 'gravações'} ·{' '}
                        {megabytes(total(list))}
                        {songs &&
                          !here &&
                          (isTrainingSong(songId) ? ' · treino' : ' · a música não está mais aqui')}
                      </span>
                    </span>
                    {here ? (
                      <Link
                        to={`/canto/${songId}?aba=gravacoes`}
                        className="flex min-h-11 items-center px-3 text-accent underline"
                      >
                        Abrir
                      </Link>
                    ) : (
                      <IconButton
                        label={`Exportar a gravação mais recente de ${title}`}
                        onClick={() => {
                          setError(null);
                          exportTake(list[0]!).catch((e: unknown) => {
                            if (e instanceof VoiceFileError) setError(e.message);
                          });
                        }}
                      >
                        <FileDown className="size-5" />
                      </IconButton>
                    )}
                    <IconButton
                      label={`Apagar as gravações de ${title}`}
                      onClick={() => remove(list, `as gravações de “${title}”`)}
                    >
                      <Trash2 className="size-5" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </Page>
  );
}
