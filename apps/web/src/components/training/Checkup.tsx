import type { TrainingCheck, VoiceCondition } from '@cifrasync/sync';
import { useState } from 'react';

import { Button, Field, Input } from '../ui';
import { Card, Scale } from './ui';

const CONDITIONS: [VoiceCondition, string][] = [
  ['normal', 'Nada disso'],
  ['dor', 'Dor na garganta'],
  ['rouquidao', 'Rouquidão nova'],
  ['resfriado-nariz', 'Resfriado, só no nariz'],
  ['resfriado-garganta', 'Resfriado, na garganta'],
];

/** Um minuto antes de cantar: decide se o treino é completo, leve ou nenhum. */
export function Checkup({
  phrase,
  onPhrase,
  canSkip,
  onDone,
}: {
  /** Frase aguda e curta, sempre a mesma. */
  phrase: string;
  onPhrase: (s: string) => void;
  canSkip: boolean;
  onDone: (check: TrainingCheck | null) => void;
}) {
  const [scores, setScores] = useState({ effort: 0, discomfort: 0, high: 0 });
  const [condition, setCondition] = useState<VoiceCondition | null>(null);
  const [text, setText] = useState(phrase);
  return (
    <Card title="Como está a voz hoje?">
      <Scale
        label="Esforço para falar"
        value={scores.effort}
        onChange={(effort) => setScores({ ...scores, effort })}
      />
      <Scale
        label="Desconforto na garganta"
        value={scores.discomfort}
        onChange={(discomfort) => setScores({ ...scores, discomfort })}
      />
      {phrase ? (
        <p className="rounded-lg bg-surface-2 p-3">
          Cante bem leve, no agudo: <strong>“{phrase}”</strong>
        </p>
      ) : (
        <Field label="Escolha uma frase curta e aguda de uma música. Será sempre a mesma.">
          <Input
            value={text}
            maxLength={120}
            placeholder="Ex.: parabéns pra você"
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
      )}
      <Scale
        label="Dificuldade de cantar essa frase bem leve"
        value={scores.high}
        onChange={(high) => setScores({ ...scores, high })}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm">Dor, rouquidão nova ou resfriado?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {CONDITIONS.map(([id, label]) => (
            <Button
              key={id}
              aria-pressed={condition === id}
              variant={condition === id ? 'primary' : 'secondary'}
              onClick={() => setCondition(id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          className="min-h-14 px-6 text-base"
          disabled={!condition}
          onClick={() => {
            if (!phrase && text.trim()) onPhrase(text.trim());
            onDone({ ...scores, condition: condition! });
          }}
        >
          Continuar
        </Button>
        {canSkip && (
          <Button variant="ghost" className="min-h-14" onClick={() => onDone(null)}>
            Pular e fazer o treino leve
          </Button>
        )}
      </div>
    </Card>
  );
}
