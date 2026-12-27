import { Mic } from 'lucide-react';

import type { ScorePlayer } from '../../lib/score-player';
import type { SingingPlan } from '../../lib/singing';
import type { SingingPrefs } from '../../lib/singing-prefs';
import { sheetOf, type ScoreSource } from '../../lib/training/content';
import { ScoreSheet } from '../score/ScoreSheet';
import { useSinging, type Guide, type Outcome } from '../singing/useSinging';
import { Button } from '../ui';

/** Uma passada só, sem modelo e sem ver nada até o fim. */
export function Exam({
  plan,
  source,
  lineName,
  player,
  prefs,
  children,
  backing = 0.35,
  guide = null,
  guideVolume = 0,
  onDone,
}: {
  plan: SingingPlan;
  source: ScoreSource;
  lineName: string;
  player: ScorePlayer;
  prefs: SingingPrefs;
  /** Instrução, enquanto não começa. */
  children?: React.ReactNode;
  backing?: number;
  /** Voz gravada que toca no lugar da outra linha. */
  guide?: Guide | null;
  guideVolume?: number;
  onDone: (o: Outcome) => void;
}) {
  const singing = useSinging({
    songId: source.songId,
    title: source.title,
    plan,
    lineName,
    guide,
    player,
    volumes: { mine: 0, other: guide ? 0 : 0.7, backing, click: 0.3 },
    guideVolume,
    tolerance: 50,
    deviceId: prefs.deviceId,
    delay: prefs.delay,
    rhythm: false,
    // parou antes do fim: não vale, começa de novo
    onOutcome: (o, stopped) => {
      if (!stopped) onDone(o);
    },
  });
  const { line, other } = plan.passage;
  const idle = singing.phase === 'idle';
  return (
    <div className="flex flex-col gap-4">
      {idle && children}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={idle ? 'primary' : 'secondary'}
          className="min-h-14 px-6 text-base"
          disabled={singing.phase === 'starting' || singing.phase === 'saving'}
          onClick={() => (idle ? void singing.start() : singing.cancel())}
        >
          <Mic className="size-5" aria-hidden />
          {idle ? 'Começar' : 'Recomeçar'}
        </Button>
        <strong role="status">
          {singing.phase === 'saving' ? 'Avaliando…' : singing.counting ? 'Contagem…' : ''}
        </strong>
      </div>
      {singing.error && (
        <p role="alert" className="text-sm text-danger">
          {singing.error}
        </p>
      )}
      <div className="rounded-xl border border-border bg-surface px-1 py-2">
        <ScoreSheet
          score={sheetOf(plan)}
          parts={[...new Set([line.part, ...(other ? [other.part] : [])])]}
        />
      </div>
    </div>
  );
}
