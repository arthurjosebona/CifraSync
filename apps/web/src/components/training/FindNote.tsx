import { Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { ScorePlayer } from '../../lib/score-player';
import { HoldTracker } from '../../lib/singing-eval';
import type { SingingPrefs } from '../../lib/singing-prefs';
import { noteName } from '../singing/parts';
import { useVoiceInput } from '../singing/useVoiceInput';
import { Button } from '../ui';
import { Card } from './ui';

const HOLD = 0.8;
const EXAMPLE = 1.2;

/**
 * Achar a nota: parte da nota que a pessoa cantou e caminha por semitons até a certa. É o único
 * momento do treino com a altura ao vivo.
 */
export function FindNote({
  from,
  to,
  player,
  prefs,
  onDone,
}: {
  from: number;
  to: number;
  player: ScorePlayer;
  prefs: SingingPrefs;
  onDone: () => void;
}) {
  const [note, setNote] = useState(from);
  const [found, setFound] = useState(false);
  const [cents, setCents] = useState<number | null>(null);
  const tracker = useRef<HoldTracker | null>(null);
  const deaf = useRef(Infinity);
  const shownAt = useRef(0);
  const voice = useVoiceInput({
    context: () => player.context(),
    deviceId: prefs.deviceId,
    onFrame: (f) => {
      const t = tracker.current;
      if (!t || f.time < deaf.current) return;
      const s = t.push(f.time, f.pitch);
      if (Math.abs(f.time - shownAt.current) > 0.08) {
        shownAt.current = f.time;
        setCents(s.cents);
      }
      if (s.progress < 1) return;
      tracker.current = null;
      if (note === to) setFound(true);
      else setNote(note + Math.sign(to - note));
    },
  });
  const present = async (midi: number) => {
    tracker.current = null;
    setCents(null);
    void player.context().resume();
    if (!(await voice.open())) return;
    await player.preview([midi], 'piano', undefined, EXAMPLE / 1.5);
    deaf.current =
      player.context().currentTime + EXAMPLE + 0.25 + voice.latency() + prefs.delay / 1000;
    tracker.current = new HoldTracker(midi, 50, HOLD);
  };
  const latest = useRef(present);
  useEffect(() => {
    latest.current = present;
  });
  useEffect(() => {
    const t = setTimeout(() => void latest.current(note), 300);
    return () => clearTimeout(t);
  }, [note]);

  return (
    <Card title="Achar a nota">
      <p className="text-muted">
        {found
          ? 'Achou. Guarde esse som e volte ao exercício.'
          : note === from && from !== to
            ? 'Esta é a nota que você cantou. Repita e segure.'
            : `Agora ${note === to ? 'a nota certa' : 'um semitom adiante'}. Ouça e segure.`}
      </p>
      <p className="text-center text-7xl font-bold" role="status">
        {noteName(note)}
      </p>
      {!found && (
        <div aria-hidden className="relative h-4 rounded-full bg-surface-2">
          <span className="absolute left-1/2 h-4 w-0.5 bg-text" />
          {cents !== null && (
            <span
              className="absolute top-0 size-4 -translate-x-1/2 rounded-full"
              style={{
                left: `${50 + Math.max(-48, Math.min(48, cents / 4))}%`,
                background: Math.abs(cents) <= 50 ? 'var(--sing-ok)' : 'var(--sing-near)',
              }}
            />
          )}
        </div>
      )}
      {voice.error && (
        <p role="alert" className="text-sm text-danger">
          {voice.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!found && (
          <Button className="min-h-14" onClick={() => void present(note)}>
            <Volume2 className="size-5" aria-hidden />
            Ouvir de novo
          </Button>
        )}
        <Button variant={found ? 'primary' : 'ghost'} className="min-h-14" onClick={onDone}>
          Voltar ao exercício
        </Button>
      </div>
    </Card>
  );
}
