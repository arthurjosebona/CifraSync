import type { Score } from '@cifrasync/core';
import { deleteVocalTakes, type VocalTake } from '@cifrasync/sync';
import { ChevronDown, FileDown, FileUp, Trash2, Users } from 'lucide-react';
import { useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { barsLabel, groupBy, lineKey } from '../../lib/singing';
import { summarize } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { VoiceFileError } from '../../lib/voice-audio';
import { exportTake } from '../../lib/voice-files';
import { Button, IconButton } from '../ui';
import { megabytes, takeDate } from './parts';
import { TakePlayer } from './TakePlayer';

const historyKey = (t: VocalTake) =>
  [
    t.passage.bars.map((b) => `${b.measure}${b.lead ? 'p' : ''}`).join(),
    lineKey(t.passage.line),
  ].join('|');

/** Gravações da música e histórico por trecho e linha. */
export function TakesTab({
  takes,
  openId,
  setOpenId,
  guideId,
  setGuide,
  onImport,
  toneName,
  written,
  player,
  prefs,
  setPrefs,
}: {
  takes: VocalTake[];
  openId: string | null;
  setOpenId: (id: string | null) => void;
  guideId: string | undefined;
  /** Usa (ou deixa de usar) a gravação como guia. */
  setGuide: (take: VocalTake | null) => void;
  onImport: () => void;
  toneName: (t: VocalTake) => string;
  written: Score;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
}) {
  const [error, setError] = useState<string | null>(null);
  const own = takes.filter((t) => t.kind === 'own');
  const imported = takes.filter((t) => t.kind === 'imported');
  const groups = groupBy(own, historyKey).map(([, list]) => list);

  const row = (t: VocalTake) => {
    const open = t.id === openId;
    const percent = t.result && summarize(t.result).percent;
    return (
      <li key={t.id}>
        <div className="flex flex-wrap items-center gap-x-2 px-3 py-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpenId(open ? null : t.id)}
            className="flex min-h-11 min-w-56 flex-1 items-center gap-3 text-left text-sm"
          >
            <ChevronDown
              className={`size-4 shrink-0 text-muted transition ${open ? 'rotate-180' : ''}`}
              aria-hidden
            />
            {percent !== undefined && (
              <strong className="w-12 shrink-0 text-base tabular-nums">{percent}%</strong>
            )}
            <span className="min-w-0">
              <span className="block">
                {takeDate(t)}
                {t.partial && ' · parou antes do fim'}
              </span>
              <span className="block text-xs text-muted">
                Tom {toneName(t)} · {t.passage.bpm} BPM
                {t.tolerance === 30 && ' · ±30 cents'} · {megabytes(t.size)}
              </span>
            </span>
          </button>
          <Button
            aria-pressed={guideId === t.id}
            onClick={() => setGuide(guideId === t.id ? null : t)}
          >
            <Users className="size-4" aria-hidden />
            {guideId === t.id ? 'É a guia' : 'Usar como guia'}
          </Button>
          <IconButton
            label={`Exportar gravação de ${takeDate(t)}`}
            onClick={() => {
              setError(null);
              exportTake(t).catch((e: unknown) => {
                // no celular, fechar a janela de compartilhar também cai aqui
                if (e instanceof VoiceFileError) setError(e.message);
              });
            }}
          >
            <FileDown className="size-5" />
          </IconButton>
          <IconButton
            label={`Apagar gravação de ${takeDate(t)}`}
            onClick={() => {
              if (!confirm('Apagar esta gravação? Ela só existe neste aparelho.')) return;
              if (guideId === t.id) setGuide(null);
              if (open) setOpenId(null);
              void deleteVocalTakes(db, [t.id]);
            }}
          >
            <Trash2 className="size-5" />
          </IconButton>
        </div>
        {open && (
          <TakePlayer
            take={t}
            guide={takes.find((g) => g.id === t.guideId) ?? null}
            written={written}
            player={player}
            prefs={prefs}
            setPrefs={setPrefs}
          />
        )}
      </li>
    );
  };
  const list = 'divide-y divide-border rounded-xl border border-border bg-surface';

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        As gravações ficam só neste aparelho e não entram na sincronização.{' '}
        {takes.length > 0 && (
          <>Espaço usado nesta música: {megabytes(takes.reduce((n, t) => n + t.size, 0))}.</>
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Do parceiro</h2>
          <Button onClick={onImport}>
            <FileUp className="size-4" aria-hidden />
            Importar gravação
          </Button>
        </div>
        {imported.length ? (
          <ul className={list}>{imported.map(row)}</ul>
        ) : (
          <p className="text-sm text-muted">
            Importe a gravação que o parceiro exportou: ela vira a guia, já no mesmo trecho, tom e
            BPM, para você cantar a outra voz por cima.
          </p>
        )}
      </section>
      {groups.map((g) => (
        <section key={historyKey(g[0]!)}>
          <h2 className="mb-2 font-semibold">
            {barsLabel(g[0]!.passage.bars).replace(/^c/, 'C')}
            <span className="font-normal text-muted"> · {g[0]!.lineName}</span>
          </h2>
          <ul className={list}>{g.map(row)}</ul>
        </section>
      ))}
      {!own.length && <p className="text-sm text-muted">Você ainda não cantou esta música aqui.</p>}
    </div>
  );
}
