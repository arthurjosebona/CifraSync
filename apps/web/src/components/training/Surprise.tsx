import {
  deleteVocalTakes,
  getCurrentUserId,
  updateTrainingSession,
  uuidv7,
  type TrainingAttempt,
  type TrainingSession,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import type { SingingPrefs } from '../../lib/singing-prefs';
import { PARAMS, trainingSongId, voiceSeconds } from '../../lib/training/content';
import { judge } from '../../lib/training/diagnose';
import { itemStates, stateOf, SURPRISE, trackOf } from '../../lib/training/engine';
import { HOW_MANY, melodiesOf, melodyPlan } from '../../lib/training/surprise';
import { nextHint } from '../../lib/training/tips';
import { fitShift, TONIC } from '../../lib/training/tone';
import type { Outcome } from '../singing/useSinging';
import { Button } from '../ui';
import { Exam } from './Exam';
import { JudgeButtons, Result, type Done } from './Practice';
import { Card } from './ui';
import type { Training } from './useTraining';

/** Três melodias que a pessoa nunca ouviu, uma tentativa cada. Não firma item nem vence sessão. */
export function Surprise(props: {
  training: Training;
  session: TrainingSession;
  player: ScorePlayer;
  prefs: SingingPrefs;
  onDone: () => void;
}) {
  const account = useLiveQuery(() => getCurrentUserId(db), []);
  return account ? <Melodies {...props} account={account} /> : null;
}

function Melodies({
  training,
  session,
  player,
  prefs,
  account,
  onDone,
}: Parameters<typeof Surprise>[0] & { account: string }) {
  const today = session.attempts.filter((a) => a.itemId === SURPRISE);
  // onde parou: reabrir no mesmo dia não dá outra tentativa na mesma melodia
  const [at, setAt] = useState(today.length);
  const [done, setDone] = useState<Done | null>(null);
  const [step, setStep] = useState<'sing' | 'judge' | 'wait' | 'shown'>('sing');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const [melodies] = useState(() => {
    const states = itemStates(training.history!.sessions, trackOf(training.history!)?.review);
    return melodiesOf(session.day, account, stateOf(states, 'seis-sexto').everFirm);
  });
  const { shift } = fitShift(
    [TONIC, TONIC + (melodies.flat().includes(6) ? 9 : 7)],
    training.home,
    training.voice,
  );
  const degrees = melodies[at];
  const plan = useMemo(() => (degrees ? melodyPlan(degrees, shift) : null), [degrees, shift]);

  if (!plan) {
    const right = today.reduce((n, a) => n + a.right, 0);
    const total = today.reduce((n, a) => n + a.total, 0);
    return (
      <Card title="Fim das melodias de hoje">
        <p className="text-lg">
          Em melodias novas, {right} de {total} notas.
        </p>
        <p className="text-muted">
          Aqui não há meta: serve para saber se você acha as notas ou decorou o caminho.
        </p>
        <Button
          variant="primary"
          className="min-h-14 self-start px-6 text-base"
          onClick={() => onDone()}
        >
          Terminar
        </Button>
      </Card>
    );
  }

  const record = (o: Outcome) => {
    const judged = judge({ id: SURPRISE, passa: null }, o.plan, o.result, o.sung);
    const before = training.sessions.flatMap((s) => s.attempts);
    const { passed, right, total, notes, cause, tip } = judged;
    const hint = nextHint(judged, before, training.profile?.uselessTips);
    const attempt: TrainingAttempt = {
      id: uuidv7(),
      at: new Date().toISOString(),
      block: 'extra',
      itemId: SURPRISE,
      shift,
      bpm: o.plan.passage.bpm,
      practice: true,
      passed,
      right,
      total,
      notes,
      cause,
      tip,
      judged: null,
      revealed: true,
      ...(hint === undefined ? {} : { hint }),
      voiceSeconds: voiceSeconds(o.plan),
    };
    void updateTrainingSession(db, session.id, (s) => {
      s.attempts.push(attempt);
    });
    // a melodia não volta: não há com o que comparar a gravação
    if (o.takeId) void deleteVocalTakes(db, [o.takeId]);
    setDone({ attempt, judged, plan: o.plan, sung: o.sung });
    setStep('judge');
  };
  const answer = (value: string) => {
    if (!done) return;
    const attempt = { ...done.attempt, judged: value };
    setDone({ ...done, attempt });
    void updateTrainingSession(db, session.id, (s) => {
      const a = s.attempts.find((x) => x.id === attempt.id);
      if (a) a.judged = value;
    });
    setStep('wait');
    timer.current = setTimeout(() => setStep('shown'), PARAMS.segundosAntesDeRevelar * 1000);
  };
  return (
    <Card title={`Melodia ${at + 1} de ${HOW_MANY}`}>
      {step === 'sing' && (
        <Exam
          key={at}
          plan={plan}
          source={{
            score: plan.score,
            songId: trainingSongId(SURPRISE),
            title: 'Melodia surpresa',
          }}
          lineName="Canto"
          player={player}
          prefs={prefs}
          backing={0}
          onDone={record}
        >
          <p>O app toca uma vez e você responde em “nu”. Uma tentativa só.</p>
        </Exam>
      )}
      {step === 'judge' && (
        <>
          <p className="font-medium">Como saiu?</p>
          <JudgeButtons single={false} onPick={answer} />
        </>
      )}
      {step === 'wait' && (
        <p role="status" className="py-6 text-center text-lg">
          Lembre do que você ouviu…
        </p>
      )}
      {step === 'shown' && done && (
        <>
          <Result done={done} profile={training.profile} />
          <Button
            variant="primary"
            className="min-h-14 self-start px-6 text-base"
            onClick={() => {
              setDone(null);
              setStep('sing');
              setAt(at + 1);
            }}
          >
            {at + 1 < melodies.length ? 'Próxima melodia' : 'Ver o total'}
          </Button>
        </>
      )}
    </Card>
  );
}
