import { saveTrainingProfile } from '@cifrasync/sync';
import { useState } from 'react';

import { db } from '../../lib/data';
import { getTechnique, type Trouble } from '../../lib/training/content';
import { noteTrouble, TROUBLES } from '../../lib/training/tips';
import { Button } from '../ui';
import { TechniqueCard } from './TechniqueCard';
import { Card } from './ui';
import type { Training } from './useTraining';

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Está difícil? A área, o que a pessoa sente, e o que fazer agora e nos próximos dias. */
export function TroubleHelp({ training, onBack }: { training: Training; onBack?: () => void }) {
  const [area, setArea] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const { profile, today } = training;
  const pick = (t: Trouble) => {
    setTrouble(t);
    // quem só consulta a biblioteca ainda não tem treino: nada a guardar
    if (profile)
      void saveTrainingProfile(db, { troubles: noteTrouble(profile.troubles, t.id, today) });
  };
  const list = TROUBLES.find((a) => a.area === area)?.list;
  const big = 'min-h-14 justify-start text-left text-base';
  return (
    <Card title="Está difícil?">
      {trouble ? (
        <>
          <p className="text-muted">{trouble.sintoma}</p>
          {trouble.alerta && (
            <p role="alert" className="rounded-lg border border-danger p-3 font-medium">
              {trouble.alerta}
            </p>
          )}
          <p className="text-lg">
            <strong>Agora:</strong> {trouble.agora}
          </p>
          <p>
            <strong>Nos próximos dias:</strong> {trouble.depois}
          </p>
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5">Por quê?</summary>
            <ul className="list-disc pl-5">
              {trouble.causas.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </details>
          {trouble.tecnicas.flatMap((id) => {
            const t = getTechnique(id);
            return t
              ? [
                  <details key={id}>
                    <summary className="min-h-11 cursor-pointer py-2.5">Técnica: {t.nome}</summary>
                    <TechniqueCard technique={t} profile={profile} />
                  </details>,
                ]
              : [];
          })}
          <Button className="min-h-14 self-start" onClick={() => setTrouble(null)}>
            Outra coisa
          </Button>
        </>
      ) : list ? (
        <div className="flex flex-col gap-2">
          {list.map((t) => (
            <Button key={t.id} className={big} onClick={() => pick(t)}>
              {t.sintoma}
            </Button>
          ))}
          <Button variant="ghost" className="min-h-14 self-start" onClick={() => setArea(null)}>
            Voltar às áreas
          </Button>
        </div>
      ) : (
        <>
          <p>Onde está difícil?</p>
          <div className="grid grid-cols-2 gap-2">
            {TROUBLES.map((a) => (
              <Button key={a.area} className="min-h-14 text-base" onClick={() => setArea(a.area)}>
                {title(a.area)}
              </Button>
            ))}
          </div>
        </>
      )}
      {onBack && (
        <Button variant="primary" className="min-h-14 self-start px-6 text-base" onClick={onBack}>
          Voltar ao treino
        </Button>
      )}
    </Card>
  );
}
