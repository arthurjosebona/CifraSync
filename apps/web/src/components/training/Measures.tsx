import {
  saveTrainingProfile,
  saveTrainingRecord,
  type ConditionsTest,
  type InitialTest,
  type StagePart,
  type StageTest,
} from '@cifrasync/sync';
import { Play, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { getItem, itemPlan } from '../../lib/training/content';
import { newRecord, outOf44 } from '../../lib/training/data';
import type { Stage } from '../../lib/training/engine';
import {
  CONDITIONS,
  initialPlan,
  remedies,
  scoreInitial,
  scoreStage,
  STAGE_RANGE,
  stageParts,
  stagePlan,
  type Condition,
} from '../../lib/training/tests';
import { fitShift, itemRange, suggestHome, TONIC, tonicName } from '../../lib/training/tone';
import { HeadphoneNotice, noteName } from '../singing/parts';
import { PitchMonitor } from '../singing/PitchMonitor';
import { Button, Field, Select } from '../ui';
import { Exam } from './Exam';
import { Card, Scale } from './ui';
import type { Training } from './useTraining';

export interface MeasureProps {
  training: Training;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  onDone: () => void;
}

const NOTES = Array.from({ length: 61 }, (_, i) => 36 + i);

export function NoteSelect({
  label,
  value,
  onChange,
  optional,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  optional?: boolean;
}) {
  return (
    <Field label={label}>
      <Select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">{optional ? 'Não sei' : 'Escolha'}</option>
        {NOTES.map((m) => (
          <option key={m} value={m}>
            {noteName(m)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** Mostra a nota firme que a pessoa está cantando e deixa confirmar. */
function Catch({
  player,
  prefs,
  setPrefs,
  children,
}: Pick<MeasureProps, 'player' | 'prefs' | 'setPrefs'> & {
  children: (heard: number | null) => ReactNode;
}) {
  const [heard, setHeard] = useState<number | null>(null);
  return (
    <>
      <PitchMonitor
        compact
        context={() => player.context()}
        prefs={prefs}
        setPrefs={setPrefs}
        onNote={setHeard}
      />
      {children(heard)}
    </>
  );
}

export function SoundCheck({ player, prefs, setPrefs, onDone }: MeasureProps) {
  const [heard, setHeard] = useState(false);
  const [headphones, setHeadphones] = useState(false);
  return (
    <Card title="Som e fone">
      <HeadphoneNotice />
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          className="size-5 accent-(--accent)"
          checked={headphones}
          onChange={(e) => setHeadphones(e.target.checked)}
        />
        Estou com fone, de preferência com fio
      </label>
      <p>Ligue o microfone e cante qualquer nota por um segundo.</p>
      <PitchMonitor
        context={() => player.context()}
        prefs={prefs}
        setPrefs={setPrefs}
        onNote={(n) => n !== null && setHeard(true)}
      />
      {heard && <p role="status">O app ouviu a sua voz.</p>}
      <Button
        variant="primary"
        className="min-h-14 self-start px-6 text-base"
        disabled={!heard || !headphones}
        onClick={() => void saveTrainingProfile(db, { soundChecked: true }).then(onDone)}
      >
        Continuar
      </Button>
    </Card>
  );
}

const RANGE = [
  {
    key: 'low',
    label: 'Mais grave',
    how: 'Diga “bom dia” e pare na nota da fala. Desça de semitom em semitom até a última nota clara. Som crepitante não conta.',
  },
  {
    key: 'chest',
    label: 'Mais aguda, voz de peito',
    how: 'Volte à nota da fala e suba com a voz de peito até a última que sai sem empurrar.',
  },
  {
    key: 'head',
    label: 'Mais aguda, voz leve',
    how: 'Agora suba em “u” bem leve, em voz de cabeça. Se não sair, pule.',
  },
] as const;

export function RangeMeasure(props: MeasureProps) {
  const { training, onDone } = props;
  const [values, setValues] = useState<Record<'low' | 'chest' | 'head', number | null>>({
    low: null,
    chest: null,
    head: null,
  });
  const [at, setAt] = useState(0);
  const step = RANGE[at];
  const { low, chest, head } = values;
  const crossed = low !== null && chest !== null && low >= chest;
  return (
    <Card title="Extensão">
      {step ? (
        <>
          <h3 className="font-medium">{step.label}</h3>
          <p>{step.how}</p>
          <Catch {...props}>
            {(heard) => (
              <div className="flex flex-wrap items-end gap-3">
                <Button
                  variant="primary"
                  className="min-h-14"
                  disabled={heard === null}
                  onClick={() => {
                    setValues({ ...values, [step.key]: heard });
                    setAt(at + 1);
                  }}
                >
                  {heard === null ? 'Segure uma nota…' : `É esta: ${noteName(heard)}`}
                </Button>
                <Button variant="ghost" className="min-h-14" onClick={() => setAt(at + 1)}>
                  {step.key === 'head' ? 'Pular' : 'Escolher na lista'}
                </Button>
              </div>
            )}
          </Catch>
        </>
      ) : (
        <>
          <p>Confira antes de guardar.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {RANGE.map((r) => (
              <NoteSelect
                key={r.key}
                label={r.label}
                optional={r.key === 'head'}
                value={values[r.key]}
                onChange={(v) => setValues({ ...values, [r.key]: v })}
              />
            ))}
          </div>
          {crossed && (
            <p role="alert" className="text-sm text-danger">
              A mais grave precisa ficar abaixo da mais aguda.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              className="min-h-14 px-6 text-base"
              disabled={low === null || chest === null || crossed}
              onClick={() =>
                void saveTrainingRecord(db, {
                  ...newRecord(training.today, 'medido'),
                  kind: 'voz',
                  low: low!,
                  chest: chest!,
                  ...(head === null ? {} : { head }),
                }).then(onDone)
              }
            >
              Guardar
            </Button>
            <Button className="min-h-14" onClick={() => setAt(0)}>
              Medir de novo
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

export function BreakMeasure(props: MeasureProps) {
  const [value, setValue] = useState<number | null>(null);
  return (
    <Card title="Quebra">
      <p>
        Deslize em “u” do grave ao agudo: três vezes bem leve e três em volume médio. Congele o
        visor e veja onde a linha pula ou falha. Quebrar não é erro.
      </p>
      <PitchMonitor
        context={() => props.player.context()}
        prefs={props.prefs}
        setPrefs={props.setPrefs}
      />
      <NoteSelect label="A voz falha perto de" value={value} onChange={setValue} />
      <Button
        variant="primary"
        className="min-h-14 self-start px-6 text-base"
        disabled={value === null}
        onClick={() =>
          void saveTrainingRecord(db, {
            ...newRecord(props.training.today, 'medido'),
            kind: 'voz',
            break: value!,
          }).then(props.onDone)
        }
      >
        Guardar
      </Button>
    </Card>
  );
}

/** 1-2-3-4-5-4-3-2-1 */
const SCALE = [0, 2, 4, 5, 7, 5, 4, 2, 0];

export function HomeMeasure({ training, player, onDone }: MeasureProps) {
  const [suggested] = useState(() =>
    training.voice ? suggestHome(training.voice) : { shift: training.home, tight: false },
  );
  const [shift, setShift] = useState(suggested.shift);
  const [effort, setEffort] = useState(0);
  const play = (s: number) =>
    void player.preview(
      SCALE.map((d) => TONIC + s + d),
      'piano',
      undefined,
      0.55,
    );
  const move = (d: number) => {
    setShift(shift + d);
    play(shift + d);
  };
  return (
    <Card title="Tom de casa">
      <p>
        O app toca 1-2-3-4-5-4-3-2-1. Cante depois, em “nu”, e mude de semitom em semitom até achar
        o mais confortável.
      </p>
      <p className="text-center text-5xl font-bold" role="status">
        {tonicName(shift)}
      </p>
      {suggested.tight && (
        <p className="text-sm text-muted">A sua faixa é estreita: escolha o que apertar menos.</p>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button className="min-h-14" onClick={() => move(-1)}>
          Mais grave
        </Button>
        <Button className="min-h-14" variant="primary" onClick={() => play(shift)}>
          <Play className="size-5" aria-hidden />
          Tocar
        </Button>
        <Button className="min-h-14" onClick={() => move(1)}>
          Mais agudo
        </Button>
      </div>
      <Scale label="Esforço neste tom" value={effort} onChange={setEffort} />
      {effort > 3 && (
        <p className="text-sm text-danger">Acima de 3 está pesado. Tente outro semitom.</p>
      )}
      <Button
        variant="primary"
        className="min-h-14 self-start px-6 text-base"
        disabled={effort > 3}
        onClick={async () => {
          const before = training.records.findLast(
            (r) => r.kind === 'voz' && r.home !== undefined && r.day < training.today,
          );
          await saveTrainingRecord(db, {
            ...newRecord(training.today, 'medido'),
            kind: 'voz',
            home: shift,
          });
          // na etapa 0, entre os dois dias vale o tom mais cauteloso
          const old = !training.ready && before?.kind === 'voz' ? before.home : undefined;
          const home = Math.min(shift, old ?? shift);
          const changed = training.ready && home !== training.home;
          await saveTrainingProfile(db, {
            home,
            ...(changed ? { homeSince: training.today } : {}),
          });
          onDone();
        }}
      >
        É este
      </Button>
    </Card>
  );
}

export function InitialTestRunner({ training, player, prefs, onDone }: MeasureProps) {
  const last = training.records.findLast((r): r is InitialTest => r.kind === 'inicial');
  // medida se compara com medida: sempre no mesmo tom
  const [shift] = useState(() => last?.shift ?? training.home);
  const { plan, source } = useMemo(() => initialPlan(shift), [shift]);
  const [result, setResult] = useState<InitialTest | null>(null);
  if (result)
    return (
      <Card title={`${outOf44(result)} de 44`}>
        <ul>
          <li>
            Notas soltas: {result.sections!.soltas.right} de {result.sections!.soltas.of}
          </li>
          <li>
            Duas notas: {result.sections!.duasNotas.right} de {result.sections!.duasNotas.of}
          </li>
          <li>
            Cinco notas: {result.sections!.cincoNotas.right} de {result.sections!.cincoNotas.of}
          </li>
        </ul>
        {last && (
          <p className="text-muted">
            Antes: {outOf44(last)} de 44. Diferença de até 6 ou 7 notas pode ser só o dia.
          </p>
        )}
        <Button variant="primary" className="min-h-14 text-base" onClick={onDone}>
          Continuar
        </Button>
      </Card>
    );
  return (
    <Card title="Teste das 44 notas">
      <Exam
        plan={plan}
        source={source}
        lineName="Teste inicial"
        player={player}
        prefs={prefs}
        onDone={(o) => {
          const record: InitialTest = {
            ...newRecord(training.today, 'medido'),
            kind: 'inicial',
            shift,
            ...scoreInitial(o.result),
            notes: o.result.map(({ midi, verdict, cents }) => ({ midi, verdict, cents })),
            ...(o.takeId ? { takeId: o.takeId } : {}),
          };
          void saveTrainingRecord(db, record);
          setResult(record);
        }}
      >
        <p>
          A guia toca, você repete em “nu”. São cerca de 3 minutos, uma tentativa só, sem ver nada
          até o fim. Errar faz parte: é uma medida, não uma prova.
        </p>
      </Exam>
    </Card>
  );
}

export function StageTestRunner({
  training,
  stage,
  part,
  retest,
  player,
  prefs,
  onDone,
}: MeasureProps & { stage: Stage; part: number; retest: boolean }) {
  const parts = stageParts(stage, part);
  // refazer a mesma partitura pede outro tom
  const [shift] = useState(() => {
    const range = STAGE_RANGE[stage];
    return retest
      ? fitShift(range, training.home + 1, training.voice).shift
      : fitShift(range, training.home, training.voice).shift;
  });
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Partial<StageTest['results']>>({});
  const [failed, setFailed] = useState<StagePart[]>([]);
  const [saved, setSaved] = useState<StageTest | null>(null);
  const step = parts[at];
  const exam = useMemo(() => {
    const now = stageParts(stage, part)[at];
    return now ? stagePlan(stage, part, now.id, shift) : null;
  }, [at, stage, part, shift]);
  if (saved)
    return (
      <Card title={saved.passed ? 'Passou' : 'Ainda não'}>
        <ul>
          {parts.map((p) => (
            <li key={p.id}>
              {p.name}: {saved.results[p.id]!.right} de {saved.results[p.id]!.of}
              {p.id === 'segurar' ? ' compassos seguidos' : ' notas'}
              {saved.failed.includes(p.id) ? ', faltou' : ''}
            </li>
          ))}
        </ul>
        <p>
          {saved.strained
            ? 'Com esforço na garganta, o dia não vale. Refaça em uma semana, descansado.'
            : saved.passed
              ? part === 0
                ? 'Falta o segundo teste, em outro dia.'
                : `Etapa ${stage} vencida, em dois dias diferentes.`
              : 'Uma semana treinando só o que faltou, e o teste volta em outro tom.'}
        </p>
        <Button variant="primary" className="min-h-14 text-base" onClick={onDone}>
          Continuar
        </Button>
      </Card>
    );
  if (!step || !exam)
    return (
      <Card title="Sentiu esforço na garganta?">
        <div className="grid grid-cols-2 gap-2">
          {[false, true].map((strained) => (
            <Button
              key={String(strained)}
              className="min-h-14 text-base"
              onClick={() => {
                const record: StageTest = {
                  ...newRecord(training.today, 'medido'),
                  kind: 'etapa',
                  stage,
                  part,
                  retest,
                  shift,
                  results,
                  failed,
                  strained,
                  passed: !strained && !failed.length,
                };
                void saveTrainingRecord(db, record);
                setSaved(record);
              }}
            >
              {strained ? 'Senti' : 'Não senti'}
            </Button>
          ))}
        </div>
      </Card>
    );
  return (
    <Card title={`Teste da etapa ${stage} · ${step.name}`}>
      <Exam
        key={step.id}
        plan={exam.plan}
        source={exam.source}
        lineName={step.name}
        player={player}
        prefs={prefs}
        {...(stage === 2
          ? { chord: [0, 4, 7].map((d) => TONIC + shift + d - 12), backing: 0 }
          : {})}
        onDone={(o) => {
          const { score, passed } = scoreStage(stage, part, step.id, exam.plan, o.result, o.sung);
          setResults({ ...results, [step.id]: score });
          if (!passed) setFailed([...failed, step.id]);
          setAt(at + 1);
        }}
      >
        <p>{step.how} O resultado aparece no fim.</p>
      </Exam>
    </Card>
  );
}

const PHRASE = 'cinco-arco';

/** A mesma frase em cinco condições. */
export function ConditionsRunner({ training, player, prefs, onDone }: MeasureProps) {
  const item = getItem(PHRASE)!;
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Partial<ConditionsTest['results']>>({});
  const step = CONDITIONS[at];
  const { shift } = fitShift(itemRange(item, training.scores), training.home, training.voice);
  const by = step?.shift ?? 0;
  const plan = useMemo(
    () => itemPlan(item, training.scores, shift + by)!,
    [item, training.scores, shift, by],
  );
  const chord = useRef<(() => void)[]>([]);
  const hush = () => {
    chord.current.forEach((f) => f());
    chord.current = [];
  };
  useEffect(() => hush, []);
  if (!step)
    return (
      <Card title="Quando o erro aparece">
        <ul>
          {CONDITIONS.map((c) => (
            <li key={c.id}>
              {c.name}: {results[c.id]!.right} de {results[c.id]!.of}
            </li>
          ))}
        </ul>
        {remedies(results as ConditionsTest['results']).map((r) => (
          <p key={r} className="font-medium">
            {r}
          </p>
        ))}
        <Button variant="primary" className="min-h-14 text-base" onClick={onDone}>
          Terminar
        </Button>
      </Card>
    );
  return (
    <Card title={`${at + 1} de ${CONDITIONS.length} · ${step.name}`}>
      {step.id === 'acordes' && (
        <Button
          className="self-start"
          onClick={() => {
            if (chord.current.length) return hush();
            chord.current = [0, 4, 7].map((d) => player.hold(TONIC + shift + d - 12, 'strings'));
          }}
        >
          <Square className="size-4" aria-hidden />
          Ligar ou desligar o acorde
        </Button>
      )}
      <Exam
        key={step.id}
        plan={plan}
        source={training.scores(item.partitura)!}
        lineName={step.name}
        player={player}
        prefs={prefs}
        backing={0}
        onDone={(o) => {
          hush();
          const d = scoreInitialLike(o.result);
          const next = { ...results, [step.id as Condition]: d };
          setResults(next);
          setAt(at + 1);
          if (at + 1 === CONDITIONS.length)
            void saveTrainingRecord(db, {
              ...newRecord(training.today, 'medido'),
              kind: 'condicoes',
              results: next as ConditionsTest['results'],
            });
        }}
      >
        <p>{step.how}</p>
      </Exam>
    </Card>
  );
}

const scoreInitialLike = (result: readonly { verdict: string }[]) => ({
  right: result.filter((r) => r.verdict === 'afinada').length,
  of: result.length,
});
