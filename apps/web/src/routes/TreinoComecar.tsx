import {
  saveTrainingProfile,
  saveTrainingRecord,
  type InitialTest,
  type SectionScore,
} from '@cifrasync/sync';
import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { Page } from '../components/Page';
import {
  BreakMeasure,
  ConditionsRunner,
  HomeMeasure,
  InitialTestRunner,
  NoteSelect,
  RangeMeasure,
  SoundCheck,
} from '../components/training/Measures';
import { TechniqueCard } from '../components/training/TechniqueCard';
import { Card, LinkButton } from '../components/training/ui';
import { useTraining, type Training } from '../components/training/useTraining';
import { useTrainingPlayer } from '../components/training/usePlayer';
import { Button, Field, Input } from '../components/ui';
import { db } from '../lib/data';
import { useSingingPrefs } from '../lib/singing-prefs';
import { CONTENT, getTechnique, PARAMS } from '../lib/training/content';
import { newRecord, TrainingFileError } from '../lib/training/data';
import { stage0, voiceBlocked, type Step0 } from '../lib/training/engine';
import { importTraining } from '../lib/training/files';
import { TONIC } from '../lib/training/tone';

const STEPS: Record<Step0, string> = {
  saude: 'Saúde da voz',
  som: 'Som e fone',
  extensao: 'Extensão',
  quebra: 'Quebra',
  tom: 'Tom de casa',
  teste: 'Teste das 44 notas',
};

const Back = () => (
  <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
    Voltar ao Canto
  </Link>
);

/** Entrada do treino: quem já mediu informa; quem não mediu é guiado. */
export default function TreinoComecar() {
  const training = useTraining();
  const [form, setForm] = useState(false);
  if (!training) return null;
  const { profile, ready } = training;
  if (ready)
    return (
      <Page title="Pronto para treinar" actions={<Back />}>
        <Card title="O treino já tem o que precisa">
          <div className="flex flex-wrap gap-2">
            <LinkButton to="/canto" primary>
              Ver o treino de hoje
            </LinkButton>
            {profile?.entry === 'informado' && !training.sessions.length && (
              <LinkButton to="/canto/treino/medidas/teste">
                Repetir o teste aqui antes, para comparar daqui em diante
              </LinkButton>
            )}
          </div>
        </Card>
      </Page>
    );
  if (form)
    return (
      <Page title="Já fiz o teste" actions={<Back />}>
        <KnownForm training={training} onBack={() => setForm(false)} />
      </Page>
    );
  if (!profile)
    return (
      <Page title="Treino de canto" actions={<Back />}>
        <Card title="Você já fez o teste inicial?">
          <div className="grid gap-3 sm:grid-cols-2">
            <Button
              variant="primary"
              className="min-h-20 text-base"
              onClick={() => void saveTrainingProfile(db, { entry: 'zero' })}
            >
              Não, começar do zero
            </Button>
            <Button className="min-h-20 text-base" onClick={() => setForm(true)}>
              Já fiz o teste
            </Button>
          </div>
          <p className="text-sm text-muted">
            Com a conta ligada, o treino vai para os seus outros aparelhos, inclusive a checagem de
            saúde. Só você vê. As gravações ficam neste aparelho.
          </p>
        </Card>
      </Page>
    );
  return <Guided training={training} onForm={() => setForm(true)} />;
}

function Guided({ training, onForm }: { training: Training; onForm: () => void }) {
  const { records, today, history } = training;
  const { missing, day } = stage0(history!);
  const player = useTrainingPlayer();
  const [prefs, setPrefs] = useSingingPrefs();
  const [open, setOpen] = useState(false);
  const measuredToday = records.some((r) => r.origin === 'medido' && r.day === today);
  const earlier = records.some((r) => r.origin === 'medido' && r.day < today);
  // cada medida é repetida em outro dia, mesmo que a primeira rodada tenha sido dividida
  const doneToday = (s: Step0) =>
    records.some(
      (r) =>
        r.day === today &&
        r.origin === 'medido' &&
        (s === 'teste'
          ? r.kind === 'inicial'
          : r.kind === 'voz' &&
            (s === 'extensao'
              ? r.low !== undefined
              : s === 'quebra'
                ? r.break !== undefined
                : r.home !== undefined)),
    );
  const step = missing.find((s) => day === 1 || !doneToday(s));
  const days = new Set(records.filter((r) => r.day < today).map((r) => r.day)).size;
  const technique = getTechnique(CONTENT.tecnicasEtapa0[days % CONTENT.tecnicasEtapa0.length]!)!;
  if (voiceBlocked(training.session))
    return (
      <Page title="Medir a voz" actions={<Back />}>
        <p>Hoje a voz descansa. As medidas esperam.</p>
      </Page>
    );
  const props = { training, player, prefs, setPrefs, onDone: () => setOpen(false) };
  return (
    <Page title="Medir a voz" actions={<Back />}>
      <div className="flex flex-col gap-4">
        {open && step ? (
          <StepBody step={step} {...props} />
        ) : (
          <>
            <Card title={day === 1 ? 'Primeiro dia' : 'Segundo dia'}>
              <ul className="flex flex-col gap-1">
                {(Object.keys(STEPS) as Step0[])
                  .filter((s) => day === 1 || (s !== 'saude' && s !== 'som'))
                  .map((s) => (
                    <li key={s}>
                      <span aria-hidden>{missing.includes(s) ? '○' : '✓'}</span> {STEPS[s]}
                      <span className="sr-only">
                        {missing.includes(s) ? ', falta fazer' : ', feito'}
                      </span>
                    </li>
                  ))}
              </ul>
              {step ? (
                <Button
                  variant="primary"
                  className="min-h-14 self-start px-6 text-base"
                  onClick={() => setOpen(true)}
                >
                  {measuredToday || earlier ? 'Continuar' : 'Começar'}: {STEPS[step]}
                </Button>
              ) : (
                <p>
                  Por hoje é só. Volte em outro dia para repetir as medidas: vale a mais cautelosa.
                </p>
              )}
              <Button variant="ghost" className="self-start" onClick={onForm}>
                Já fiz o teste em outro lugar
              </Button>
            </Card>
            <Card title={`Técnica do dia: ${technique.nome}`}>
              <TechniqueCard technique={technique} profile={training.profile} />
            </Card>
          </>
        )}
      </div>
    </Page>
  );
}

function StepBody({ step, ...props }: { step: Step0 } & React.ComponentProps<typeof RangeMeasure>) {
  switch (step) {
    case 'saude':
      return <Screening onDone={props.onDone} />;
    case 'som':
      return <SoundCheck {...props} />;
    case 'extensao':
      return <RangeMeasure {...props} />;
    case 'quebra':
      return <BreakMeasure {...props} />;
    case 'tom':
      return <HomeMeasure {...props} />;
    case 'teste':
      return <InitialTestRunner {...props} />;
  }
}

function Screening({ onDone }: { onDone: () => void }) {
  const [effort, setEffort] = useState<boolean | null>(null);
  const [hoarse, setHoarse] = useState<boolean | null>(null);
  const question = (label: string, value: boolean | null, set: (v: boolean) => void) => (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="mb-1">{label}</legend>
      {[true, false].map((v) => (
        <Button
          key={String(v)}
          aria-pressed={value === v}
          variant={value === v ? 'primary' : 'secondary'}
          className="min-h-14 px-8"
          onClick={() => set(v)}
        >
          {v ? 'Sim' : 'Não'}
        </Button>
      ))}
    </fieldset>
  );
  return (
    <Card title="Saúde da voz">
      {question('Faço força para a voz sair?', effort, setEffort)}
      {question('Minha voz é rouca?', hoarse, setHoarse)}
      {effort && hoarse && (
        <p className="font-medium">
          Com os dois “sim”, procure um fonoaudiólogo antes de treinar. O app não substitui essa
          avaliação.
        </p>
      )}
      <Button
        variant="primary"
        className="min-h-14 self-start px-6 text-base"
        disabled={effort === null || hoarse === null}
        onClick={() =>
          void saveTrainingProfile(db, { screened: { effort: !!effort, hoarse: !!hoarse } }).then(
            onDone,
          )
        }
      >
        {effort && hoarse ? 'Entendi' : 'Continuar'}
      </Button>
    </Card>
  );
}

const PARTS = [
  ['soltas', 'Notas soltas', 8],
  ['duasNotas', 'Duas notas', 16],
  ['cincoNotas', 'Cinco notas', 20],
] as const;

const whole = (s: string, max: number) => {
  const n = Number(s);
  return s.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

function KnownForm({ training, onBack }: { training: Training; onBack: () => void }) {
  const navigate = useNavigate();
  const [day, setDay] = useState(training.today);
  const [notes, setNotes] = useState<
    Record<'low' | 'chest' | 'head' | 'break' | 'tonic', number | null>
  >({ low: null, chest: null, head: null, break: null, tonic: null });
  const [total, setTotal] = useState('');
  const [parts, setParts] = useState<Record<string, string>>({});
  const [sides, setSides] = useState({ above: '', below: '' });
  const [error, setError] = useState<string | null>(null);

  const read = PARTS.map(([k, , of]) => whole(parts[k] ?? '', of));
  const byPart = read.every((n) => n !== null);
  const right = byPart ? read.reduce<number>((a, n) => a + n!, 0) : whole(total, 44);

  const save = async () => {
    const { low, chest, head, tonic } = notes;
    if (low === null || chest === null || tonic === null)
      return setError('Preencha a nota mais grave, a mais aguda de peito e o tom de casa.');
    if (low >= chest) return setError('A nota mais grave precisa ficar abaixo da mais aguda.');
    if (right === null)
      return setError('Diga quantas notas acertou, de 0 a 44, ou preencha as três partes.');
    if (!day || day > training.today) return setError('Confira a data do teste.');
    const home = tonic - TONIC;
    const base = { ...newRecord(day, 'informado') };
    const section = (i: number): SectionScore => ({ right: read[i]!, of: PARTS[i]![2] });
    const test: InitialTest = {
      ...newRecord(day, 'informado'),
      kind: 'inicial',
      shift: home,
      right,
      total: PARAMS.totalTesteInicial,
      ...(byPart
        ? { sections: { soltas: section(0), duasNotas: section(1), cincoNotas: section(2) } }
        : {}),
      ...(sides.above || sides.below
        ? { sides: { above: whole(sides.above, 44) ?? 0, below: whole(sides.below, 44) ?? 0 } }
        : {}),
    };
    await saveTrainingRecord(db, {
      ...base,
      kind: 'voz',
      low,
      chest,
      home,
      ...(head === null ? {} : { head }),
      ...(notes.break === null ? {} : { break: notes.break }),
    });
    await saveTrainingRecord(db, test);
    await saveTrainingProfile(db, { entry: 'informado', home });
    void navigate('/canto');
  };
  const pick = (k: keyof typeof notes, label: string, optional = false) => (
    <NoteSelect
      label={label}
      optional={optional}
      value={notes[k]}
      onChange={(v) => setNotes({ ...notes, [k]: v })}
    />
  );
  return (
    <Card title="O que você já mediu">
      <Button
        className="self-start"
        onClick={() => {
          setError(null);
          importTraining().then(
            (n) => n && void navigate('/canto'),
            (e: unknown) =>
              setError(
                e instanceof TrainingFileError ? e.message : 'Não foi possível ler o arquivo.',
              ),
          );
        }}
      >
        <FileUp className="size-4" aria-hidden />
        Importar arquivo de dados do treino
      </Button>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Data do teste">
          <Input
            type="date"
            value={day}
            max={training.today}
            onChange={(e) => setDay(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          {pick('low', 'Nota mais grave')}
          {pick('chest', 'Mais aguda, voz de peito')}
          {pick('tonic', 'Tom de casa (nota 1)')}
        </div>
        <Field label="Notas certas, de 44">
          <Input
            inputMode="numeric"
            value={byPart ? String(right) : total}
            disabled={byPart}
            onChange={(e) => setTotal(e.target.value)}
          />
        </Field>
        <details>
          <summary className="min-h-11 cursor-pointer py-2.5 text-sm">
            Tenho mais detalhes (opcional)
          </summary>
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              {PARTS.map(([k, label, of]) => (
                <Field key={k} label={`${label}, de ${of}`}>
                  <Input
                    inputMode="numeric"
                    value={parts[k] ?? ''}
                    onChange={(e) => setParts({ ...parts, [k]: e.target.value })}
                  />
                </Field>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {pick('head', 'Mais aguda, voz de cabeça', true)}
              {pick('break', 'Quebra', true)}
              <Field label="Erradas para cima">
                <Input
                  inputMode="numeric"
                  value={sides.above}
                  onChange={(e) => setSides({ ...sides, above: e.target.value })}
                />
              </Field>
              <Field label="Erradas para baixo">
                <Input
                  inputMode="numeric"
                  value={sides.below}
                  onChange={(e) => setSides({ ...sides, below: e.target.value })}
                />
              </Field>
            </div>
          </div>
        </details>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" className="min-h-14 px-6 text-base">
            Ver o treino de hoje
          </Button>
          <Button className="min-h-14" onClick={onBack}>
            Voltar
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Refazer uma medida a qualquer hora. */
export function TreinoMedida() {
  const { passo } = useParams();
  const training = useTraining();
  const player = useTrainingPlayer();
  const [prefs, setPrefs] = useSingingPrefs();
  const navigate = useNavigate();
  if (!training) return null;
  const props = {
    training,
    player,
    prefs,
    setPrefs,
    onDone: () => void navigate(-1),
  };
  const step = (['extensao', 'quebra', 'tom', 'teste'] as const).find((s) => s === passo);
  return (
    <Page title="Medidas" actions={<Back />}>
      {!training.profile ? (
        <LinkButton to="/canto/treino/comecar">Começar o treino</LinkButton>
      ) : voiceBlocked(training.session) ? (
        <p>Hoje a voz descansa. As medidas esperam.</p>
      ) : passo === 'condicoes' ? (
        <ConditionsRunner {...props} />
      ) : step ? (
        <StepBody step={step} {...props} />
      ) : (
        <p>Não achei esta medida.</p>
      )}
    </Page>
  );
}
