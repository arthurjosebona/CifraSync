import {
  markPain,
  saveTrainingProfile,
  saveTrainingSession,
  updateTrainingSession,
  uuidv7,
  type TrainingCheck,
  type TrainingSession,
} from '@cifrasync/sync';
import { HeartPulse, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';

import { Page } from '../components/Page';
import { Checkup } from '../components/training/Checkup';
import { ListenBack } from '../components/training/ListenBack';
import { Surprise } from '../components/training/Surprise';
import { TechniqueCard } from '../components/training/TechniqueCard';
import { TroubleHelp } from '../components/training/Trouble';
import {
  InitialTestRunner,
  StageTestRunner,
  type MeasureProps,
} from '../components/training/Measures';
import { Practice } from '../components/training/Practice';
import {
  Closing,
  Imagine,
  PainHelp,
  TechniqueBlock,
  Warmup,
} from '../components/training/SessionBlocks';
import { DaySummary, Extras } from '../components/training/TrainingToday';
import { Card, LinkButton } from '../components/training/ui';
import { useTraining, type Training } from '../components/training/useTraining';
import { useTrainingPlayer } from '../components/training/usePlayer';
import { Button } from '../components/ui';
import { db } from '../lib/data';
import type { ScorePlayer } from '../lib/score-player';
import { useSingingPrefs } from '../lib/singing-prefs';
import { CONTENT, getTechnique, trackSession } from '../lib/training/content';
import { dayOf } from '../lib/training/days';
import {
  canPractice,
  itemStates,
  offerExtras,
  pastTake,
  planDay,
  PRACTICE,
  stageStatus,
  SURPRISE,
  trackOf,
  voiceBlocked,
  type StageStatus,
} from '../lib/training/engine';
import { canSkipCheck, healthGate } from '../lib/training/health';
import { BLOCK_NAMES, clock } from '../lib/training/text';
import { blockTip } from '../lib/training/tips';

const VOICE = ['frio', 'novo', 'misturar', 'contra'];

/** O treino do dia, da checagem ao resumo. Cada passo fica guardado. */
export default function TreinoSessao() {
  const training = useTraining();
  const player = useTrainingPlayer();
  const [params] = useSearchParams();
  if (!training) return null;
  if (!training.ready) return <Navigate to="/canto/treino/comecar" replace />;
  const { session, history, today } = training;
  const { profile } = history!;

  const check = async (c: TrainingCheck | null) => {
    const gate = healthGate(c, history!.sessions, today, profile);
    const plan = planDay(history!, today, gate, training.available, params.get('curta') === '1');
    const now = new Date().toISOString();
    await saveTrainingSession(db, {
      id: uuidv7(),
      day: dayOf(new Date()),
      startedAt: now,
      ...(plan.kind === 'nenhuma' ? { endedAt: now } : {}),
      content: CONTENT.versao,
      kind: plan.kind,
      trackId: plan.trackId,
      check: c,
      blocks: plan.blocks,
      block: 0,
      bump: plan.bump,
      technique: plan.technique,
      attempts: [],
      extras: [],
    });
  };

  if (!session)
    return (
      <Page title="Treino de hoje" actions={<Back />}>
        <Checkup
          phrase={profile.phrase}
          onPhrase={(phrase) => void saveTrainingProfile(db, { phrase })}
          canSkip={canSkipCheck(history!.sessions)}
          onDone={(c) => void check(c)}
        />
      </Page>
    );
  if (session.painAt)
    return (
      <Page title="Treino de hoje" actions={<Back />}>
        <PainHelp undo={session.id} />
      </Page>
    );
  if (session.endedAt) {
    const gate = healthGate(session.check, history!.sessions, today, profile);
    return (
      <Page title="Treino de hoje" actions={<Back />}>
        <div className="flex flex-col gap-4">
          {session.kind === 'nenhuma' ? (
            <PainHelp
              why={gate.why}
              recovery={/dor|rouquidao/.test(session.check?.condition ?? '')}
            />
          ) : (
            <Card title="Feito por hoje">
              <DaySummary training={training} />
            </Card>
          )}
          <Card>
            <Extras training={training} />
          </Card>
        </div>
      </Page>
    );
  }
  return <Running training={training} session={session} player={player} />;
}

const Back = () => (
  <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
    Voltar ao Canto
  </Link>
);

/** Barra sempre à vista: bloco, tempo, pausar e dor. */
function Bar({
  name,
  minutes,
  step,
  paused,
  onPause,
  session,
}: {
  name: string;
  minutes: number;
  step?: string;
  paused: boolean;
  onPause: () => void;
  session: TrainingSession;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [paused]);
  return (
    <div className="sticky top-0 z-10 -mx-4 mb-4 flex flex-wrap items-center gap-2 border-b border-border bg-bg px-4 py-2 md:-mx-8 md:px-8">
      <div className="min-w-32 flex-1">
        <strong className="block">{name}</strong>
        <span className="text-sm text-muted tabular-nums">
          {step && `${step} · `}
          {clock(seconds)} de {minutes} min
        </span>
      </div>
      <Button onClick={onPause}>
        {paused ? (
          <Play className="size-4" aria-hidden />
        ) : (
          <Pause className="size-4" aria-hidden />
        )}
        {paused ? 'Voltar' : 'Pausar'}
      </Button>
      <Button
        variant="danger"
        onClick={() => {
          // o som para já; se foi sem querer, o treino fica em pausa
          if (!paused) onPause();
          if (confirm('Você sentiu dor? O treino para por hoje e a volta é aos poucos.'))
            void markPain(db, session.id);
        }}
      >
        <HeartPulse className="size-4" aria-hidden />
        Senti dor
      </Button>
    </div>
  );
}

const Paused = ({ onBack }: { onBack: () => void }) => (
  <Card title="Em pausa">
    <p>O microfone está desligado. O que você cantou está guardado.</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" className="min-h-14 px-6 text-base" onClick={onBack}>
        Voltar ao treino
      </Button>
      <LinkButton to="/canto">Sair e continuar depois</LinkButton>
    </div>
  </Card>
);

function Running({
  training,
  session,
  player,
}: {
  training: Training;
  session: TrainingSession;
  player: ScorePlayer;
}) {
  const [prefs, setPrefs] = useSingingPrefs();
  const [paused, setPaused] = useState(false);
  const [help, setHelp] = useState(false);
  const [touched, setTouched] = useState<number | null>(null);
  const block = session.blocks[session.block]!;
  const tip = touched === session.block ? null : blockTip(session, training.sessions);
  const next = (change?: (s: TrainingSession) => void) =>
    updateTrainingSession(db, session.id, (s) => {
      change?.(s);
      // dois toques seguidos não pulam um bloco
      if (s.block !== session.block) return;
      s.block++;
      if (s.block >= s.blocks.length) s.endedAt = new Date().toISOString();
    });
  const first = session.blocks.findIndex((b) => VOICE.includes(b.id));
  // só vira foco depois de vista: em treino curto não há bloco de técnica
  const technique =
    session.block === first && session.blocks.some((b) => b.id === 'tecnica') && session.technique
      ? getTechnique(session.technique)
      : null;
  const old = pastTake(training.sessions, session.day);
  const measures = {
    training,
    player,
    prefs,
    setPrefs,
    onDone: () => void next(),
  };
  const stage = stageStatus(
    training.records,
    itemStates(training.sessions, trackOf(training.history!)?.review),
    session.day,
  );

  const body = () => {
    switch (block.id) {
      case 'aquecimento':
        return <Warmup training={training} player={player} onDone={() => void next()} />;
      case 'tecnica':
        return (
          <TechniqueBlock
            id={session.technique ?? ''}
            first={!training.history!.sessions.some((s) => s.technique === session.technique)}
            training={training}
            onDone={(felt) =>
              void next((s) => {
                if (felt) s.techniqueFelt = felt;
              })
            }
          />
        );
      case 'pausa':
        return (
          <div className="flex flex-col gap-4">
            {old ? (
              <ListenBack attempt={old} player={player} />
            ) : (
              <Card title="Descanse a voz">
                <p>Dois minutos sem cantar nem falar. Beba água.</p>
              </Card>
            )}
            <Button
              variant="primary"
              className="min-h-14 self-start px-6 text-base"
              onClick={() => void next()}
            >
              Próximo bloco
            </Button>
          </div>
        );
      case 'fechar':
        return (
          <Closing
            training={training}
            player={player}
            prefs={prefs}
            onDone={(takeId, phrase, note) =>
              void next((s) => {
                if (takeId) {
                  s.closingTakeId = takeId;
                  s.closingPhrase = phrase;
                }
                if (note) s.note = note;
              })
            }
          />
        );
      case 'medida':
        return <InitialTestRunner {...measures} />;
      case 'teste':
        // o resultado já está guardado, mas o app fechou antes de continuar
        return <StageTest {...measures} status={stage} session={session} />;
      default:
        return (
          <Practice
            training={training}
            session={session}
            block={block}
            player={player}
            prefs={prefs}
            withPartner={block.id === 'contra' && !!trackSession(session.trackId)?.guiaDoParceiro}
            instruction={technique ? `${technique.nome}. ${technique.aplicar}` : null}
            onDone={() => void next()}
          />
        );
    }
  };
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-2 md:px-8">
      <Bar
        key={`barra-${session.block}`}
        name={BLOCK_NAMES[block.id] ?? block.id}
        minutes={block.minutes}
        step={`${session.block + 1} de ${session.blocks.length}`}
        paused={paused || help}
        onPause={() => {
          player.stop();
          setHelp(false);
          setPaused(!paused && !help);
        }}
        session={session}
      />
      {/* sair da tela do exercício solta o microfone e cancela a tentativa em curso */}
      {paused ? (
        <Paused onBack={() => setPaused(false)} />
      ) : help ? (
        <TroubleHelp training={training} onBack={() => setHelp(false)} />
      ) : (
        <div
          key={session.block}
          className="flex flex-col gap-4"
          onPointerDown={() => setTouched(session.block)}
        >
          {tip && <p className="text-sm text-muted">{tip}</p>}
          <div>{body()}</div>
          <Button
            variant="ghost"
            className="self-start text-muted"
            onClick={() => {
              player.stop();
              setHelp(true);
            }}
          >
            Está difícil?
          </Button>
        </div>
      )}
    </div>
  );
}

/** Guarda qual teste começou: ao terminar, o estado já aponta para o próximo. */
function StageTest({
  status: { stage, part, retest },
  session,
  ...props
}: MeasureProps & { status: StageStatus; session: TrainingSession }) {
  const [test] = useState({ stage, part, retest });
  const [saved] = useState(() =>
    props.training.records.some((r) => r.kind === 'etapa' && r.createdAt >= session.startedAt),
  );
  if (!saved && test.part < 2) return <StageTestRunner {...props} {...test} />;
  return (
    <Card title="Teste feito">
      <p>O resultado de hoje já está guardado.</p>
      <Button variant="primary" className="min-h-14 text-base" onClick={props.onDone}>
        Continuar
      </Button>
    </Card>
  );
}

/** Atividades depois do treino. */
export function TreinoExtra() {
  const { id = '' } = useParams();
  const training = useTraining();
  const player = useTrainingPlayer();
  const [prefs] = useSingingPrefs();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [paused, setPaused] = useState(false);
  /** O cartão escolhido, como estava ao abrir. */
  const [chosen, setChosen] = useState<{ items: string[]; shift: number } | null>(null);
  if (!training) return null;
  if (!training.ready) return <Navigate to="/canto/treino/comecar" replace />;
  const { session, today, history, sessions, available, home } = training;
  const extra = id === PRACTICE.id ? PRACTICE : CONTENT.extras.find((e) => e.id === id);
  if (session && voiceBlocked(session) && extra?.voz) return <Navigate to="/canto" replace />;
  const old = pastTake(sessions, today);
  const done = async () => {
    if (session)
      await updateTrainingSession(db, session.id, (s) => {
        if (!s.extras.includes(id)) s.extras.push(id);
      });
    void navigate('/canto');
  };
  const wrap = (children: React.ReactNode) => (
    <Page title={extra?.nome ?? 'Extra'} actions={<Back />}>
      <div className="flex flex-col gap-4">
        {children}
        <Button
          variant="primary"
          className="min-h-14 self-start px-6 text-base"
          onClick={() => void done()}
        >
          Terminar
        </Button>
      </div>
    </Page>
  );
  if (id === 'imaginar') return wrap(<Imagine player={player} home={home} />);
  if (id === 'ouvir-ontem')
    return old ? wrap(<ListenBack attempt={old} player={player} />) : <Navigate to="/canto" />;
  if (id === 'desaquecer')
    return wrap(
      <Card>
        <TechniqueCard technique={getTechnique('desaquecer')!} profile={training.profile} />
      </Card>,
    );
  const wanted = params.get('item') ?? '';
  const practiced =
    id === PRACTICE.id && canPractice(wanted, sessions, session, available)
      ? { items: [wanted], shift: 0 }
      : null;
  const offer =
    chosen ??
    practiced ??
    offerExtras(history!, session, today, available).offers.find((o) => o.id === id);
  const surprise = id === SURPRISE && !!offer;
  if (!(offer?.items.length || surprise) || !offer || !session || !extra)
    return <Navigate to="/canto" replace />;
  if (!chosen) setChosen({ items: offer.items, shift: offer.shift });
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-2 md:px-8">
      <Bar
        name={extra.nome}
        minutes={extra.minutos}
        paused={paused}
        onPause={() => {
          player.stop();
          setPaused(!paused);
        }}
        session={session}
      />
      {paused ? (
        <Paused onBack={() => setPaused(false)} />
      ) : surprise ? (
        <Surprise
          training={training}
          session={session}
          player={player}
          prefs={prefs}
          onDone={() => void done()}
        />
      ) : (
        <Practice
          training={training}
          session={session}
          block={{ id: 'extra', minutes: extra.minutos, items: offer.items }}
          player={player}
          prefs={prefs}
          instruction={null}
          shiftBy={offer.shift}
          practice={!!offer.shift}
          onDone={() => void done()}
        />
      )}
    </div>
  );
}
