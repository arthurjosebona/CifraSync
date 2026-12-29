import { barAt, timeToTick } from '@cifrasync/core';
import {
  deleteVocalTakes,
  saveTrainingProfile,
  updateTrainingSession,
  uuidv7,
  type TrainingAttempt,
  type TrainingBlock,
  type TrainingProfile,
  type TrainingSession,
} from '@cifrasync/sync';
import { Mic, Play, Square, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import type { SingingPlan } from '../../lib/singing';
import type { SungPoint } from '../../lib/singing-eval';
import type { SingingPrefs } from '../../lib/singing-prefs';
import {
  CONTENT,
  getItem,
  itemPlan,
  PARAMS,
  sheetOf,
  voiceSeconds,
  type Item,
} from '../../lib/training/content';
import { judge, perceived, type Judged } from '../../lib/training/diagnose';
import { failsInARow, heard, nextItem, shouldReveal, takesToDrop } from '../../lib/training/engine';
import { plural } from '../../lib/training/text';
import { feedback, hintText, nextHint } from '../../lib/training/tips';
import { fitShift, itemRange } from '../../lib/training/tone';
import { ScoreSheet, type ScoreSheetApi } from '../score/ScoreSheet';
import { PitchRoll } from '../singing/PitchRoll';
import { useSinging } from '../singing/useSinging';
import { Button } from '../ui';
import { FindNote } from './FindNote';
import { roleText, shiftOfTake, usePartnerGuide, usePartnerTakes } from './partner';
import { Card } from './ui';
import type { Training } from './useTraining';

/** O app nunca canta a linha junto com a pessoa: só no modelo, antes. */
const VOLUMES = { other: 0.7, backing: 0.35, click: 0.35 };
const NOTED_MS = 1600;

const ONE = [
  ['baixo', 'Baixo'],
  ['certo', 'Certo'],
  ['alto', 'Alto'],
] as const;
const MANY = [
  ['certo', 'Tudo certo'],
  ['errei', 'Errei alguma'],
  ['perdi', 'Me perdi'],
] as const;

export function JudgeButtons({
  single,
  onPick,
  value,
}: {
  single: boolean;
  onPick: (v: string) => void;
  value?: string | null;
}) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {(single ? ONE : MANY).map(([id, label]) => (
        <Button
          key={id}
          className="min-h-16 px-2 text-base"
          aria-pressed={value === id}
          variant={value === id ? 'primary' : 'secondary'}
          onClick={() => onPick(id)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

export interface Done {
  attempt: TrainingAttempt;
  judged: Judged;
  plan: SingingPlan;
  sung: SungPoint[];
}
type Step = 'ready' | 'model' | 'sing' | 'judge' | 'wait' | 'shown' | 'noted' | 'find' | 'end';

/** Um bloco de exercícios: cantar, julgar e só então conferir. */
export function Practice({
  training,
  session,
  block,
  player,
  prefs,
  instruction,
  shiftBy = 0,
  practice = false,
  withPartner = false,
  onDone,
}: {
  training: Training;
  session: TrainingSession;
  block: TrainingBlock;
  player: ScorePlayer;
  prefs: SingingPrefs;
  /** Foco da técnica que acabou de ser vista. */
  instruction: string | null;
  shiftBy?: number;
  /** Não conta para o domínio. */
  practice?: boolean;
  /** A outra voz é a gravação do parceiro, se houver uma que sirva. */
  withPartner?: boolean;
  onDone: () => void;
}) {
  const { scores, voice: range, home } = training;
  const items = useMemo(
    () => block.items.filter((id) => getItem(id) && scores(getItem(id)!.partitura)),
    [block.items, scores],
  );
  const usable = { ...block, items };
  const [attempts, setAttempts] = useState(session.attempts);
  const [itemId, setItemId] = useState(() => nextItem(usable, session.attempts));
  const [easier, setEasier] = useState<{ item: Item; bpm: number } | null>(null);
  const [step, setStep] = useState<Step>(itemId ? 'ready' : 'end');
  const [done, setDone] = useState<Done | null>(null);
  /** Muda a cada "vai": começa depois que o player recebe o trecho novo. */
  const [go, setGo] = useState(0);
  const [bar, setBar] = useState(0);
  const [startedAt] = useState(() => Date.now());
  const sheet = useRef<ScoreSheetApi>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  const base = getItem(itemId ?? items[0] ?? 'nota-limpa')!;
  const item = easier?.item ?? base;
  const source = scores(item.partitura)!;
  const partners = usePartnerTakes(items, training, withPartner);
  const partner = (!easier && itemId && partners?.get(itemId)) || null;
  const guide = usePartnerGuide(partner, source, player);
  const fitted = useMemo(
    () => fitShift(itemRange(item, scores), home + session.bump + shiftBy, range),
    [item, scores, home, session.bump, shiftBy, range],
  );
  // com a voz do parceiro, valem o tom e o andamento em que ele gravou
  const { shift, tight } = partner ? { shift: shiftOfTake(partner.take), tight: false } : fitted;
  const bpm = partner?.take.passage.bpm ?? easier?.bpm ?? item.bpm;
  const plan = useMemo(() => itemPlan(item, scores, shift, bpm)!, [item, scores, shift, bpm]);
  const spoken = item.avaliar === false;
  const targets = plan.mine.filter((n) => !n.lead).length;
  const guided = item.outra === 'guia';

  const singing = useSinging({
    songId: source.songId,
    title: source.title,
    plan,
    lineName: base.papel === 'segurar' ? 'Segurando' : 'Canto',
    guide,
    player,
    volumes: {
      ...VOLUMES,
      mine: step === 'model' ? 0.9 : 0,
      other: item.outraMuda || guide || step === 'model' ? 0 : VOLUMES.other,
      click: guided ? 0 : VOLUMES.click,
    },
    // mais baixa que o normal, para não puxar
    guideVolume: 0.7,
    tolerance: 50,
    deviceId: prefs.deviceId,
    delay: prefs.delay,
    countIn: step !== 'model',
    rhythm: false,
    onOutcome: (o) => {
      // letra falada não tem altura para avaliar
      const j: Judged = spoken
        ? { passed: true, right: 0, total: 0, notes: [], cause: null, tip: null, at: null }
        : judge(item, o.plan, o.result, o.sung);
      const before = [...training.sessions.filter((s) => s.id !== session.id), session].flatMap(
        (s) => (s.id === session.id ? attempts : s.attempts),
      );
      const revealed = !spoken && shouldReveal(block.id, item.id, j.passed, before);
      const hint = revealed ? nextHint(j, before, training.profile?.uselessTips) : undefined;
      const attempt: TrainingAttempt = {
        id: uuidv7(),
        at: new Date().toISOString(),
        block: block.id,
        itemId: item.id,
        shift,
        bpm,
        ...(practice || easier || spoken ? { practice: true } : {}),
        passed: j.passed,
        right: j.right,
        total: j.total,
        notes: j.notes,
        ...(j.firmBars === undefined ? {} : { firmBars: j.firmBars }),
        cause: j.cause,
        tip: j.tip,
        judged: null,
        revealed,
        ...(hint === undefined ? {} : { hint }),
        ...(o.takeId ? { takeId: o.takeId } : {}),
        voiceSeconds: voiceSeconds(o.plan),
      };
      save(attempt);
      setDone({ attempt, judged: j, plan: o.plan, sung: o.sung });
      setStep('judge');
    },
  });

  const save = (attempt: TrainingAttempt) => {
    const next = [...attempts, attempt];
    setAttempts(next);
    void updateTrainingSession(db, session.id, (s) => {
      s.attempts.push(attempt);
    });
    const past = training.sessions.filter((s) => s.id !== session.id);
    const same = [...past, { ...session, attempts: next }].map((s) => ({
      ...s,
      attempts: s.attempts.filter((a) => a.itemId === attempt.itemId),
    }));
    // o áudio que não serve de comparação sai; o resultado fica
    void deleteVocalTakes(db, takesToDrop(same));
  };

  const later = (f: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      f();
    }, ms);
    timers.current.add(t);
  };
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);

  const tries = attempts.filter((a) => a.itemId === item.id && heard(a)).length;
  const begin = (model = !guided && !spoken && block.id !== 'frio' && tries < 1) => {
    (document.activeElement as HTMLElement | null)?.blur();
    void player.context().resume();
    setDone(null);
    setBar(0);
    setStep(model ? 'model' : 'sing');
    setGo((n) => n + 1);
  };
  const start = async () => {
    // sem modelo nem guia, a primeira nota dá o tom
    if (!guided && !spoken) {
      await player.preview([plan.mine[0]!.midi], 'piano', undefined, 0.7);
      await new Promise((r) => later(() => r(null), 1300));
    }
    await latest.current.sing();
  };
  const latest = useRef({ start, sing: singing.start, play: () => player.play() });
  useEffect(() => {
    latest.current = { start, sing: singing.start, play: () => player.play() };
  });
  useEffect(() => {
    if (!go) return;
    if (step === 'model') void latest.current.play();
    else if (step === 'sing') void latest.current.start();
    // só um novo "vai" recomeça; mudar de passo sozinho não
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [go]);
  // o modelo acabou: agora é a vez da pessoa
  const wasPlaying = useRef(false);
  useEffect(() => {
    if (step === 'model' && wasPlaying.current && !singing.playing) {
      setStep('sing');
      setGo((n) => n + 1);
    }
    wasPlaying.current = singing.playing;
  }, [step, singing.playing]);
  // não ouviu nada ou o microfone falhou: volta para tentar de novo
  const wasBusy = useRef(false);
  useEffect(() => {
    const busy = singing.phase !== 'idle';
    if (step === 'sing' && wasBusy.current && !busy && singing.error) setStep('ready');
    wasBusy.current = busy;
  }, [step, singing.phase, singing.error]);

  useEffect(() => {
    if (singing.phase !== 'singing') return;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      const tick = Math.max(
        0,
        Math.min(timeToTick(plan.map, singing.heardNow()), plan.timeline.end - 1),
      );
      const i = barAt(plan.timeline, tick);
      sheet.current?.setCursor({ measure: i, tick: tick - plan.timeline.bars[i]!.start });
      setBar(i);
    };
    loop();
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singing.phase, plan]);

  const advance = (list = attempts) => {
    const over = Date.now() - startedAt > block.minutes * 60_000;
    const next = over && block.id !== 'frio' ? null : nextItem(usable, list);
    setEasier(null);
    if (!next) {
      setStep('end');
      return;
    }
    setItemId(next);
    begin(next !== itemId && getItem(next)!.outra !== 'guia' ? undefined : false);
  };

  const answer = (judged: string) => {
    if (!done) return;
    const { attempt } = done;
    const list = attempts.map((a) => (a.id === attempt.id ? { ...a, judged } : a));
    setAttempts(list);
    setDone({ ...done, attempt: { ...attempt, judged } });
    void updateTrainingSession(db, session.id, (s) => {
      const a = s.attempts.find((x) => x.id === attempt.id);
      if (a) a.judged = judged;
    });
    if (attempt.revealed) {
      setStep('wait');
      later(() => setStep('shown'), PARAMS.segundosAntesDeRevelar * 1000);
    } else {
      setStep('noted');
      later(() => advance(list), NOTED_MS);
    }
  };

  const shown = useMemo(() => sheetOf(plan), [plan]);
  const wait = item.papel === 'canone' ? barsToWait(plan, bar) : 0;
  const parts = [...new Set([item.linha, ...(item.outra && !guided ? [item.outra] : [])])];
  const card = CONTENT.fichas[base.ficha]!;
  const fails = failsInARow(attempts, item.id);
  const stuck = step === 'shown' && !easier && fails >= PARAMS.errosSeguidosParaFacilitar;
  const wrong = done?.attempt.notes.find((n) => n.cents !== null && Math.abs(n.cents) > 50);

  if (step === 'end')
    return <BlockEnd attempts={attempts} session={session} block={block} onDone={onDone} />;
  if (step === 'find' && wrong)
    return (
      <FindNote
        from={wrong.midi + Math.round(wrong.cents! / 100)}
        to={wrong.midi}
        player={player}
        prefs={prefs}
        onDone={() => {
          setStep('ready');
          setDone(null);
        }}
      />
    );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-semibold">
          {item.nome}
          {easier && <span className="font-normal text-muted"> · mais fácil</span>}
        </h2>
        <p className="text-muted">
          {roleText(base)}
          {partner && 'A outra voz é a do parceiro. '}
          {instruction ?? card.certo}
        </p>
        {tight && (
          <p className="text-sm text-danger">
            Este exercício não cabe com folga na sua voz. Se apertar, pule.
          </p>
        )}
      </div>

      {(step === 'ready' || step === 'model' || step === 'sing') && (
        <p className="text-center text-6xl font-bold" aria-label={`Sílaba ${item.silaba}`}>
          {item.silaba}
        </p>
      )}

      {singing.error && step === 'ready' && (
        <p role="alert" className="text-sm text-danger">
          {singing.error}
        </p>
      )}

      {step === 'ready' && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            className="min-h-14 px-6 text-base"
            disabled={!partners}
            onClick={() => {
              if (!spoken) return begin();
              begin(false);
            }}
          >
            <Mic className="size-5" aria-hidden />
            Cantar
          </Button>
          {!guided && !spoken && (
            <Button className="min-h-14" onClick={() => begin(true)}>
              <Volume2 className="size-5" aria-hidden />
              Ouvir o modelo antes
            </Button>
          )}
          <Button className="min-h-14" variant="ghost" onClick={() => setStep('end')}>
            Terminar o bloco
          </Button>
          <details className="w-full text-sm">
            <summary className="min-h-11 cursor-pointer py-2.5">Como fazer</summary>
            <ol className="list-decimal pl-5">
              {card.comoFazer.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            <p className="mt-2 text-muted">Erro comum: {card.erro}</p>
          </details>
          {CONTENT.dicas.porFicha[base.ficha] && (
            <details className="w-full text-sm">
              <summary className="min-h-11 cursor-pointer py-2.5">Mais dicas</summary>
              <ul className="list-disc pl-5">
                {CONTENT.dicas.porFicha[base.ficha]!.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {(step === 'model' || step === 'sing') && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            className="min-h-14 px-6 text-base"
            onClick={() => {
              timers.current.forEach(clearTimeout);
              setStep('ready');
              singing.cancel();
            }}
          >
            <Square className="size-5" aria-hidden />
            Recomeçar
          </Button>
          <strong role="status">
            {step === 'model'
              ? 'Ouça o modelo…'
              : singing.phase === 'saving'
                ? 'Avaliando…'
                : singing.phase !== 'singing'
                  ? 'Prepare a nota…'
                  : singing.counting
                    ? 'Contagem…'
                    : wait > 0
                      ? `Espere ${plural(wait, 'compasso', 'compassos')}`
                      : guided && !sings(plan, bar)
                        ? 'Ouça'
                        : 'Cante'}
          </strong>
        </div>
      )}

      {step === 'judge' && done && spoken && (
        <Button variant="primary" className="min-h-14" onClick={() => answer('certo')}>
          Continuar
        </Button>
      )}
      {step === 'judge' && done && !spoken && (
        <Card title="Como saiu?">
          <JudgeButtons single={targets === 1} onPick={answer} />
        </Card>
      )}
      {step === 'wait' && (
        <p role="status" className="py-6 text-center text-lg">
          Lembre do que você ouviu…
        </p>
      )}
      {step === 'noted' && (
        <p role="status" className="py-6 text-center text-lg">
          Anotado. Mais uma.
        </p>
      )}
      {step !== 'shown' && (
        <div className="rounded-xl border border-border bg-surface px-1 py-2">
          <ScoreSheet ref={sheet} score={shown} parts={parts} />
        </div>
      )}

      {step === 'shown' && done && (
        <Card label="Resultado">
          <Result done={done} profile={training.profile} />
          {stuck && (
            <p className="text-sm text-muted">
              Três seguidas sem sair. Dá para fazer uma versão mais fácil antes de voltar.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant={stuck ? 'secondary' : 'primary'}
              className="min-h-14 px-6 text-base"
              onClick={() => advance()}
            >
              <Play className="size-5" aria-hidden />
              Próxima
            </Button>
            {stuck && (
              <Button
                variant="primary"
                className="min-h-14"
                onClick={() => {
                  const other = item.facilita ? getItem(item.facilita) : undefined;
                  setEasier(
                    other
                      ? { item: other, bpm: other.bpm }
                      : { item, bpm: Math.round(item.bpm * 0.75) },
                  );
                  setDone(null);
                  setStep('ready');
                }}
              >
                Versão mais fácil
              </Button>
            )}
            {stuck && wrong && (
              <Button className="min-h-14" onClick={() => setStep('find')}>
                Achar a nota
              </Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

const sings = (plan: SingingPlan, bar: number) =>
  plan.mine.some((n) => n.measure === plan.passage.bars[bar]?.measure);

/** Compassos até a pessoa entrar, contando o atual; 0 quando é a vez dela. */
function barsToWait(plan: SingingPlan, bar: number): number {
  const { bars } = plan.passage;
  const n = bars
    .slice(bar)
    .findIndex((b) => plan.mine.some((x) => x.measure <= b.measure && x.lastMeasure >= b.measure));
  return Math.max(0, n);
}

export function Result({
  done: { attempt, judged, plan, sung },
  profile,
}: {
  done: Done;
  profile: TrainingProfile | undefined;
}) {
  const felt = perceived(attempt);
  return (
    <>
      <p className="text-xl font-semibold">{feedback(attempt)}</p>
      <p className="text-sm text-muted">
        {attempt.firmBars === undefined
          ? `${judged.right} de ${plural(judged.total, 'nota afinada', 'notas afinadas')}`
          : `${plural(attempt.firmBars, 'compasso firme', 'compassos firmes')} em seguida`}
        {felt !== null && (felt ? ' · Você percebeu certo.' : ' · Não foi o que você ouviu.')}
      </p>
      <PitchRoll
        mine={plan.mine}
        other={plan.other}
        seconds={plan.seconds}
        musicKey={plan.key}
        tolerance={50}
        result={plan.mine
          .filter((n) => !n.lead)
          .flatMap((n, i) => {
            const r = judged.notes[i];
            return r ? [{ ...n, verdict: r.verdict, cents: r.cents }] : [];
          })}
        sung={sung}
        from={judged.at === null ? 0 : (plan.mine.filter((n) => !n.lead)[judged.at]?.start ?? 0)}
      />
      {attempt.hint !== undefined && profile && <Helped attempt={attempt} profile={profile} />}
    </>
  );
}

/** Opcional: a frase que não ajuda vai para o fim da fila. */
function Helped({ attempt, profile }: { attempt: TrainingAttempt; profile: TrainingProfile }) {
  const text = hintText(attempt);
  const useless = profile.uselessTips ?? [];
  if (!text) return null;
  const bad = useless.includes(text);
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-2.5 text-muted">Ver mais</summary>
      <div className="flex flex-wrap items-center gap-2">
        <span>Esta dica ajudou?</span>
        <Button
          aria-pressed={!bad}
          onClick={() =>
            void saveTrainingProfile(db, { uselessTips: useless.filter((t) => t !== text) })
          }
        >
          Sim
        </Button>
        <Button
          aria-pressed={bad}
          onClick={() =>
            void saveTrainingProfile(db, {
              uselessTips: [...useless.filter((t) => t !== text), text],
            })
          }
        >
          Não
        </Button>
        {bad && <span role="status">Ela vai para o fim da fila.</span>}
      </div>
    </details>
  );
}

/** O que ficou escondido durante o bloco aparece aqui. */
function BlockEnd({
  attempts,
  session,
  block,
  onDone,
}: {
  attempts: readonly TrainingAttempt[];
  session: TrainingSession;
  block: TrainingBlock;
  onDone: () => void;
}) {
  const mine = attempts.filter((a) => a.block === block.id && a.notes.length);
  const names = [...new Set(mine.map((a) => a.itemId))];
  return (
    <Card title={mine.length ? 'Fim do bloco' : 'Nada a cantar neste bloco'}>
      <ul className="flex flex-col gap-2">
        {names.map((id) => {
          const list = mine.filter((a) => a.itemId === id);
          return (
            <li key={id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{getItem(id)?.nome}</span>
              <span className="flex items-center gap-1 text-lg" aria-hidden>
                {list.map((a) => (
                  <span
                    key={a.id}
                    style={{ color: a.passed ? 'var(--sing-ok)' : 'var(--sing-near)' }}
                  >
                    {a.passed ? '✓' : '•'}
                  </span>
                ))}
              </span>
              <span className="sr-only">
                {list.filter((a) => a.passed).length} de {list.length}
              </span>
            </li>
          );
        })}
      </ul>
      <Button variant="primary" className="min-h-14 text-base" onClick={onDone}>
        {block.id === 'extra' || session.block + 1 >= session.blocks.length
          ? 'Terminar'
          : 'Próximo bloco'}
      </Button>
    </Card>
  );
}
