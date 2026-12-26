import { barAt, timeToTick, transposeScore, type Score } from '@cifrasync/core';
import { saveVocalTake, uuidv7, type VocalNoteResult, type VocalTake } from '@cifrasync/sync';
import { Mic, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { errorBars, guideClips, type SingingPlan } from '../../lib/singing';
import { evaluate, type SungPoint } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { compact, encodeWav, LEAD, TAIL, VoiceRecorder } from '../../lib/voice-audio';
import { playVoice, type PlayingVoice, type Voice } from '../../lib/voice-playback';
import { ScoreSheet, type ScoreSheetApi } from '../score/ScoreSheet';
import { Button } from '../ui';
import { Check, HeadphoneNotice, InputFields, ResultView, ToleranceField, Volume } from './parts';
import { PitchRoll } from './PitchRoll';
import { usePlanPlayer } from './usePlanPlayer';
import { useVoiceInput } from './useVoiceInput';

/** Pausa entre uma volta e outra do laço. */
const BREAK_MS = 1800;

export interface Guide {
  id: string;
  name: string;
  plan: SingingPlan;
  voice: Voice;
}

interface Attempt {
  recorder: VoiceRecorder;
  /** Instante do relógio de áudio em que o trecho sai do app; NaN antes de começar. */
  zero: number;
  /** Voz com o horário do relógio de áudio. */
  heard: SungPoint[];
  /** A mesma voz no tempo do trecho, para o desenho ao vivo. */
  shown: SungPoint[];
  stoppedAt: number | null;
  guide: PlayingVoice | null;
}

interface Outcome {
  plan: SingingPlan;
  result: VocalNoteResult[];
  sung: SungPoint[];
  takeId: string | null;
}

export function SingMode({
  songId,
  title,
  written,
  plan,
  lineName,
  only,
  guide,
  player,
  prefs,
  setPrefs,
  onErrors,
  onOpenTake,
}: {
  songId: string;
  title: string;
  written: Score;
  plan: SingingPlan;
  lineName: string;
  /** Compassos com erro sendo repetidos, se for o caso. */
  only: string | null;
  guide: Guide | null;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  /** Passa a treinar só estes compassos; null volta ao trecho inteiro. */
  onErrors: (bars: SingingPlan['passage']['bars'] | null) => void;
  onOpenTake: (id: string) => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'singing' | 'saving' | 'between'>(
    'idle',
  );
  const [message, setMessage] = useState<string | null>(null);
  const [saved, setOutcome] = useState<Outcome | null>(null);
  const outcome = saved?.plan === plan ? saved : null;
  const [bar, setBar] = useState(0);
  const attempt = useRef<Attempt | null>(null);
  const alive = useRef(true);
  const again = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** O trecho novo começa sozinho assim que o player o receber. */
  const startNext = useRef(false);
  const sheet = useRef<ScoreSheetApi>(null);

  const clips = useMemo(() => (guide ? guideClips(guide.plan, plan) : []), [guide, plan]);

  const voice = useVoiceInput({
    context: () => player.context(),
    deviceId: prefs.deviceId,
    onFrame: (f) => {
      const a = attempt.current;
      if (!a || Number.isNaN(a.zero)) return;
      a.heard.push({ time: f.time, pitch: f.pitch });
      a.shown.push({ time: f.time - a.zero - late(), pitch: f.pitch });
    },
    onSamples: (samples, time) => attempt.current?.recorder.push(samples, time),
  });
  /** Da saída do som no app até a voz chegar de volta: saída, entrada e fone. */
  const late = () => player.getOutputDelay() + voice.latency() + prefs.delay / 1000;
  /** Posição do trecho que se ouve agora; negativa na contagem. */
  const heardNow = () => {
    const a = attempt.current;
    if (!a || Number.isNaN(a.zero)) return 0;
    return player.context().currentTime - a.zero - player.getOutputDelay();
  };

  const finish = async () => {
    const a = attempt.current;
    if (!a) return;
    a.guide?.stop();
    a.guide = null;
    const zero = a.zero + late();
    const stopped = a.stoppedAt !== null;
    const reached = Math.min(plan.seconds, a.stoppedAt ?? plan.seconds);
    setPhase('saving');
    // o fim da última nota ainda está chegando pelo microfone
    await new Promise((resolve) => setTimeout(resolve, late() * 1000 + 250));
    if (attempt.current !== a) return;
    attempt.current = null;
    const sung = a.heard.map((p) => ({ time: p.time - zero, pitch: p.pitch }));
    const result = evaluate(plan.mine, plan.other, sung, prefs.tolerance, reached);
    if (!result.length) {
      setPhase('idle');
      setMessage('Parou antes do fim da primeira nota: nada foi avaliado nem guardado.');
      return;
    }
    if (result.every((n) => n.verdict === 'nao-cantada')) {
      setPhase('idle');
      setMessage(
        'Não ouvi a sua voz neste trecho. Confira o microfone escolhido e cante mais perto dele. Nada foi guardado.',
      );
      return;
    }
    let takeId: string | null = uuidv7();
    try {
      const rate = player.context().sampleRate;
      const audio = compact(a.recorder.cut(zero - LEAD, zero + reached + TAIL), rate);
      const data = encodeWav(audio.samples, audio.rate);
      const take: VocalTake = {
        id: takeId,
        songId,
        title,
        createdAt: new Date().toISOString(),
        kind: 'own',
        passage: plan.passage,
        lineName,
        seconds: plan.seconds,
        lead: LEAD,
        size: data.byteLength,
        tolerance: prefs.tolerance,
        result,
        ...(stopped ? { partial: true } : {}),
        ...(guide && clips.length ? { guideId: guide.id } : {}),
      };
      const curve = Float32Array.from(sung.flatMap((p) => [p.time, p.pitch ?? NaN])).buffer;
      await saveVocalTake(db, take, { data, curve });
      // pede ao navegador para não apagar as gravações quando faltar espaço
      void navigator.storage?.persist?.().catch(() => false);
    } catch {
      takeId = null;
      if (alive.current)
        setMessage(
          'Não foi possível guardar a gravação. Verifique o espaço livre e apague as que não usa.',
        );
    }
    if (!alive.current) return;
    setOutcome({ plan, result, sung, takeId });
    if (prefs.loop && !stopped && takeId) {
      setPhase('between');
      again.current = setTimeout(() => void latest.current.start(), BREAK_MS);
    } else setPhase('idle');
  };

  const { counting, error } = usePlanPlayer({
    player,
    songId,
    plan,
    volumes: {
      mine: prefs.mineVolume,
      other: prefs.otherVolume,
      backing: prefs.backingVolume,
      click: prefs.clickVolume,
    },
    countIn: true,
    onHalt: () => void finish(),
  });

  const start = async () => {
    // o espaço também "clicaria" no botão em foco
    (document.activeElement as HTMLElement | null)?.blur();
    if (again.current) clearTimeout(again.current);
    setMessage(null);
    setPhase('starting');
    const ctx = player.context();
    // dentro do toque: o celular só libera o som assim
    void ctx.resume();
    if (!(await voice.open()) || !alive.current) {
      if (alive.current) setPhase('idle');
      return;
    }
    const a: Attempt = {
      recorder: new VoiceRecorder(ctx.sampleRate),
      zero: NaN,
      heard: [],
      shown: [],
      stoppedAt: null,
      guide: null,
    };
    player.stop();
    attempt.current = a;
    try {
      await player.play();
    } catch {
      setMessage('O navegador bloqueou o som. Tente de novo.');
    }
    if (attempt.current !== a || !player.isPlaying()) {
      if (attempt.current === a) attempt.current = null;
      if (alive.current) setPhase('idle');
      return;
    }
    a.zero = player.getContextTime(0);
    if (guide && clips.length)
      a.guide = playVoice(ctx, guide.voice, clips, a.zero, prefs.guideVolume);
    setPhase('singing');
  };
  const stop = () => {
    if (again.current) clearTimeout(again.current);
    const a = attempt.current;
    if (a) a.stoppedAt = Math.max(0, heardNow());
    if (phase === 'between') setPhase('idle');
    player.stop();
  };

  const { guideVolume } = prefs;
  useEffect(() => attempt.current?.guide?.setVolume(guideVolume), [guideVolume]);

  const busy = phase !== 'idle';
  const toggle = () => {
    if (phase === 'idle') void start();
    else if (phase === 'singing' || phase === 'between') stop();
  };
  const drawCursor = () => {
    const time = heardNow();
    const tick = Math.max(0, Math.min(timeToTick(plan.map, time), plan.timeline.end - 1));
    const i = barAt(plan.timeline, tick);
    const b = plan.timeline.bars[i]!;
    sheet.current?.setCursor({ measure: plan.passage.bars[i]!.measure, tick: tick - b.start });
    setBar(i);
  };
  const latest = useRef({ start, toggle, drawCursor });
  useEffect(() => {
    latest.current = { start, toggle, drawCursor };
  });

  useEffect(() => {
    if (!startNext.current) return;
    startNext.current = false;
    void latest.current.start();
  }, [plan]);
  useEffect(() => {
    alive.current = true;
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key !== ' ' || e.repeat || /^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY)$/.test(tag)) return;
      e.preventDefault();
      latest.current.toggle();
    };
    window.addEventListener('keydown', key);
    return () => {
      alive.current = false;
      attempt.current?.guide?.stop();
      attempt.current = null;
      if (again.current) clearTimeout(again.current);
      window.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    if (phase !== 'singing') return;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      latest.current.drawCursor();
    };
    loop();
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  const { semitones, octave, line, other } = plan.passage;
  const shown = useMemo(
    () => transposeScore(written, semitones + 12 * octave),
    [written, semitones, octave],
  );
  const parts = [...new Set([line.part, ...(other ? [other.part] : [])])];
  const wrong = outcome?.result.filter((n) => n.verdict !== 'afinada') ?? [];
  const measure = (plan.passage.bars[bar]?.measure ?? 0) + 1;

  return (
    <div className="flex flex-col gap-4">
      {!busy && !outcome && <HeadphoneNotice />}
      {only && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            Repetindo só <strong>{only}</strong>.
          </span>
          <Button disabled={busy} onClick={() => onErrors(null)}>
            Voltar ao trecho inteiro
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {phase === 'singing' || phase === 'between' ? (
          <Button variant="primary" className="min-h-14 px-6 text-base" onClick={stop}>
            <Square className="size-5" aria-hidden />
            Parar
          </Button>
        ) : (
          <Button
            variant="primary"
            className="min-h-14 px-6 text-base"
            disabled={busy}
            onClick={() => void start()}
          >
            <Mic className="size-5" aria-hidden />
            {outcome ? 'Cantar de novo' : 'Cantar'}
          </Button>
        )}
        <strong role="status" className="text-sm">
          {phase === 'starting'
            ? 'Preparando…'
            : phase === 'saving'
              ? 'Avaliando…'
              : phase === 'between'
                ? 'De novo em instantes…'
                : phase === 'singing'
                  ? counting
                    ? 'Contagem…'
                    : `Compasso ${measure}`
                  : ''}
        </strong>
        <Check
          label="Repetir em laço"
          checked={prefs.loop}
          onChange={(loop) => setPrefs({ loop })}
        />
        <Check
          label="Sem ver"
          checked={prefs.blind}
          disabled={phase === 'singing'}
          onChange={(blind) => setPrefs({ blind })}
        />
      </div>
      {prefs.blind && phase === 'idle' && !outcome && (
        <p className="text-sm text-muted">A sua linha só aparece no fim, com o resultado.</p>
      )}
      {(voice.error ?? error ?? message) && (
        <p role="alert" className="text-sm text-danger">
          {voice.error ?? error ?? message}
        </p>
      )}

      {phase === 'singing' ? (
        <PitchRoll
          mine={plan.mine}
          other={plan.other}
          seconds={plan.seconds}
          musicKey={plan.key}
          tolerance={prefs.tolerance}
          live={() => ({
            time: heardNow(),
            sung: prefs.blind ? [] : (attempt.current?.shown ?? []),
          })}
        />
      ) : (
        <PitchRoll
          mine={plan.mine}
          other={plan.other}
          seconds={plan.seconds}
          musicKey={plan.key}
          tolerance={prefs.tolerance}
          result={outcome?.result}
          sung={outcome?.sung}
        />
      )}

      {outcome && (phase === 'idle' || phase === 'between') && (
        <section
          aria-label="Resultado"
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <ResultView result={outcome.result} musicKey={plan.key} />
          <div className="flex flex-wrap gap-2">
            {wrong.length > 0 && (
              <Button
                onClick={() => {
                  if (again.current) clearTimeout(again.current);
                  setPhase('idle');
                  const bars = errorBars(wrong);
                  if (JSON.stringify(bars) === JSON.stringify(plan.passage.bars))
                    return void start();
                  startNext.current = true;
                  onErrors(bars);
                }}
              >
                <RotateCcw className="size-4" aria-hidden />
                Repetir só os compassos com erro
              </Button>
            )}
            {outcome.takeId && (
              <Button onClick={() => onOpenTake(outcome.takeId!)}>
                <Play className="size-4" aria-hidden />
                Ouvir a gravação
              </Button>
            )}
          </div>
        </section>
      )}

      <section
        aria-label="Volumes"
        className="rounded-xl border border-border bg-surface px-4 py-2"
      >
        <Volume
          label="Minha linha"
          value={prefs.mineVolume}
          onChange={(mineVolume) => setPrefs({ mineVolume })}
        />
        {plan.passage.other && (
          <Volume
            label="Outra voz"
            value={prefs.otherVolume}
            onChange={(otherVolume) => setPrefs({ otherVolume })}
          />
        )}
        <Volume
          label="Acompanhamento"
          value={prefs.backingVolume}
          onChange={(backingVolume) => setPrefs({ backingVolume })}
        />
        <Volume
          label="Metrônomo"
          value={prefs.clickVolume}
          onChange={(clickVolume) => setPrefs({ clickVolume })}
        />
        {guide &&
          (clips.length ? (
            <Volume
              label="Voz guia"
              value={guideVolume}
              onChange={(v) => setPrefs({ guideVolume: v })}
            />
          ) : (
            <p className="py-2 text-sm text-muted">
              A voz guia ({guide.name}) não vai tocar: ela é de outro tom, BPM ou trecho. Em
              Preparar dá para voltar aos ajustes dela.
            </p>
          ))}
      </section>

      <div className="rounded-xl border border-border bg-surface px-1 py-2">
        <ScoreSheet ref={sheet} score={shown} parts={parts} />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <ToleranceField prefs={prefs} setPrefs={setPrefs} />
        {!busy && <InputFields prefs={prefs} setPrefs={setPrefs} inputs={voice.inputs} />}
      </div>
    </div>
  );
}
