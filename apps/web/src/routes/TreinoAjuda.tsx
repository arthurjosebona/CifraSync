import { Link } from 'react-router';

import { Page } from '../components/Page';
import type { GeneralTopic } from '../components/training/GeneralTip';
import { TroubleHelp } from '../components/training/Trouble';
import { Card, LinkButton } from '../components/training/ui';
import { useTraining } from '../components/training/useTraining';
import { CONTENT } from '../lib/training/content';

const TOPICS: [GeneralTopic, string][] = [
  ['gravacao', 'Gravar a voz'],
  ['adistancia', 'Treinar longe do parceiro'],
  ['acordeon', 'Com acordeon'],
  ['violao', 'Com violão'],
  ['sozinho', 'No dia a dia'],
];

/** Está difícil? e as dicas gerais, a qualquer hora. */
export default function TreinoAjuda() {
  const training = useTraining();
  if (!training) return null;
  const { profile } = training;
  const instrument = profile?.instrument;
  const topics = TOPICS.filter(
    ([id]) => (id !== 'acordeon' && id !== 'violao') || id === instrument,
  );
  return (
    <Page
      title="Ajuda do treino"
      actions={
        <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        <TroubleHelp training={training} />
        <Card title="Dicas gerais">
          {topics.map(([id, name]) => (
            <details key={id}>
              <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{name}</summary>
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {CONTENT.dicas.gerais[id].map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </details>
          ))}
          {profile && !instrument && (
            <p className="text-sm text-muted">
              Toca acordeon ou violão? Escolha o instrumento no perfil e as dicas dele aparecem
              aqui. <LinkButton to="/canto/treino/perfil">Abrir o perfil</LinkButton>
            </p>
          )}
        </Card>
      </div>
    </Page>
  );
}
