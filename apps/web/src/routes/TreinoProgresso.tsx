import type { InitialTest } from '@cifrasync/sync';
import { Play } from 'lucide-react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { Card, LinkButton } from '../components/training/ui';
import { useTakeAudio } from '../components/training/useTakeAudio';
import { useTraining, type Training } from '../components/training/useTraining';
import { useTrainingPlayer } from '../components/training/usePlayer';
import { Button } from '../components/ui';
import { CONTENT, PARAMS } from '../lib/training/content';
import { dayLabel } from '../lib/training/days';
import { outOf44 } from '../lib/training/data';
import {
  itemStates,
  stageStatus,
  stateOf,
  surpriseScore,
  trackOf,
  type ItemState,
} from '../lib/training/engine';
import { daysIn, firstAndLast, judgement, sides, trendOf } from '../lib/training/progress';
import { plural } from '../lib/training/text';
import { tonicName } from '../lib/training/tone';

const Back = () => (
  <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
    Voltar ao Canto
  </Link>
);

export default function TreinoProgresso() {
  const training = useTraining();
  if (!training) return null;
  return (
    <Page title="Progresso" actions={<Back />}>
      {training.history ? (
        <Progress training={training} />
      ) : (
        <LinkButton to="/canto/treino/comecar">Começar o treino</LinkButton>
      )}
    </Page>
  );
}

const STATUS: Record<ItemState['status'], string> = {
  novo: 'ainda não visto',
  aprendendo: 'aprendendo',
  firme: 'firme',
  retido: 'retido',
};

function Progress({ training }: { training: Training }) {
  const { sessions, records, today, ready } = training;
  const player = useTrainingPlayer();
  const { play, error } = useTakeAudio(player);
  const states = itemStates(sessions, trackOf(training.history!)?.review);
  const stage = stageStatus(records, states, today);
  const now = !ready ? 0 : stage.passed ? stage.stage + 1 : stage.stage;
  const fresh = surpriseScore(sessions)?.fresh;
  const tests = records.filter((r): r is InitialTest => r.kind === 'inicial');
  const trend = trendOf(tests);
  const side = sides(sessions);
  const felt = judgement(sessions);
  const days = daysIn(sessions, today.slice(0, 7));
  const items = CONTENT.itens.filter((i) => !i.apoio || stateOf(states, i.id).tries);
  return (
    <div className="flex flex-col gap-4">
      <Card title="Caminho">
        <ol className="flex flex-col gap-2">
          {CONTENT.etapas.map((e) => (
            <li key={e.n} aria-current={e.n === now ? 'step' : undefined}>
              <strong className={e.n === now ? '' : 'font-medium text-muted'}>
                {e.n < now ? '✓ ' : ''}
                {e.n}. {e.nome}
              </strong>
              {e.estado === 'provisoria' && (
                <span className="text-sm text-muted"> · ainda sendo ajustada</span>
              )}
              {e.estado === 'em-preparo' && (
                <span className="text-sm text-muted"> · em preparo</span>
              )}
              {e.n === now && <p className="text-sm">Para avançar: {e.avanca}</p>}
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted">
          {plural(days, 'dia treinado', 'dias treinados')} neste mês.
        </p>
      </Card>

      {tests.length > 0 && (
        <Card title="Teste das 44 notas">
          <Chart tests={tests} />
          <p className="text-sm">
            {trend === null
              ? 'Uma medida só. A próxima aparece no treino depois de 14 dias.'
              : trend === 'igual'
                ? `A diferença está dentro do ruído de ${PARAMS.ruidoEntreMedidasPontos} pontos: ainda não dá para dizer que mudou.`
                : trend === 'melhorou'
                  ? 'Subiu mais do que o ruído entre um dia e outro.'
                  : 'Caiu mais do que o ruído. Pode ser cansaço: repita em outro dia antes de concluir.'}
          </p>
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-1 font-normal">Dia</th>
                <th className="font-normal">Total</th>
                <th className="font-normal">Soltas</th>
                <th className="font-normal">Duas</th>
                <th className="font-normal">Cinco</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.id} className="border-t border-border tabular-nums">
                  <td className="py-1.5">
                    {dayLabel(t.day)}
                    {t.origin === 'informado' && <span className="text-muted"> (informado)</span>}
                  </td>
                  <td>{outOf44(t)}</td>
                  <td>{t.sections?.soltas.right ?? '–'}</td>
                  <td>{t.sections?.duasNotas.right ?? '–'}</td>
                  <td>{t.sections?.cincoNotas.right ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {side.above + side.below > 0 && (
        <Card title="Seus erros">
          <p>
            {side.above} para cima e {side.below} para baixo.
          </p>
          {felt && (
            <p>
              Você percebeu certo {felt.right} de {felt.of} tentativas, antes de ver o resultado.
            </p>
          )}
        </Card>
      )}

      {fresh && (
        <Card title="Melodia surpresa">
          <p>
            Em melodias novas, {fresh.right} de {fresh.of} notas.
          </p>
        </Card>
      )}

      {error && <p className="text-sm text-danger">{error}</p>}
      {([2, 1] as const)
        .filter((n) => n === 1 || stage.stage === 2)
        .map((n) => (
          <Card key={n} title={`Exercícios da etapa ${n}`}>
            <ul className="divide-y divide-border">
              {items
                .filter((i) => i.etapa === n)
                .map((i) => {
                  const s = stateOf(states, i.id);
                  const takes = firstAndLast(sessions, i.id);
                  const date = s.retainedDay ?? s.firmDay;
                  return (
                    <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="min-w-48 flex-1">
                        {i.nome}
                        <span className="block text-sm text-muted">
                          {STATUS[s.status]}
                          {date && s.status !== 'aprendendo' && ` desde ${dayLabel(date)}`}
                          {s.bestShift !== null && ` · mais agudo em ${tonicName(s.bestShift)}`}
                        </span>
                      </span>
                      {takes && (
                        <span className="flex gap-2">
                          <Button onClick={() => void play(takes[0].takeId!)}>
                            <Play className="size-4" aria-hidden />
                            Primeira
                          </Button>
                          <Button onClick={() => void play(takes[1].takeId!)}>
                            <Play className="size-4" aria-hidden />
                            Última
                          </Button>
                        </span>
                      )}
                    </li>
                  );
                })}
            </ul>
          </Card>
        ))}
    </div>
  );
}

/** Uma linha só, com a faixa em que a mudança ainda é ruído. */
function Chart({ tests }: { tests: readonly InitialTest[] }) {
  const w = 320;
  const h = 130;
  const pct = tests.map((t) => (100 * t.right) / t.total);
  const x = (i: number) => (tests.length === 1 ? w / 2 : 36 + (i * (w - 56)) / (tests.length - 1));
  const y = (p: number) => h - 14 - (Math.max(0, Math.min(100, p)) * (h - 28)) / 100;
  const noise = PARAMS.ruidoEntreMedidasPontos;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full max-w-xl"
      role="img"
      aria-label={`Acertos em cada teste, em 44: ${tests.map(outOf44).join(', ')}`}
    >
      <rect
        x={30}
        width={w - 34}
        y={y(pct[0]! + noise)}
        height={y(pct[0]! - noise) - y(pct[0]! + noise)}
        fill="var(--surface-2)"
      />
      {[0, 22, 44].map((n) => (
        <g key={n}>
          <line
            x1={30}
            x2={w - 4}
            y1={y((100 * n) / 44)}
            y2={y((100 * n) / 44)}
            stroke="var(--border)"
          />
          <text x={4} y={y((100 * n) / 44) + 4} fontSize={11} fill="var(--muted)">
            {n}
          </text>
        </g>
      ))}
      <polyline
        points={pct.map((p, i) => `${x(i)},${y(p)}`).join(' ')}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={2}
      />
      {pct.map((p, i) => (
        <g key={tests[i]!.id}>
          <circle cx={x(i)} cy={y(p)} r={4} fill="var(--accent)" />
          {(i === 0 || i === pct.length - 1) && (
            <text x={x(i)} y={y(p) - 9} fontSize={12} textAnchor="middle" fill="var(--text)">
              {outOf44(tests[i]!)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
