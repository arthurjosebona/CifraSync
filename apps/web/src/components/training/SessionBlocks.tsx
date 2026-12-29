import {
  deleteVocalTakes,
  saveTrainingProfile,
  saveVocalTake,
  undoPain,
  uuidv7,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { Mic, Play, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import type { SingingPrefs } from '../../lib/singing-prefs';
import { CONTENT, getTechnique, line, trainingSongId } from '../../lib/training/content';
import { dayLabel } from '../../lib/training/days';
import { HELP } from '../../lib/training/health';
import { clock } from '../../lib/training/text';
import { noteOf, TONIC } from '../../lib/training/tone';
import { compact, encodeWav, VoiceRecorder } from '../../lib/voice-audio';
import { useVoiceInput } from '../singing/useVoiceInput';
import { Button, Field, Input } from '../ui';
import { useTakeAudio } from './useTakeAudio';
import { GeneralTip } from './GeneralTip';
import { TechniqueCard } from './TechniqueCard';
import { Card, Steps } from './ui';
import type { Training } from './useTraining';

const next = 'min-h-14 self-start px-6 text-base';
const SCALE = [0, 2, 4, 5, 7, 5, 4, 2, 0];

export function Warmup({
  training,
  player,
  onDone,
}: {
  training: Training;
  player: ScorePlayer;
  onDone: () => void;
}) {
  const { profile, home } = training;
  const kind =
    CONTENT.aquecimentos.find((a) => a.id === profile?.warmup) ?? CONTENT.aquecimentos[0]!;
  return (
    <Card title="Aquecimento">
      <div className="flex flex-wrap gap-2">
        {CONTENT.aquecimentos.map((a) => (
          <Button
            key={a.id}
            aria-pressed={a.id === kind.id}
            variant={a.id === kind.id ? 'primary' : 'secondary'}
            onClick={() => void saveTrainingProfile(db, { warmup: a.id })}
          >
            {a.nome}
          </Button>
        ))}
      </div>
      {kind.material && <p className="text-sm text-muted">{kind.material}</p>}
      <Steps items={kind.passos} />
      <Button
        className="self-start"
        onClick={() =>
          void player.preview(
            SCALE.map((d) => TONIC + home + d),
            'piano',
            undefined,
            0.6,
          )
        }
      >
        <Volume2 className="size-4" aria-hidden />
        Tocar 1-2-3-4-5-4-3-2-1
      </Button>
      <Button variant="primary" className={next} onClick={onDone}>
        Voz aquecida
      </Button>
    </Card>
  );
}

const FELT = [
  ['sim', 'Sim'],
  ['mais-ou-menos', 'Mais ou menos'],
  ['nao', 'Não'],
] as const;
export type Felt = (typeof FELT)[number][0];

export function TechniqueBlock({
  id,
  first,
  training,
  onDone,
}: {
  id: string;
  /** Ainda não apareceu em nenhum treino. */
  first: boolean;
  training: Training;
  onDone: (felt: Felt | null) => void;
}) {
  const technique = getTechnique(id);
  if (!technique)
    return (
      <Button variant="primary" className={next} onClick={() => onDone(null)}>
        Continuar
      </Button>
    );
  return (
    <Card title={technique.nome}>
      {first && (
        <p className="text-sm text-muted">
          Primeira vez desta técnica: se quiser, veja o vídeo antes. Esse tempo não conta no treino.
        </p>
      )}
      <TechniqueCard technique={technique} profile={training.profile} />
      <p className="font-medium">Conseguiu perceber?</p>
      <div className="grid grid-cols-3 gap-2">
        {FELT.map(([value, label]) => (
          <Button key={value} className="min-h-14" onClick={() => onDone(value)}>
            {label}
          </Button>
        ))}
      </div>
    </Card>
  );
}

const CLOSING = 30;

/** Grava sempre a mesma frase, para comparar com outros dias, e guarda uma anotação. */
export function Closing({
  training,
  player,
  prefs,
  onDone,
}: {
  training: Training;
  player: ScorePlayer;
  prefs: SingingPrefs;
  onDone: (takeId: string | null, phrase: string, note: string) => void;
}) {
  const recorder = useRef<{ rec: VoiceRecorder; from: number } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [takeId, setTakeId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const { profile, sessions, session } = training;
  const saved = profile?.closingPhrase ?? '';
  const [draft, setDraft] = useState(profile?.phrase ?? '');
  // só as que ainda têm o áudio aqui: a sessão pode ter vindo de outro aparelho
  const earlier = useLiveQuery(async () => {
    const same = sessions.filter(
      (s) => s.id !== session?.id && s.closingTakeId && s.closingPhrase === saved,
    );
    const here = await db.vocalTakes.bulkGet(same.map((s) => s.closingTakeId!));
    const found = same.filter((_, i) => here[i]);
    return found.length > 1 ? [found[0]!, found.at(-1)!] : found;
  }, [sessions, session?.id, saved]);
  const [failed, setFailed] = useState(false);
  const { play, error } = useTakeAudio(player);
  const voice = useVoiceInput({
    context: () => player.context(),
    deviceId: prefs.deviceId,
    onFrame: () => undefined,
    onSamples: (samples, time) => {
      const r = recorder.current;
      if (!r) return;
      r.rec.push(samples, time);
      if (time - r.from >= CLOSING) void latest.current();
    },
  });
  const stop = async () => {
    const r = recorder.current;
    recorder.current = null;
    setLeft(null);
    const ctx = player.context();
    const seconds = r ? Math.min(CLOSING, ctx.currentTime - r.from) : 0;
    voice.close();
    if (!r || seconds < 1) return;
    const audio = compact(r.rec.cut(r.from, r.from + seconds), ctx.sampleRate);
    const data = encodeWav(audio.samples, audio.rate);
    const id = uuidv7();
    try {
      await saveVocalTake(
        db,
        {
          id,
          songId: trainingSongId('fechamento'),
          title: 'Fechamento do treino',
          createdAt: new Date().toISOString(),
          kind: 'own',
          passage: { bars: [], line: line(''), other: null, semitones: 0, octave: 0, bpm: 60 },
          lineName: saved,
          seconds,
          lead: 0,
          size: data.byteLength,
        },
        { data },
      );
      if (takeId) await deleteVocalTakes(db, [takeId]);
      setTakeId(id);
    } catch {
      setFailed(true);
    }
  };
  const latest = useRef(stop);
  useEffect(() => {
    latest.current = stop;
  });
  const recording = left !== null;
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => {
      const r = recorder.current;
      if (r) setLeft(Math.max(0, CLOSING - (player.context().currentTime - r.from)));
    }, 250);
    return () => clearInterval(t);
  }, [recording, player]);
  if (!saved)
    return (
      <Card title="Fechar">
        <p>
          Escolha uma frase curta de uma música. Você vai gravar a mesma no fim de todo treino, para
          comparar os dias.
        </p>
        <Field label="Sua frase">
          <Input value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          className={next}
          disabled={!draft.trim()}
          onClick={() => void saveTrainingProfile(db, { closingPhrase: draft.trim() })}
        >
          Usar esta frase
        </Button>
        <Button
          variant="ghost"
          className="min-h-14 self-start"
          onClick={() => onDone(null, '', '')}
        >
          Terminar sem gravar
        </Button>
      </Card>
    );
  return (
    <Card title="Fechar">
      <p>Cante a sua frase, sempre no mesmo tom:</p>
      <p className="text-2xl font-semibold">{saved}</p>
      <GeneralTip topic="gravacao" title="Antes de gravar" profile={profile} />
      <Button
        className="self-start"
        disabled={recording}
        onClick={() => void player.preview([TONIC + training.home], 'piano', undefined, 0.9)}
      >
        <Volume2 className="size-4" aria-hidden />
        Ouvir a nota 1
      </Button>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="min-h-14"
          onClick={async () => {
            if (recording) return stop();
            setFailed(false);
            void player.context().resume();
            if (!(await voice.open())) return;
            const ctx = player.context();
            recorder.current = { rec: new VoiceRecorder(ctx.sampleRate), from: ctx.currentTime };
            setLeft(CLOSING);
          }}
        >
          {recording ? (
            <Square className="size-5" aria-hidden />
          ) : (
            <Mic className="size-5" aria-hidden />
          )}
          {recording ? `Parar (${clock(left)})` : takeId ? 'Gravar de novo' : 'Gravar'}
        </Button>
        {takeId && !recording && (
          <Button className="min-h-14" onClick={() => void play(takeId)}>
            <Play className="size-5" aria-hidden />
            Ouvir
          </Button>
        )}
      </div>
      {!!earlier?.length && takeId && !recording && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">Compare com</span>
          {earlier.map((s) => (
            <Button key={s.id} onClick={() => void play(s.closingTakeId!)}>
              <Play className="size-4" aria-hidden />
              {dayLabel(s.day)}
            </Button>
          ))}
        </div>
      )}
      {(voice.error ?? error ?? failed) && (
        <p role="alert" className="text-sm text-danger">
          {voice.error ?? error ?? 'Não foi possível guardar a gravação. Verifique o espaço livre.'}
        </p>
      )}
      <Field label="Uma frase sobre hoje">
        <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button
        variant="primary"
        className={next}
        disabled={recording}
        onClick={() => onDone(takeId, saved, note.trim())}
      >
        Terminar o treino
      </Button>
    </Card>
  );
}

/** O que fazer quando dói. */
export function PainHelp({
  why,
  recovery = true,
  undo,
}: {
  why?: string | null;
  /** Houve dor ou rouquidão: a volta é aos poucos. */
  recovery?: boolean;
  /** Sessão parada pelo botão de dor: o toque pode ter sido sem querer. */
  undo?: string;
}) {
  return (
    <Card title="Pare por hoje">
      <p>
        {why ??
          'O treino parou e o microfone está desligado. Não cante, não grite e não sussurre hoje. Beba água.'}
      </p>
      {recovery && (
        <p>
          A volta é em três dias: só canudo, depois um treino leve e então o normal. Se doer de
          novo, volte um passo.
        </p>
      )}
      <h3 className="font-medium">Procure atendimento se houver</h3>
      <ul className="flex flex-col gap-2">
        {HELP.map((h) => (
          <li key={h.when}>
            <strong>{h.when}:</strong> {h.what}
          </li>
        ))}
      </ul>
      {undo && (
        <Button className="min-h-14 self-start" onClick={() => void undoPain(db, undo)}>
          Foi sem querer, voltar ao treino
        </Button>
      )}
    </Card>
  );
}

const DEGREES = [
  [1, 0],
  [2, 2],
  [3, 4],
  [4, 5],
  [5, 7],
] as const;

/** Imaginar a nota antes de ouvir: sem voz. */
export function Imagine({ player, home }: { player: ScorePlayer; home: number }) {
  const [round, setRound] = useState<{ degree: number; midi: number; open: boolean } | null>(null);
  const play = (midi: number) => void player.preview([midi], 'piano', undefined, 0.9);
  return (
    <Card title="Imaginar a nota">
      <p>O app toca a nota 1. Imagine em silêncio a nota pedida e só então ouça.</p>
      {round && (
        <p className="text-center text-6xl font-bold" role="status">
          {round.degree}
          {round.open && (
            <span className="ml-3 text-2xl font-normal text-muted">{noteOf(round.midi)}</span>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={round && !round.open ? 'secondary' : 'primary'}
          className="min-h-14"
          onClick={() => {
            const left = DEGREES.filter(([d]) => d !== round?.degree);
            const [degree, up] = left[Math.floor(Math.random() * left.length)]!;
            setRound({ degree, midi: TONIC + home + up, open: false });
            play(TONIC + home);
          }}
        >
          {round ? 'Outra' : 'Começar'}
        </Button>
        {round && !round.open && (
          <Button
            variant="primary"
            className="min-h-14"
            onClick={() => {
              setRound({ ...round, open: true });
              play(round.midi);
            }}
          >
            Ouvir a resposta
          </Button>
        )}
        {round && (
          <Button className="min-h-14" onClick={() => play(TONIC + home)}>
            Ouvir a nota 1
          </Button>
        )}
      </div>
    </Card>
  );
}
