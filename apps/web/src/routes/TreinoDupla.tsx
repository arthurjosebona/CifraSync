import {
  saveTrainingProfile,
  setMemberHomeTone,
  updateTrainingSession,
  uuidv7,
  type VocalTake,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileUp, Send } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { ResultView, takeDate, Volume } from '../components/singing/parts';
import type { Outcome } from '../components/singing/useSinging';
import { Exam } from '../components/training/Exam';
import { GeneralTip } from '../components/training/GeneralTip';
import { NoteSelect } from '../components/training/Measures';
import { usePartnerGuide, usePartnerTake } from '../components/training/partner';
import { Card, LinkButton } from '../components/training/ui';
import { useTraining, type Training } from '../components/training/useTraining';
import { useTrainingPlayer } from '../components/training/usePlayer';
import { Button, Field, Select } from '../components/ui';
import { db } from '../lib/data';
import { useGroup, useMyGroups } from '../lib/groups';
import type { ScorePlayer } from '../lib/score-player';
import { buildPlan } from '../lib/singing';
import { useSingingPrefs, type SingingPrefs } from '../lib/singing-prefs';
import {
  itemPassage,
  PARAMS,
  voiceSeconds,
  type Item,
  type ScoreSource,
} from '../lib/training/content';
import { judge } from '../lib/training/diagnose';
import { canSend, DUO_ITEMS, duoTone, itemOfTake, leads, opposite } from '../lib/training/duo';
import { stageOf, voiceBlocked } from '../lib/training/engine';
import { recoveryStep } from '../lib/training/health';
import { TONIC, tonicName } from '../lib/training/tone';
import { VoiceFileError } from '../lib/voice-audio';
import { exportTake, importTake } from '../lib/voice-files';

export default function TreinoDupla() {
  const training = useTraining();
  if (!training) return null;
  return (
    <Page
      title="Dupla"
      actions={
        <Link to="/canto" className="flex min-h-11 items-center text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      {training.ready ? (
        <Duo training={training} />
      ) : (
        <LinkButton to="/canto/treino/comecar">Medir a voz primeiro</LinkButton>
      )}
    </Page>
  );
}

function Duo({ training }: { training: Training }) {
  const { home, session, history, scores } = training;
  const profile = training.profile!;
  const player = useTrainingPlayer();
  const [prefs] = useSingingPrefs();
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<(Outcome & { item: Item }) | null>(null);
  const [guideId, setGuideId] = useState<string | null>(null);
  // cada um segue a própria trilha: cânone só aparece para quem já chegou nele
  const stage = stageOf(training.records);
  const items = DUO_ITEMS.filter(
    (i) => scores(i.partitura) && (i.etapa <= stage || i.id === profile.task?.itemId),
  );
  const task = profile.task ?? { itemId: items[0]!.id, bpm: items[0]!.bpm, hold: 'eu' as const };
  const item = items.find((i) => i.id === task.itemId) ?? items[0]!;
  const groups = useMyGroups()?.active;
  const group = useGroup(profile.duoGroup ?? undefined);
  const mates = (group?.members ?? []).filter(
    (m) => m.status === 'active' && m.userId !== group?.me?.userId,
  );
  const mate = mates.find((m) => m.userId === profile.duoPartner);
  const partner = profile.duoGroup ? (mate?.homeTone ?? null) : (profile.partnerHome ?? null);
  const suggested = partner === null ? null : duoTone(home, partner);
  const shift = suggested && !suggested.far ? suggested.shift : home;
  const source = scores(item.partitura)!;
  const takes = useLiveQuery(
    () => db.vocalTakes.where('songId').equals(source.songId).reverse().sortBy('createdAt'),
    [source.songId],
  );
  const guideTake = takes?.find((t) => t.id === guideId && t.kind === 'imported') ?? null;
  const setTask = (patch: Partial<typeof task>) => {
    setOutcome(null);
    void saveTrainingProfile(db, { task: { ...task, ...patch } });
  };
  const choose = (next: Item) =>
    setTask({ itemId: next.id, hold: leads(next) ? 'eu' : 'parceiro' });
  /** Só o grupo escolhido vê o meu tom; ao trocar de grupo, o anterior deixa de ver. */
  const pickGroup = async (id: string | null) => {
    setOutcome(null);
    setGuideId(null);
    for (const g of groups ?? []) {
      const tone = g.group.id === id ? home : null;
      if ((g.me.homeTone ?? null) !== tone) await setMemberHomeTone(db, g.me.id, tone);
    }
    await saveTrainingProfile(db, { duoGroup: id, duoPartner: null });
  };
  // mediu de novo: o grupo passa a ver o tom novo
  const mine = group?.me;
  useEffect(() => {
    if (mine && mine.homeTone !== home) void setMemberHomeTone(db, mine.id, home);
  }, [mine, home]);
  // grupo de duas pessoas: não há o que escolher
  const only = mates.length === 1 ? mates[0]!.userId : null;
  useEffect(() => {
    if (only && !mate) void saveTrainingProfile(db, { duoPartner: only });
  }, [only, mate]);
  const attempt = (f: () => Promise<unknown>) => {
    setError(null);
    f().catch((e: unknown) => {
      // no celular, fechar a janela de compartilhar também cai aqui
      if (e instanceof VoiceFileError) setError(e.message);
    });
  };
  const receive = async () => {
    const take = await importTake({ id: source.songId, title: source.title }, source.score);
    if (!take) return;
    const theirs = itemOfTake(take, item.partitura);
    const mine = theirs && opposite(theirs);
    if (mine) choose(mine);
    setGuideId(take.id);
  };

  const record = (o: Outcome) => {
    setOutcome({ ...o, item });
    if (!session) return;
    const j = judge(item, o.plan, o.result, o.sung);
    void updateTrainingSession(db, session.id, (s) => {
      s.attempts.push({
        id: uuidv7(),
        at: new Date().toISOString(),
        block: 'extra',
        itemId: item.id,
        shift: o.plan.passage.semitones + 12 * o.plan.passage.octave,
        bpm: o.plan.passage.bpm,
        // no tom da dupla, pratica mas não conta para o domínio
        practice: true,
        passed: j.passed,
        right: j.right,
        total: j.total,
        notes: j.notes,
        ...(j.firmBars === undefined ? {} : { firmBars: j.firmBars }),
        cause: j.cause,
        tip: j.tip,
        judged: null,
        revealed: true,
        voiceSeconds: voiceSeconds(o.plan),
      });
    });
  };
  const blocked =
    voiceBlocked(session) ||
    session?.kind === 'leve' ||
    (!session && recoveryStep(history!.sessions) > 0);
  const own = (takes ?? []).filter(
    (t) => t.kind === 'own' && itemOfTake(t, item.partitura)?.id === item.id,
  );
  const sendable = own.find(canSend);
  const received = (takes ?? []).filter((t) => t.kind === 'imported');
  const canon = item.papel === 'canone';
  const scoresList = [...new Set(items.map((i) => i.partitura))];

  return (
    <div className="flex flex-col gap-4">
      <Card title="Tom da dupla">
        <p>
          O seu tom de casa é <strong>{tonicName(home)}</strong>.
        </p>
        <Field label="Grupo da dupla">
          <Select
            value={group ? group.group.id : ''}
            onChange={(e) => void pickGroup(e.target.value || null)}
          >
            <option value="">Sem grupo: digitar o tom</option>
            {groups?.map((g) => (
              <option key={g.group.id} value={g.group.id}>
                {g.group.name}
              </option>
            ))}
          </Select>
        </Field>
        {group ? (
          <>
            <p className="text-sm text-muted">
              As pessoas deste grupo passam a ver o seu tom de casa. Nada mais do treino aparece
              para elas.
            </p>
            {mates.length > 1 && (
              <Field label="Parceiro">
                <Select
                  value={mate?.userId ?? ''}
                  onChange={(e) =>
                    void saveTrainingProfile(db, { duoPartner: e.target.value || null })
                  }
                >
                  <option value="">Escolha</option>
                  {mates.map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.profile?.name ?? 'Membro do grupo'}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {!mates.length && <p>Ainda não há outra pessoa neste grupo.</p>}
            {mate && partner === null && (
              <p>
                {mate.profile?.name ?? 'O parceiro'} ainda não mostrou o tom. Peça para abrir Canto,
                Dupla e escolher este grupo.
              </p>
            )}
            {mate && partner !== null && (
              <p>
                {mate.profile?.name ?? 'O parceiro'}: <strong>{tonicName(partner)}</strong>
              </p>
            )}
          </>
        ) : (
          <NoteSelect
            label="Tom de casa do parceiro"
            optional
            value={partner === null ? null : TONIC + partner}
            onChange={(m) =>
              void saveTrainingProfile(db, { partnerHome: m === null ? null : m - TONIC })
            }
          />
        )}
        <p role="status">
          {suggested?.far
            ? `Os tons estão a mais de ${PARAMS.diferencaMaximaTomDaDupla} semitons um do outro: cada um treina no seu.`
            : `A dupla canta em ${tonicName(shift)}.`}
        </p>
      </Card>

      <Card title="Tarefa combinada">
        <div className="flex flex-wrap gap-3">
          <Field label="Exercício">
            <Select
              value={item.partitura}
              onChange={(e) => {
                setGuideId(null);
                choose(
                  items.find((i) => i.partitura === e.target.value && leads(i) === leads(item)) ??
                    items.find((i) => i.partitura === e.target.value)!,
                );
              }}
            >
              {scoresList.map((id) => (
                <option key={id} value={id}>
                  {scores(id)!.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={canon ? 'Quem entra primeiro' : 'Quem segura a nota'}>
            <Select
              value={leads(item) ? 'eu' : 'parceiro'}
              onChange={(e) => {
                const next = leads(item) === (e.target.value === 'eu') ? item : opposite(item);
                if (next && scores(next.partitura)) choose(next);
              }}
            >
              <option value="eu">{canon ? 'Eu entro primeiro' : 'Eu seguro'}</option>
              <option value="parceiro">
                {canon ? 'O parceiro entra primeiro' : 'O parceiro segura'}
              </option>
            </Select>
          </Field>
          <Field label="BPM">
            <Select
              value={task.bpm}
              onChange={(e) => setTask({ bpm: Number(e.target.value) })}
              disabled={!!guideTake}
            >
              {[...new Set([50, 60, 66, 72, 80, item.bpm, task.bpm])]
                .sort((a, b) => a - b)
                .map((b) => (
                  <option key={b}>{b}</option>
                ))}
            </Select>
          </Field>
        </div>
        <p className="text-sm text-muted">
          Combinem os dois a mesma tarefa: exercício, {tonicName(shift)}, {task.bpm} BPM. A checagem
          de saúde nunca vai para o parceiro.
        </p>
      </Card>

      <Card title="Cantar com o parceiro">
        <p>
          {guideTake
            ? 'A voz do parceiro faz a outra linha, mais baixa que o normal.'
            : 'Sem gravação do parceiro, o app faz a outra voz.'}
        </p>
        <GeneralTip topic="adistancia" title="Treinar de longe" profile={profile} />
        <div className="flex flex-wrap items-end gap-2">
          <Button onClick={() => attempt(receive)}>
            <FileUp className="size-4" aria-hidden />
            Importar gravação do parceiro
          </Button>
          {received.length > 0 && (
            <Field label="Outra voz">
              <Select
                value={guideId ?? ''}
                onChange={(e) => {
                  const take = received.find((t) => t.id === e.target.value);
                  setGuideId(take?.id ?? null);
                  const theirs = take && itemOfTake(take, item.partitura);
                  const mine = theirs && opposite(theirs);
                  if (mine) choose(mine);
                }}
              >
                <option value="">O app</option>
                {received.map((t: VocalTake) => (
                  <option key={t.id} value={t.id}>
                    Parceiro, {takeDate(t)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {blocked ? (
          <p className="font-medium">Hoje a voz descansa. O dueto espera.</p>
        ) : (
          <DuoSing
            key={`${item.id}-${guideId}`}
            source={source}
            item={item}
            shift={shift}
            bpm={task.bpm}
            guideTake={guideTake}
            player={player}
            prefs={prefs}
            onDone={record}
          />
        )}
        {outcome?.item === item && (
          <ResultView result={outcome.result} musicKey={outcome.plan.key} />
        )}
      </Card>

      <Card title="Enviar para o parceiro">
        {sendable ? (
          <>
            <p>
              A gravação de {takeDate(sendable)} serve de guia. Mande como documento, não como
              áudio.
            </p>
            <Button
              variant="primary"
              className="min-h-14 self-start px-6 text-base"
              onClick={() => attempt(() => exportTake(sendable))}
            >
              <Send className="size-5" aria-hidden />
              Enviar para o parceiro
            </Button>
          </>
        ) : (
          <p>
            {own.length
              ? `Ainda sem ${PARAMS.parceiroMinimoParaEnviar}% das notas certas. Por enquanto, é melhor o parceiro usar a voz do app como guia.`
              : 'Cante a tarefa acima. Com 80% das notas certas, a gravação pode ir para o parceiro.'}
          </p>
        )}
      </Card>
    </div>
  );
}

/** O dueto: com a voz do parceiro, quando há, ou com a do app. */
function DuoSing({
  source,
  item,
  shift,
  bpm,
  guideTake,
  player,
  prefs,
  onDone,
}: {
  source: ScoreSource;
  item: Item;
  shift: number;
  bpm: number;
  guideTake: VocalTake | null;
  player: ScorePlayer;
  prefs: SingingPrefs;
  onDone: (o: Outcome) => void;
}) {
  const [volume, setVolume] = useState(0.7);
  const partner = usePartnerTake(guideTake);
  const guide = usePartnerGuide(partner ?? null, source, player);
  const plan = useMemo(() => {
    const own = itemPassage(item, shift, bpm);
    // com a voz do parceiro, valem o tom e o andamento em que ele gravou
    const p = guideTake?.passage;
    return buildPlan(
      source.score,
      p ? { ...own, semitones: p.semitones, octave: p.octave, bpm: p.bpm } : own,
    )!;
  }, [item, shift, bpm, guideTake, source]);
  return (
    <>
      {guide && <Volume label="Voz do parceiro" value={volume} onChange={setVolume} />}
      <Exam
        plan={plan}
        source={source}
        lineName={
          item.papel === 'canone' ? 'Cânone' : item.papel === 'segurar' ? 'Segurando' : 'Movendo'
        }
        player={player}
        prefs={prefs}
        guide={guide}
        guideVolume={volume}
        onDone={onDone}
      />
    </>
  );
}
