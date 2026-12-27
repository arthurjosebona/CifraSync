import { getVocalAudio } from '@cifrasync/sync';
import { useEffect, useRef, useState } from 'react';

import { db } from '../../lib/data';
import type { ScorePlayer } from '../../lib/score-player';
import { openVoice, playVoice, type PlayingVoice } from '../../lib/voice-playback';

/** Toca a gravação de uma tentativa; não usa o microfone. */
export function useTakeAudio(player: ScorePlayer) {
  const playing = useRef<PlayingVoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => playing.current?.stop(), []);
  const play = async (takeId: string) => {
    playing.current?.stop();
    playing.current = null;
    setError(null);
    const ctx = player.context();
    void ctx.resume();
    const audio = await getVocalAudio(db, takeId);
    if (!audio) return setError('O áudio desta gravação não está mais neste aparelho.');
    const voice = openVoice(ctx, audio.data, 0);
    playing.current = playVoice(
      ctx,
      voice,
      [{ at: 0, offset: 0, duration: voice.buffer.duration }],
      ctx.currentTime + 0.05,
      1,
      () => (playing.current = null),
    );
  };
  return { play, error };
}
