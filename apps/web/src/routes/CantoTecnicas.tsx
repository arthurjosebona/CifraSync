import { Link, useSearchParams } from 'react-router';

import { Page } from '../components/Page';
import { TechniqueCard } from '../components/training/TechniqueCard';
import { useTraining } from '../components/training/useTraining';
import { LinkButton } from '../components/training/ui';
import { CONTENT, type Technique } from '../lib/training/content';
import { canPractice } from '../lib/training/engine';

/** Biblioteca de técnicas: aberta a qualquer hora, com ou sem treino. */
export default function CantoTecnicas() {
  const training = useTraining();
  const profile = training?.profile;
  const practice = (t: Technique) =>
    training?.history && training.session
      ? t.pratica.find((id) =>
          canPractice(id, training.sessions, training.session, training.available),
        )
      : undefined;
  const [params, setParams] = useSearchParams();
  const open = params.get('ficha');
  return (
    <Page
      title="Técnicas"
      actions={
        <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <p className="mb-4 text-muted">
        Cada técnica dura cerca de 2 minutos e vira o foco do exercício seguinte. O app não dá nota
        para elas.
      </p>
      <div className="mb-4">
        <LinkButton to="/canto/treino/ajuda">Está difícil?</LinkButton>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
        {CONTENT.tecnicas.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              aria-expanded={open === t.id}
              onClick={() => setParams(open === t.id ? {} : { ficha: t.id }, { replace: true })}
              className="flex min-h-14 w-full flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-surface-2"
            >
              <span className="font-medium">{t.nome}</span>
              <span className="text-sm text-muted">
                {t.paraQue} {t.minutos} min · {t.voz ? 'usa a voz' : 'sem voz'}
                {t.etapa > 1 && ` · etapa ${t.etapa}`}
              </span>
            </button>
            {open === t.id && (
              <div className="border-t border-border p-4">
                <TechniqueCard technique={t} profile={profile} practice={practice(t)} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
