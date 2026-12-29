import { saveTrainingProfile, type TrainingProfile } from '@cifrasync/sync';

import { db } from '../../lib/data';
import { CONTENT, type Content } from '../../lib/training/content';
import { Button } from '../ui';

export type GeneralTopic = keyof Content['dicas']['gerais'];

/** Dicas gerais no momento em que fazem sentido. Aparecem uma vez; depois, ficam na ajuda. */
export function GeneralTip({
  topic,
  title,
  profile,
}: {
  topic: GeneralTopic;
  title: string;
  profile: TrainingProfile | undefined;
}) {
  const seen = profile?.seenTips ?? [];
  if (!profile || seen.includes(topic)) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm">
      <strong>{title}</strong>
      <ul className="flex list-disc flex-col gap-1 pl-5">
        {CONTENT.dicas.gerais[topic].map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <Button
        className="self-start"
        onClick={() => void saveTrainingProfile(db, { seenTips: [...seen, topic] })}
      >
        Entendi
      </Button>
    </div>
  );
}
