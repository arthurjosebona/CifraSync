import {
  getTrainingProfile,
  listTrainingRecords,
  listTrainingSessions,
  type TrainingSession,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';

import { db, useSongs } from '../../lib/data';
import { trainingScores, type Item } from '../../lib/training/content';
import { dayOf } from '../../lib/training/days';
import { homeOf, stage0, voiceBlocked, voiceOf, type History } from '../../lib/training/engine';

/** O dia de hoje; vira sozinho quando a pessoa volta ao app no dia seguinte. */
export function useToday() {
  const [today, setToday] = useState(() => dayOf(new Date()));
  useEffect(() => {
    const check = () => setToday(dayOf(new Date()));
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, []);
  return today;
}

/**
 * Sessão de hoje ou a que atravessou a meia-noite e ainda está aberta. Com uma em cada aparelho,
 * vale a que manda descansar: dor sentida no celular também para o treino no computador.
 */
export function currentSession(sessions: readonly TrainingSession[], today: string) {
  const open = sessions.filter(
    (s) =>
      s.day === today || (!s.endedAt && Date.now() - Date.parse(s.startedAt) < 3 * 60 * 60 * 1000),
  );
  return open.findLast((s) => voiceBlocked(s)) ?? open.at(-1);
}

/** Tudo o que o treino precisa do aparelho; `undefined` enquanto carrega. */
export function useTraining() {
  const today = useToday();
  const songs = useSongs();
  const data = useLiveQuery(async () => {
    const [profile, records, sessions] = await Promise.all([
      getTrainingProfile(db),
      listTrainingRecords(db),
      listTrainingSessions(db),
    ]);
    return { profile, records, sessions };
  }, []);
  const scores = useMemo(() => trainingScores(songs ?? []), [songs]);
  return useMemo(() => {
    if (!data || !songs) return undefined;
    const { profile, records, sessions } = data;
    const session = currentSession(sessions, today);
    const day = session?.day ?? today;
    const history: History | null = profile
      ? { profile, records, sessions: sessions.filter((s) => s.day < day) }
      : null;
    const voice = voiceOf(records);
    return {
      today: day,
      profile,
      records,
      /** Todas, inclusive a de hoje. */
      sessions,
      session,
      /** Só os dias anteriores: é o que o motor usa. */
      history,
      ready: !!history && stage0(history).ready,
      voice,
      home: profile ? homeOf(profile, voice) : 0,
      scores,
      available: (item: Item) => !!scores(item.partitura),
    };
  }, [data, songs, today, scores]);
}
export type Training = NonNullable<ReturnType<typeof useTraining>>;
