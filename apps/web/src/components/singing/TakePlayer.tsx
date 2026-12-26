import type { Score } from '@cifrasync/core';
import { getVocalAudio, type VocalTake } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { buildPlan, guideClips } from '../../lib/singing';
import type { SungPoint } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { openVoice, playVoice, type PlayingVoice } from '../../lib/voice-playback';
import { Button } from '../ui';
import { Check, ResultView, Volume } from './parts';
import { PitchRoll } from './PitchRoll';
import { usePlanPlayer } from './usePlanPlayer';

const NO_SUNG: SungPoint[] = [];

/** Ouve uma gravação: sozinha ou com a outra voz e o acompanhamento, no tempo certo. */
export function TakePlayer({
  take,
  guide,
  written,
  player,
  prefs,
  setPrefs,
}: {
  take: VocalTake;
  /** Voz que servia de guia, se ainda está no aparelho. */
  guide: VocalTake | null;
  written: Score;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
}) {
  const guideId = guide?.id;
  const audio = useLiveQuery(
    async () => ({
      voice: await getVocalAudio(db, take.id),
      guide: guideId ? await getVocalAudio(db, guideId) : undefined,
    }),
    [take.id, guideId],
  );
  const plan = useMemo(() => {
    const p = buildPlan(written, take.passage);
    // a partitura mudou depois da gravação: não dá mais para tocar junto
    return p && Math.abs(p.seconds - take.seconds) < 0.05 ? p : null;
  }, [written, take]);
  const sung = useMemo(() => {
    if (!audio?.voice?.curve) return NO_SUNG;
    const c = new Float32Array(audio.voice.curve);
    return Array.from({ length: c.length >> 1 }, (_, i) => ({
      time: c[i * 2]!,
      pitch: c[i * 2 + 1]!,
    }));
  }, [audio]);
  const [alone, setAlone] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const voices = useRef<{ mine: PlayingVoice; guide: PlayingVoice | null } | null>(null);
  const zero = useRef(0);
  const turn = useRef(0);

  const halt = () => {
    voices.current?.mine.stop();
    voices.current?.guide?.stop();
    voices.current = null;
    setPlaying(false);
  };
  const { error } = usePlanPlayer({
    player,
    songId: take.songId,
    plan,
    volumes: {
      mine: alone ? 0 : prefs.mineVolume,
      other: alone ? 0 : prefs.otherVolume,
      backing: alone ? 0 : prefs.backingVolume,
      click: alone ? 0 : prefs.clickVolume,
    },
    countIn: false,
    onHalt: halt,
  });

  const { voiceVolume } = prefs;
  const guideVolume = alone ? 0 : prefs.guideVolume;
  useEffect(() => {
    voices.current?.mine.setVolume(voiceVolume);
    voices.current?.guide?.setVolume(guideVolume);
  }, [voiceVolume, guideVolume]);
  useEffect(
    () => () => {
      turn.current++;
      voices.current?.mine.stop();
      voices.current?.guide?.stop();
      voices.current = null;
    },
    [],
  );

  const stop = () => {
    turn.current++;
    player.stop();
    halt();
  };
  const play = async () => {
    if (!audio?.voice) return;
    const id = ++turn.current;
    setMessage(null);
    const ctx = player.context();
    void ctx.resume();
    try {
      const mine = openVoice(ctx, audio.voice.data, take.lead);
      const whole = [{ at: 0, offset: 0, duration: take.seconds }];
      setPlaying(true);
      if (!plan) {
        await ctx.resume();
        if (id !== turn.current) return;
        zero.current = ctx.currentTime + 0.05 + take.lead;
        const voice = playVoice(ctx, mine, whole, zero.current, voiceVolume, halt);
        voices.current = { mine: voice, guide: null };
        return;
      }
      const other = guide && audio.guide ? openVoice(ctx, audio.guide.data, guide.lead) : null;
      const guidePlan = other && buildPlan(written, guide!.passage);
      const clips = guidePlan ? guideClips(guidePlan, plan) : [];
      player.stop();
      await player.play();
      if (id !== turn.current) return;
      if (!player.isPlaying()) return setPlaying(false);
      zero.current = player.getContextTime(0);
      voices.current = {
        mine: playVoice(ctx, mine, whole, zero.current, voiceVolume),
        guide:
          other && clips.length ? playVoice(ctx, other, clips, zero.current, guideVolume) : null,
      };
    } catch {
      stop();
      setMessage('Não foi possível tocar esta gravação.');
    }
  };

  return (
    <div className="flex flex-col gap-3 border-t border-border p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!audio?.voice}
          onClick={() => (playing ? stop() : void play())}
        >
          {playing ? (
            <Square className="size-4" aria-hidden />
          ) : (
            <Play className="size-4" aria-hidden />
          )}
          {playing ? 'Parar' : 'Ouvir'}
        </Button>
        {plan && <Check label="Só a voz gravada" checked={alone} onChange={setAlone} />}
      </div>
      {!plan && (
        <p className="text-sm text-muted">
          A partitura mudou depois desta gravação: dá para ouvir só a voz.
        </p>
      )}
      {audio && !audio.voice && (
        <p className="text-sm text-danger">O áudio desta gravação não está mais no aparelho.</p>
      )}
      {(message ?? error) && (
        <p role="alert" className="text-sm text-danger">
          {message ?? error}
        </p>
      )}
      <div>
        <Volume
          label={take.kind === 'own' ? 'Minha voz' : 'Voz gravada'}
          value={voiceVolume}
          onChange={(v) => setPrefs({ voiceVolume: v })}
        />
        {plan && !alone && (
          <>
            {guide && (
              <Volume
                label="Voz guia"
                value={prefs.guideVolume}
                onChange={(v) => setPrefs({ guideVolume: v })}
              />
            )}
            <Volume
              label="Linha cantada"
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
          </>
        )}
      </div>
      {plan && (
        <PitchRoll
          mine={plan.mine}
          other={plan.other}
          seconds={plan.seconds}
          musicKey={plan.key}
          tolerance={take.tolerance ?? 50}
          result={take.result}
          sung={sung}
          live={
            playing
              ? () => ({
                  // antes do play responder, fica parado no começo
                  time: voices.current
                    ? player.context().currentTime - zero.current - player.getOutputDelay()
                    : 0,
                  sung,
                })
              : undefined
          }
        />
      )}
      {take.result && <ResultView result={take.result} musicKey={plan?.key ?? 'C'} />}
    </div>
  );
}
