import type { TrainingAttempt } from '@cifrasync/sync';
import { Play } from 'lucide-react';
import { useState } from 'react';

import type { ScorePlayer } from '../../lib/score-player';
import { getItem } from '../../lib/training/content';
import { centsLabel, noteName } from '../singing/parts';
import { Button } from '../ui';
import { Card } from './ui';
import { useTakeAudio } from './useTakeAudio';

const SIDE = { baixo: 'Baixo', certo: 'Certo', alto: 'Alto' } as const;
type Side = keyof typeof SIDE;

/** Julgar uma gravação de outro dia, nota por nota, antes de ver o resultado. */
export function ListenBack({ attempt, player }: { attempt: TrainingAttempt; player: ScorePlayer }) {
  const { play, error } = useTakeAudio(player);
  const [answers, setAnswers] = useState<Record<number, Side>>({});
  const all = Object.keys(answers).length === attempt.notes.length;
  const sideOf = (cents: number | null): Side | null =>
    cents === null ? null : Math.abs(cents) <= 50 ? 'certo' : cents > 0 ? 'alto' : 'baixo';
  const right = attempt.notes.filter((n, i) => sideOf(n.cents) === answers[i]).length;
  return (
    <Card title="Ouça e julgue">
      <p className="text-muted">
        {getItem(attempt.itemId)?.nome}, de outro dia. Diga onde cada nota ficou; o resultado
        aparece no fim.
      </p>
      <Button className="self-start" onClick={() => void play(attempt.takeId!)}>
        <Play className="size-4" aria-hidden />
        Ouvir
      </Button>
      {error && <p className="text-sm text-danger">{error}</p>}
      <ul className="flex flex-col gap-2">
        {attempt.notes.map((n, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-16 text-sm text-muted">{i + 1}ª nota</span>
            {(Object.keys(SIDE) as Side[]).map((s) => (
              <Button
                key={s}
                aria-pressed={answers[i] === s}
                variant={answers[i] === s ? 'primary' : 'secondary'}
                disabled={all}
                onClick={() => setAnswers({ ...answers, [i]: s })}
              >
                {SIDE[s]}
              </Button>
            ))}
            {all && (
              <span className="text-sm">
                {noteName(n.midi)}:{' '}
                {n.cents === null ? 'não cantada' : centsLabel(Math.round(n.cents))}
              </span>
            )}
          </li>
        ))}
      </ul>
      {all && (
        <p role="status" className="font-medium">
          Você acertou {right} de {attempt.notes.length}.
        </p>
      )}
    </Card>
  );
}
