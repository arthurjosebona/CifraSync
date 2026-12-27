import { useLiveQuery } from 'dexie-react-hooks';
import { getTrainingProfile } from '@cifrasync/sync';
import { Link, useSearchParams } from 'react-router';

import { Page } from '../components/Page';
import { TechniqueCard } from '../components/training/TechniqueCard';
import { db } from '../lib/data';
import { CONTENT } from '../lib/training/content';

/** Biblioteca de técnicas: aberta a qualquer hora, com ou sem treino. */
export default function CantoTecnicas() {
  const profile = useLiveQuery(() => getTrainingProfile(db), []);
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
                <TechniqueCard technique={t} profile={profile} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
