import { addListeningEvent, updateTrainingSession } from '@cifrasync/sync';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';

import { EarDrawing } from '../components/training/EarDrawing';
import { Card } from '../components/training/ui';
import { useEarPrefs, useListening } from '../components/training/useListening';
import { useToday, useTraining, type Training } from '../components/training/useTraining';
import { Button } from '../components/ui';
import { db } from '../lib/data';
import { dayOf } from '../lib/training/days';
import {
  distanceText,
  earModule,
  isEarModule,
  labelOf,
  readEarTest,
  REGIONS,
  type EarState,
  type ModuleState,
} from '../lib/training/ear';
import { canSpeak, earPlayer, hush, speak } from '../lib/training/ear-audio';
import type { EarPrefs } from '../lib/training/ear-progress';
import { EarRun, type EarMode } from '../lib/training/ear-run';
import { savedEarTest, saveEarTest } from '../lib/training/ear-test';
import { mayHum } from '../lib/training/engine';
import { platform } from '../platform';

const HOME = '/canto/escuta';
const MODES: EarMode[] = ['sessao', 'livre', 'teste', 'ouvir'];

export default function EscutaTreino() {
  const [params] = useSearchParams();
  const listening = useListening();
  const training = useTraining();
  const today = useToday();
  const [prefs] = useEarPrefs();
  const [round, setRound] = useState(0);
  /** `undefined` = ainda lendo. */
  const [test, setTest] = useState<ModuleState | null>();
  useEffect(() => {
    savedEarTest(db, dayOf(new Date())).then(setTest, () => setTest(null));
  }, []);
  const mode = MODES.find((m) => m === params.get('modo'));
  const id = params.get('modulo');
  if (!mode || (mode === 'livre' && !isEarModule(id))) return <Navigate to={HOME} replace />;
  if (!listening || !training || test === undefined) return null;
  return (
    <Running
      key={round}
      mode={mode}
      module={isEarModule(id) ? id : undefined}
      state={listening.state}
      prefs={prefs}
      test={round ? null : test}
      training={training}
      today={today}
      onAgain={() => setRound(round + 1)}
    />
  );
}

function Running({
  mode,
  module,
  state,
  prefs,
  test,
  training,
  today,
  onAgain,
}: {
  mode: EarMode;
  module: React.ComponentProps<typeof Finished>['module'];
  state: EarState;
  prefs: EarPrefs;
  test: ModuleState | null;
  training: Training;
  today: string;
  onAgain: () => void;
}) {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  /** null = ligando o som; false = o navegador espera um toque. */
  const [sound, setSound] = useState<boolean | null>(null);
  // o estado de quando abriu: daqui em diante, quem conta é o próprio treino
  const [run] = useState(() => {
    const failing = (p: Promise<unknown>) => void p.catch(() => setFailed(true));
    return new EarRun({
      mode,
      module,
      state,
      prefs,
      test,
      player: earPlayer,
      speak: (text) => speak(text, prefs.volume),
      hush,
      save: (e) => failing(addListeningEvent(db, dayOf(new Date()), e)),
      saveTest: (t) => failing(saveEarTest(db, dayOf(new Date()), t)),
    });
  });
  const view = useSyncExternalStore(run.subscribe, run.getView);
  const { phase, question: q } = view;
  const over = phase === 'fim';

  useEffect(() => {
    let left = false;
    void platform().keepAwake(true);
    if (mode === 'ouvir') earPlayer.keepAlive(true);
    void earPlayer.unlock().then((on) => {
      if (left) return;
      setSound(on);
      if (on) run.start();
    });
    return () => {
      left = true;
      run.stop();
      earPlayer.rest();
      void platform().keepAwake(false);
    };
  }, [run, mode]);

  useEffect(() => {
    if (mode === 'ouvir') return;
    const change = () => {
      if (document.hidden) run.stop();
      // os exemplos andam sozinhos: sem retomar, a tela ficaria parada
      else if (run.getView().phase === 'exemplo') run.start();
    };
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, [run, mode]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const option = run.getView().question.options[Number(e.key) - 1];
      if (option && !e.ctrlKey && !e.metaKey && !e.altKey) run.answer(option[0]);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [run]);

  // fez a escuta: o cartão de Quero mais sai por hoje. Não conta como treino de canto
  const sessionId = training.session?.id;
  useEffect(() => {
    if (over && mode !== 'teste' && sessionId)
      void updateTrainingSession(db, sessionId, (s) => {
        if (!s.extras.includes('ouvido')) s.extras.push('ouvido');
      });
  }, [over, mode, sessionId]);

  if (over)
    return (
      <Finished
        mode={mode}
        module={module}
        cents={view.cents}
        score={view.score}
        region={prefs.region}
        volume={prefs.volume}
        hum={mode !== 'teste' && mayHum(training, today)}
        failed={failed}
        onAgain={onAgain}
      />
    );

  const example = phase === 'exemplo';
  const heading =
    mode === 'ouvir'
      ? 'Responda em pensamento'
      : example
        ? 'Só ouça. A resposta já está dita.'
        : earModule(q.id).pergunta;
  const answered = phase === 'resposta' && mode !== 'teste';
  const right = view.chosen === q.answer;
  const columns = q.options.length === 3 || q.options.length > 4 ? 'grid-cols-3' : 'grid-cols-2';
  return (
    <div className="mx-auto flex h-dvh w-full max-w-xl flex-col gap-2 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <header className="flex items-center gap-3">
        <Button onClick={() => void navigate(HOME)}>Sair</Button>
        <p className="min-w-0 flex-1 text-sm leading-tight text-muted">{view.place}</p>
      </header>
      <div className="h-1 shrink-0 rounded bg-surface-2" aria-hidden>
        <div className="h-full rounded bg-accent" style={{ width: `${100 * view.progress}%` }} />
      </div>
      <h1 className="min-h-[2.5em] text-xl leading-tight font-semibold">{heading}</h1>
      <EarDrawing question={view.open ? q : null} />
      <div className="min-h-[3em] leading-normal" role="status">
        {failed && <p className="text-sm text-danger">Não deu para guardar a resposta.</p>}
        {example && view.open && <strong>{labelOf(q)}</strong>}
        {mode === 'ouvir' && !canSpeak() && !view.open && (
          <p className="text-sm text-muted">
            Este aparelho não fala a resposta: ela aparece na tela.
          </p>
        )}
        {answered && (
          <p>
            <strong className={right ? 'text-(--sing-ok)' : ''}>
              {right ? 'Certo.' : `Era: ${labelOf(q)}.`}
            </strong>{' '}
            {!right &&
              (q.compare
                ? 'Ouça como saiu e, depois, como seria certo.'
                : 'Ouça de novo olhando o desenho.')}
            {view.change === 'dificil' && ' Vai ficar mais difícil.'}
            {view.change === 'facil' && ' O próximo fica mais fácil.'}
          </p>
        )}
      </div>
      <footer data-bottom-bar className="flex flex-col gap-2">
        {sound === false ? (
          <Button
            variant="primary"
            className="min-h-16 text-base"
            onClick={() =>
              void earPlayer.unlock().then((on) => {
                setSound(on);
                if (on) run.start();
              })
            }
          >
            Começar
          </Button>
        ) : (
          <>
            {!example && (
              <div role="group" aria-label="Resposta" className={`grid gap-2 ${columns}`}>
                {q.options.map(([id, text]) => {
                  const good = answered && id === q.answer;
                  const bad = answered && id === view.chosen && !right;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={phase !== 'pergunta'}
                      onClick={() => run.answer(id)}
                      className={`min-h-16 touch-manipulation rounded-lg border-2 px-2 text-base font-medium ${
                        good
                          ? 'border-(--sing-ok) text-(--sing-ok)'
                          : bad
                            ? 'border-dashed border-danger text-danger'
                            : 'border-border bg-surface hover:bg-surface-2 disabled:opacity-50'
                      }`}
                    >
                      {good && '✓ '}
                      {text}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="grid grid-flow-col auto-cols-fr gap-2">
              <Button
                className="min-h-14 text-base"
                disabled={phase === 'resposta' && mode === 'teste'}
                onClick={() => run.replay()}
              >
                Ouvir de novo
              </Button>
              {(answered || example) && (
                <Button variant="primary" className="min-h-14 text-base" onClick={() => run.next()}>
                  {example ? 'Pular' : 'Próxima'}
                </Button>
              )}
            </div>
          </>
        )}
      </footer>
    </div>
  );
}

function Finished({
  mode,
  module,
  cents,
  score,
  region,
  volume,
  hum,
  failed,
  onAgain,
}: {
  mode: EarMode;
  module: Parameters<typeof earModule>[0] | undefined;
  cents: number | null;
  score: { n: number; ok: number };
  region: EarPrefs['region'];
  volume: number;
  hum: boolean;
  failed: boolean;
  onAgain: () => void;
}) {
  const base = REGIONS[region].center - 4;
  const title =
    mode === 'teste'
      ? 'Medida feita'
      : mode === 'ouvir'
        ? 'Fim da escuta'
        : module
          ? earModule(module).nome
          : 'Treino feito';
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-4 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {failed && <p className="text-danger">Parte das respostas não pôde ser guardada.</p>}
      {mode === 'teste' ? (
        <>
          <p>
            Menor distância em que você percebe a direção:
            <strong className="block text-4xl">
              {cents === null ? 'sem medida' : distanceText(cents)}
            </strong>
          </p>
          <p>{readEarTest(cents)}</p>
          <p className="text-sm text-muted">
            Meio tom é a distância entre duas teclas vizinhas. O número varia de um dia para o
            outro: olhe a tendência das semanas.
          </p>
        </>
      ) : score.n > 0 ? (
        <>
          <p className="text-4xl font-bold">
            {score.ok} de {score.n}
          </p>
          <p>
            Perto de 7 em cada 10 é o esperado: o treino sobe a dificuldade quando você acerta. O
            que conta é a distância diminuir.
          </p>
        </>
      ) : (
        <p>Isto ajuda junto com as perguntas, não no lugar delas.</p>
      )}
      {hum && (
        <Card title="Agora ligue o ouvido à voz">
          <p>
            Só se quiser, um minuto basta. Toque uma nota, imagine-a em silêncio, cante baixinho em
            “u” e toque de novo para comparar. Se a garganta doer, pare.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {[0, 4, 7].map((up, i) => (
              <Button
                key={up}
                className="min-h-14"
                onClick={() => earPlayer.play([{ m: base + up, t: 0, d: 1.4 }], 'voz', volume)}
              >
                Nota {[1, 3, 5][i]}
              </Button>
            ))}
          </div>
        </Card>
      )}
      <div className="mt-auto grid grid-cols-2 gap-2">
        <Button className="min-h-14 text-base" onClick={onAgain}>
          {mode === 'teste' ? 'Medir de novo' : 'Treinar mais'}
        </Button>
        <Link
          to={HOME}
          className="inline-flex min-h-14 items-center justify-center rounded-lg bg-accent px-4 text-base font-medium text-accent-contrast hover:opacity-90"
        >
          Concluir
        </Link>
      </div>
    </div>
  );
}
