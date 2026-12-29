import { addListeningEvent, type TrainingSession } from '@cifrasync/sync';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';

import { db } from '../../lib/data';
import { earPlayer } from '../../lib/training/ear-audio';
import { earHint, type EarHint } from '../../lib/training/ear-progress';
import { IconButton } from '../ui';
import { useListening } from './useListening';

const HINTS: Record<EarHint, { text: string; action: string; to: string }> = {
  medir: {
    text: 'Quer saber quão pequena é a diferença que você ouve? Leva de 3 a 4 minutos, sem cantar.',
    action: 'Medir o ouvido',
    to: 'modo=teste',
  },
  direcao: {
    text: 'Na última medida, subir ou descer pouco ainda escapou.',
    action: 'Treinar só com fone',
    to: 'modo=livre&modulo=direcao',
  },
  desenho: {
    text: 'O desenho da melodia se perdeu algumas vezes hoje.',
    action: 'Treinar só com fone',
    to: 'modo=livre&modulo=desenho',
  },
};

/** Uma linha em Hoje, que a pessoa pode dispensar. */
export function ListeningHint({
  session,
  today,
}: {
  session: TrainingSession | undefined;
  today: string;
}) {
  const listening = useListening();
  const hint = listening ? earHint(listening.days, listening.state, session, today) : null;
  const invited = listening?.days.some((d) => d.events.some((e) => e.t === 'convite'));
  useEffect(() => {
    // o convite vale hoje e não volta amanhã
    if (hint === 'medir' && !invited) void addListeningEvent(db, today, { t: 'convite' });
  }, [hint, invited, today]);
  if (!hint) return null;
  const { text, action, to } = HINTS[hint];
  return (
    <div className="flex items-start gap-1 text-sm">
      <p className="flex-1 py-3">
        {text}{' '}
        <Link
          to={`/canto/escuta/treino?${to}`}
          onClick={() => void earPlayer.unlock()}
          className="text-accent underline"
        >
          {action}
        </Link>
      </p>
      <IconButton
        label="Dispensar a sugestão de escuta"
        onClick={() => void addListeningEvent(db, today, { t: 'dispensou', o: hint })}
      >
        <X className="size-4" />
      </IconButton>
    </div>
  );
}
