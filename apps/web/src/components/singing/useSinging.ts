import { saveVocalTake, uuidv7, type VocalNoteResult, type VocalTake } from '@cifrasync/sync';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { guideClips, type SingingPlan } from '../../lib/singing';
import { evaluate, type SungPoint } from '../../lib/singing-eval';
import { compact, encodeWav, LEAD, TAIL, VoiceRecorder } from '../../lib/voice-audio';
import { playVoice, type PlayingVoice, type Voice } from '../../lib/voice-playback';
import { usePlanPlayer, type PlanVolumes } from './usePlanPlayer';
import { useVoiceInput } from './useVoiceInput';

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

export interface Outcome {
  plan: SingingPlan;
  result: VocalNoteResult[];
  sung: SungPoint[];
  takeId: string | null;
}

/** Canta um trecho: toca, grava, avalia e guarda. As telas decidem o que mostrar. */
export function useSinging({
  songId,
  title,
  plan,
  lineName,
  guide,
  player,
  volumes,
  guideVolume,
  tolerance,
  deviceId,
  delay,
  countIn = true,
  rhythm = true,
  onOutcome,
}: {
  songId: string;
  title: string;
  plan: SingingPlan;
  lineName: string;
  guide: Guide | null;
  player: ScorePlayer;
  volumes: PlanVolumes;
  guideVolume: number;
  tolerance: 30 | 50;
  deviceId: string | null;
  /** Atraso extra do fone, em ms. */
  delay: number;
  countIn?: boolean;
  /** Bateria da música, se ela tiver. */
  rhythm?: boolean;
  onOutcome: (o: Outcome, stopped: boolean) => void;
}) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'singing' | 'saving'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const alive = useRef(true);
  const outcome = useRef(onOutcome);
  useEffect(() => {
    outcome.current = onOutcome;
  });

  const clips = useMemo(() => (guide ? guideClips(guide.plan, plan) : []), [guide, plan]);

  const voice = useVoiceInput({
    context: () => player.context(),
    deviceId,
    onFrame: (f) => {
      const a = attempt.current;
      if (!a || Number.isNaN(a.zero)) return;
      a.heard.push({ time: f.time, pitch: f.pitch });
      a.shown.push({ time: f.time - a.zero - late(), pitch: f.pitch });
    },
    onSamples: (samples, time) => attempt.current?.recorder.push(samples, time),
  });
  /** Da saída do som no app até a voz chegar de volta: saída, entrada e fone. */
  const late = () => player.getOutputDelay() + voice.latency() + delay / 1000;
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
    const result = evaluate(plan.mine, plan.other, sung, tolerance, reached);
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
        tolerance,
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
    setPhase('idle');
    outcome.current({ plan, result, sung, takeId }, stopped);
  };

  const { counting, error, playing } = usePlanPlayer({
    player,
    songId,
    plan,
    volumes,
    countIn,
    rhythm,
    onHalt: () => void finish(),
  });

  const start = async () => {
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
    if (guide && clips.length) a.guide = playVoice(ctx, guide.voice, clips, a.zero, guideVolume);
    setPhase('singing');
  };
  /** Para e avalia o que já foi cantado. */
  const stop = () => {
    const a = attempt.current;
    if (a) a.stoppedAt = Math.max(0, heardNow());
    player.stop();
  };
  /** Para na hora, sem avaliar nem guardar. */
  const cancel = () => {
    attempt.current?.guide?.stop();
    attempt.current = null;
    player.stop();
    setPhase('idle');
  };

  useEffect(() => attempt.current?.guide?.setVolume(guideVolume), [guideVolume]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      attempt.current?.guide?.stop();
      attempt.current = null;
    };
  }, []);

  return {
    phase,
    counting,
    playing,
    error: voice.error ?? error ?? message,
    voice,
    /** A guia toca neste trecho, tom e BPM. */
    guided: clips.length > 0,
    start,
    stop,
    cancel,
    heardNow,
    /** Voz da tentativa em curso, no tempo do trecho. */
    shown: () => attempt.current?.shown ?? [],
  };
}
