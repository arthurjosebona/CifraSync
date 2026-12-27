import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { PitchMonitor } from '../components/singing/PitchMonitor';
import { ScorePlayer } from '../lib/score-player';
import { useSingingPrefs } from '../lib/singing-prefs';
import { platform } from '../platform';

/** Visor contínuo: nota e afinação de qualquer som. */
export default function CantoVisor() {
  const [player] = useState(() => new ScorePlayer());
  const [prefs, setPrefs] = useSingingPrefs();
  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => {
    void platform().keepAwake(true);
    return () => void platform().keepAwake(false);
  }, []);
  return (
    <Page
      title="Visor de afinação"
      actions={
        <Link to="/canto" className="text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <PitchMonitor context={() => player.context()} prefs={prefs} setPrefs={setPrefs} />
      <p className="mt-4 text-sm text-muted">
        Mostra a altura da voz, do assobio ou de um instrumento, uma nota por vez. Não grava nada.
      </p>
    </Page>
  );
}
