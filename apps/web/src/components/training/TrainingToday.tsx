import { Link } from 'react-router';

import { CONTENT, getTechnique, requiredOf } from '../../lib/training/content';
import { dayLabel } from '../../lib/training/days';
import {
  advice,
  canCoolDown,
  dayType,
  itemStates,
  offerExtras,
  planDay,
  position,
  stage0,
  stageStatus,
  stateOf,
  techniqueName,
  trackOf,
  USUAL_CHECK,
  voiceMinutes,
} from '../../lib/training/engine';
import { healthGate } from '../../lib/training/health';
import { BLOCK_NAMES, plural } from '../../lib/training/text';
import { PainHelp } from './SessionBlocks';
import { Card, LinkButton } from './ui';
import { ListeningHint } from './ListeningHint';
import { useTraining, type Training } from './useTraining';

/** O treino de hoje: a primeira coisa da área de Canto. */
export function TrainingToday() {
  const training = useTraining();
  if (!training) return null;
  const { history, ready } = training;
  if (!history)
    return (
      <Card title="Treino de canto" label="Treino de hoje">
        <p>Meia hora por dia: o app diz o que cantar, escuta e mostra onde ficou cada nota.</p>
        <LinkButton to="/canto/treino/comecar" primary>
          Começar
        </LinkButton>
      </Card>
    );
  if (!ready) {
    const { day, missing } = stage0(history);
    return (
      <Card title="Antes de treinar, medir a voz" label="Treino de hoje">
        <p>
          {day === 1
            ? 'Extensão, quebra, tom de casa e um teste curto. Dá para fazer aos poucos.'
            : 'Falta repetir as medidas em outro dia. Vale a mais cautelosa.'}{' '}
          {plural(missing.length, 'passo falta', 'passos faltam')}.
        </p>
        <LinkButton to="/canto/treino/comecar" primary>
          Continuar
        </LinkButton>
      </Card>
    );
  }
  return <Today training={training} />;
}

function Today({ training }: { training: Training }) {
  const { today, session, sessions, records, available, voice } = training;
  const history = training.history!;
  const states = itemStates(sessions, trackOf(history)?.review);
  const stage = stageStatus(records, states, today);
  const required = requiredOf(stage.stage);
  const firm = required.filter((i) => stateOf(states, i.id).everFirm).length;
  const missing = position(trackOf(history)!, history.sessions, states, available).missing;
  const tip = advice(history, today);

  const footer = (
    <>
      <ListeningHint session={session} today={today} />
      <p className="text-sm text-muted">
        {stage.passed
          ? 'Etapa 2 vencida. A etapa 3 está em preparo.'
          : stage.open
            ? 'Teste da etapa liberado.'
            : stage.opensOn
              ? `O teste reabre em ${dayLabel(stage.opensOn)}.`
              : `${firm} de ${required.length} itens firmes para liberar o teste.`}
        {stage.stage === 2 && !stage.passed && ' Etapa 2: esta parte ainda está sendo ajustada.'}
      </p>
      {missing.length > 0 && (
        <p className="text-sm text-muted">
          Falta na sua biblioteca:{' '}
          {[...new Set(missing.map((i) => CONTENT.partituras[i.partitura]!.titulo))].join(' e ')}.
          Importe em Músicas. O treino segue mesmo assim, mas o teste espera.
        </p>
      )}
      {tip === 'condicoes' && (
        <p className="text-sm">
          O mesmo exercício está custando a sair.{' '}
          <LinkButton to="/canto/treino/medidas/condicoes">Ver quando o erro aparece</LinkButton>
        </p>
      )}
      {tip === 'aula' && (
        <p className="text-sm">
          As medidas não sobem há semanas. Uma ou duas aulas com um professor ajudam a achar o que o
          app não vê.
        </p>
      )}
      <Link
        to="/canto/treino/ajuda"
        className="inline-flex min-h-11 items-center self-start text-sm text-accent underline"
      >
        Está difícil?
      </Link>
    </>
  );

  if (session?.painAt)
    return (
      <>
        <PainHelp undo={session.id} />
        <Card>
          <Extras training={training} />
        </Card>
      </>
    );
  if (session && !session.endedAt) {
    const block = CONTENT.blocos.find((b) => b.id === session.blocks[session.block]?.id);
    return (
      <Card title="Treino de hoje, pela metade" label="Treino de hoje">
        <p>
          Parou no bloco {session.block + 1} de {session.blocks.length}
          {block ? `: ${BLOCK_NAMES[block.id] ?? block.id}` : ''}.
        </p>
        <LinkButton to="/canto/treino/sessao" primary>
          Continuar
        </LinkButton>
        {footer}
      </Card>
    );
  }
  if (session)
    return (
      <Card
        title={session.kind === 'nenhuma' ? 'Hoje a voz descansa' : 'Treino de hoje feito'}
        label="Treino de hoje"
      >
        {session.kind === 'nenhuma' ? (
          <p>{healthGate(session.check, history.sessions, today, history.profile).why}</p>
        ) : (
          <DaySummary training={training} />
        )}
        <Extras training={training} />
        {footer}
      </Card>
    );

  if (dayType(history, today) === 'descanso')
    return (
      <Card title="Hoje é descanso" label="Treino de hoje">
        <p>A voz também aprende parada. Se quiser, há atividades sem cantar.</p>
        <LinkButton to="/canto/treino/perfil">Mudar os dias de treino</LinkButton>
        <Extras training={training} />
        {footer}
      </Card>
    );
  const gate = healthGate(USUAL_CHECK, history.sessions, today, history.profile);
  const plan = planDay(history, today, gate, available);
  const minutes = plan.blocks.reduce((n, b) => n + b.minutes, 0) + 1;
  return (
    <Card title={plan.focus} label="Treino de hoje">
      <p>{plan.why}</p>
      <div className="flex flex-wrap gap-2">
        <LinkButton to="/canto/treino/sessao" primary>
          Começar · {minutes} min
        </LinkButton>
        {plan.kind === 'completa' && (
          <LinkButton to="/canto/treino/sessao?curta=1">Só tenho 10 minutos</LinkButton>
        )}
      </div>
      {!voice && (
        <p className="text-sm text-muted">Sem as medidas da voz, o tom pode não servir.</p>
      )}
      {footer}
    </Card>
  );
}

export function DaySummary({ training }: { training: Training }) {
  const { session } = training;
  if (!session) return null;
  const sung = session.attempts.filter((a) => a.notes.length);
  const states = itemStates(training.sessions, trackOf(training.history!)?.review);
  const firm = [...new Set(sung.map((a) => a.itemId))].filter(
    (id) => stateOf(states, id).firmDay === session.day,
  );
  return (
    <div className="flex flex-col gap-1">
      <p>
        {plural(sung.length, 'tentativa', 'tentativas')}, {sung.filter((a) => a.passed).length}{' '}
        dentro da meta, {Math.round(voiceMinutes(session))} min de voz.
      </p>
      {firm.length > 0 && (
        <p>
          Firmou hoje:{' '}
          {firm.map((id) => CONTENT.itens.find((i) => i.id === id)?.nome ?? id).join(', ')}.
        </p>
      )}
      {session.technique && (
        <p className="text-sm text-muted">Técnica: {techniqueName(session.technique)}</p>
      )}
      {session.note && <p className="text-sm text-muted">“{session.note}”</p>}
    </div>
  );
}

/** Quero mais: de um a três cartões, com o custo de voz à vista. */
export function Extras({ training }: { training: Training }) {
  const { session, today, available, sessions } = training;
  const history = training.history!;
  const { offers, why } = offerExtras(history, session, today, available);
  const technique =
    session?.technique ?? sessions.findLast((s) => s.technique)?.technique ?? 'cuidar';
  return (
    <section aria-label="Quero mais" className="flex flex-col gap-2">
      <h3 className="font-medium">Quero mais</h3>
      {why && <p className="text-sm text-muted">{why}</p>}
      <ul className="grid gap-2 sm:grid-cols-3">
        {offers.map((o) => {
          const extra = CONTENT.extras.find((e) => e.id === o.id)!;
          return (
            <li key={o.id} className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <strong>{extra.nome}</strong>
              <p className="flex-1 text-sm text-muted">
                {o.id === 'tecnica-video'
                  ? `O vídeo da técnica: ${getTechnique(technique)?.nome}.`
                  : extra.texto}
              </p>
              <p className="text-sm">
                {extra.minutos} min · {extra.voz ? `${extra.voz} min de voz` : 'sem voz'}
              </p>
              <LinkButton
                to={
                  o.id === 'tecnica-video'
                    ? `/canto/tecnicas?ficha=${technique}`
                    : o.id === 'ouvido'
                      ? '/canto/escuta'
                      : `/canto/treino/extra/${o.id}`
                }
              >
                Fazer
              </LinkButton>
            </li>
          );
        })}
      </ul>
      {canCoolDown(session) && (
        <LinkButton to="/canto/treino/extra/desaquecer">Desaquecer · 1 min</LinkButton>
      )}
    </section>
  );
}
