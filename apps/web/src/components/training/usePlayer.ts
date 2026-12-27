import { useEffect, useState } from 'react';

import { ScorePlayer } from '../../lib/score-player';
import { platform } from '../../platform';

/** Player da tela, com a tela do aparelho acesa enquanto ela estiver aberta. */
export function useTrainingPlayer() {
  const [player] = useState(() => new ScorePlayer());
  useEffect(() => {
    void platform().keepAwake(true);
    return () => {
      player.dispose();
      void platform().keepAwake(false);
    };
  }, [player]);
  return player;
}
