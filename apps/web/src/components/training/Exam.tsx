import { Mic } from 'lucide-react';

import type { ScorePlayer } from '../../lib/score-player';
import type { SingingPlan } from '../../lib/singing';
import type { SingingPrefs } from '../../lib/singing-prefs';
import { sheetOf, type ScoreSource } from '../../lib/training/content';
import { ScoreSheet } from '../score/ScoreSheet';
import { useEffect, useRef, useState } from 'react';

import { useSinging, type Guide, type Outcome } from '../singing/useSinging';
import { Button } from '../ui';

const CHORD_MS = 1800;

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
  chord,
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
  /** Notas que dão o tom antes de começar. */
  chord?: number[];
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
  const [tuning, setTuning] = useState(false);
  const latest = useRef(singing.start);
  useEffect(() => {
    latest.current = singing.start;
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ring = useRef<(() => void)[]>([]);
  const hush = () => {
    ring.current.forEach((stop) => stop());
    ring.current = [];
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      hush();
    },
    [],
  );
  const begin = () => {
    if (!chord) return void singing.start();
    // ainda no toque da pessoa: depois disso o navegador não deixa abrir o som
    void player.context().resume();
    ring.current = chord.map((m) => player.hold(m, 'strings'));
    setTuning(true);
    timer.current = setTimeout(() => {
      hush();
      setTuning(false);
      void latest.current();
    }, CHORD_MS);
  };
  const idle = singing.phase === 'idle' && !tuning;
  return (
    <div className="flex flex-col gap-4">
      {idle && children}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant={idle ? 'primary' : 'secondary'}
          className="min-h-14 px-6 text-base"
          disabled={tuning || singing.phase === 'starting' || singing.phase === 'saving'}
          onClick={() => (idle ? begin() : singing.cancel())}
        >
          <Mic className="size-5" aria-hidden />
          {idle ? 'Começar' : 'Recomeçar'}
        </Button>
        <strong role="status">
          {tuning
            ? 'Ouça o tom…'
            : singing.phase === 'saving'
              ? 'Avaliando…'
              : singing.counting
                ? 'Contagem…'
                : ''}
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
          parts={[...new Set([line.part, ...(other && other.part !== 'guia' ? [other.part] : [])])]}
        />
      </div>
    </div>
  );
}
