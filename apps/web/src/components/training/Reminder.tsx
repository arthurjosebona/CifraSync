import { getTrainingProfile, listTrainingSessions } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { db } from '../../lib/data';
import { reminderTimes, setReminder, useReminder } from '../../lib/training/reminder';
import { initPlatform, platform } from '../../platform';
import { Button, Field, Input } from '../ui';
import { Card } from './ui';
import { currentSession, useToday } from './useTraining';

/** Mantém os lembretes em dia: muda com os dias de treino, a hora e o que já foi feito hoje. */
export function ReminderScheduler() {
  const prefs = useReminder();
  const today = useToday();
  const navigate = useNavigate();
  const data = useLiveQuery(async () => {
    const [profile, sessions] = await Promise.all([
      getTrainingProfile(db),
      listTrainingSessions(db),
    ]);
    const session = currentSession(sessions, today);
    return { days: (profile?.days ?? []).join(), skip: !!(session?.endedAt ?? session?.painAt) };
  }, [today]);
  const days = data?.days;
  const skip = data?.skip;
  useEffect(() => {
    if (days === undefined || skip === undefined) return;
    const list = days ? days.split(',').map(Number) : [];
    void initPlatform().then((p) =>
      p.reminders?.schedule(reminderTimes(prefs, list, new Date(), skip), () => navigate('/canto')),
    );
  }, [prefs, days, skip, today, navigate]);
  return null;
}

export function ReminderCard({ days }: { days: readonly number[] }) {
  const prefs = useReminder();
  const [denied, setDenied] = useState(false);
  const { reminders } = platform();
  if (!reminders)
    return (
      <Card title="Lembrete">
        <p className="text-sm text-muted">
          Este aparelho não mostra lembretes do app. No Android, eles funcionam com o app fechado.
        </p>
      </Card>
    );
  return (
    <Card title="Lembrete">
      <p className="text-sm text-muted">
        {reminders.background
          ? 'Uma notificação nos seus dias de treino, mesmo com o app fechado. Não aparece se você já treinou.'
          : 'No navegador, o lembrete só aparece com o CifraSync aberto. No app do Android, aparece mesmo fechado.'}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Button
          aria-pressed={prefs.on}
          variant={prefs.on ? 'primary' : 'secondary'}
          onClick={async () => {
            if (prefs.on) return setReminder({ on: false });
            const allowed = await reminders.allow();
            setDenied(!allowed);
            if (allowed) setReminder({ on: true });
          }}
        >
          {prefs.on ? 'Ligado' : 'Ligar lembrete'}
        </Button>
        <Field label="Hora">
          <Input
            type="time"
            value={prefs.time}
            onChange={(e) => e.target.value && setReminder({ time: e.target.value })}
          />
        </Field>
      </div>
      {prefs.on && !days.length && <p className="text-sm">Escolha os dias de treino em Rotina.</p>}
      {denied && (
        <p role="alert" className="text-sm text-danger">
          As notificações estão bloqueadas. Libere nas configurações do aparelho ou do navegador.
        </p>
      )}
    </Card>
  );
}
