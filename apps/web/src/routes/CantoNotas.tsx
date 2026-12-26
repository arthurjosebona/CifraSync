import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { Page } from '../components/Page';
import { NoteTrainer } from '../components/singing/NoteTrainer';
import { ScorePlayer } from '../lib/score-player';
import { useSingingPrefs } from '../lib/singing-prefs';

/** Acertar notas soltas, sem partitura. */
export default function CantoNotas() {
  const [player] = useState(() => new ScorePlayer());
  const [prefs, setPrefs] = useSingingPrefs();
  useEffect(() => () => player.dispose(), [player]);
  return (
    <Page
      title="Acertar a nota"
      actions={
        <Link to="/canto" className="text-sm text-accent underline">
          Voltar ao Canto
        </Link>
      }
    >
      <NoteTrainer
        notes={null}
        musicKey="C"
        player={player}
        instrument="piano"
        prefs={prefs}
        setPrefs={setPrefs}
      />
    </Page>
  );
}
