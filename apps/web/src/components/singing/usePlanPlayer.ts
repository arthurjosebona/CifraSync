import type { ScorePart } from '@cifrasync/core';
import { useEffect, useRef, useState } from 'react';

import { useMyId } from '../../lib/groups';
import { useSongRhythm } from '../../lib/rhythm';
import type { ScorePlayer } from '../../lib/score-player';
import { useScorePrefs } from '../../lib/score-prefs';
import { MY_PART, OTHER_PART, type SingingPlan } from '../../lib/singing';
import { useScoreSounds } from '../../lib/soundfont';

const NO_PARTS: ScorePart[] = [];

export interface PlanVolumes {
  mine: number;
  other: number;
  backing: number;
  click: number;
}

/** Deixa o player pronto com o trecho: linhas, acompanhamento, sons e volumes. */
export function usePlanPlayer({
  player,
  songId,
  plan,
  volumes,
  countIn,
  rhythm = true,
  onHalt,
}: {
  player: ScorePlayer;
  songId: string;
  plan: SingingPlan | null;
  volumes: PlanVolumes;
  countIn: boolean;
  /** Bateria da música, se ela tiver. */
  rhythm?: boolean;
  /** Parou: chegou ao fim ou alguém mandou parar. */
  onHalt: () => void;
}) {
  const myId = useMyId();
  const [scorePrefs] = useScorePrefs();
  const [state, setState] = useState({ playing: false, counting: false });
  const [error, setError] = useState<string | null>(null);
  const halted = useRef(onHalt);
  useEffect(() => {
    halted.current = onHalt;
  });

  useEffect(() => {
    player.listen((s) => {
      setState(s);
      if (!s.playing) halted.current();
    }, setError);
    return () => {
      player.listen(() => undefined);
      player.stop();
    };
  }, [player]);

  useScoreSounds(player, plan?.parts ?? NO_PARTS);
  useEffect(() => {
    if (!plan) return;
    player.stop();
    player.setPlayback(null);
    player.setRate(1);
    player.setScore(plan.timeline, plan.map, plan.instruments);
    player.stop();
  }, [player, plan]);

  const { mine, other, backing, click } = volumes;
  useEffect(() => {
    const parts = Object.fromEntries((plan?.parts ?? []).map((p) => [p.id, backing]));
    player.setVolumes({
      parts: { ...parts, [MY_PART]: mine, [OTHER_PART]: other },
      click,
      audio: 0,
    });
  }, [player, plan, mine, other, backing, click]);
  useEffect(() => player.setCountIn(countIn ? 1 : 0), [player, countIn]);

  useSongRhythm({
    songId,
    myId,
    score: plan?.score ?? null,
    timeline: plan?.timeline ?? null,
    player,
    playing: state.playing,
    enabled: rhythm && !!plan,
    prefs: { backing: true, backingVolume: backing, backingFont: scorePrefs.backingFont },
  });

  return { ...state, error };
}
