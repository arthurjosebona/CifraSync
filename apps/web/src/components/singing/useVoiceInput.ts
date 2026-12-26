import { useCallback, useEffect, useRef, useState } from 'react';

import {
  listInputs,
  microphoneError,
  openMicrophone,
  type HeardFrame,
  type Microphone,
} from '../../lib/microphone';
import { VoiceGate } from '../../lib/singing-eval';

export interface VoiceFrame extends HeardFrame {
  /** Altura da voz, já sem o ruído de fundo. */
  pitch: number | null;
}

/** Microfone para o canto: abre quando pedido e fecha ao sair. Não usa a afinação do instrumento. */
export function useVoiceInput({
  context,
  deviceId,
  onFrame,
  onSamples,
}: {
  context: () => AudioContext;
  deviceId: string | null;
  onFrame: (f: VoiceFrame) => void;
  onSamples?: (samples: Float32Array, time: number) => void;
}) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputs, setInputs] = useState<{ id: string; label: string }[]>([]);
  const mic = useRef<Microphone | null>(null);
  /** Muda a cada abertura ou fechamento, para descartar a que ficou para trás. */
  const turn = useRef(0);
  const latest = useRef({ context, onFrame, onSamples });
  useEffect(() => {
    latest.current = { context, onFrame, onSamples };
  });

  const close = useCallback(() => {
    turn.current++;
    mic.current?.close();
    mic.current = null;
    setActive(false);
  }, []);

  const open = useCallback(async (): Promise<boolean> => {
    if (mic.current) return true;
    const id = ++turn.current;
    const gate = new VoiceGate();
    setError(null);
    try {
      const opened = await openMicrophone(
        latest.current.context(),
        deviceId,
        (f) => latest.current.onFrame({ ...f, pitch: gate.push(f) }),
        () => {
          close();
          setError('O microfone foi desconectado.');
        },
        (samples, time) => latest.current.onSamples?.(samples, time),
      );
      if (id !== turn.current) {
        opened.close();
        return false;
      }
      mic.current = opened;
      setActive(true);
      listInputs().then(setInputs, () => undefined);
      return true;
    } catch (e) {
      if (id === turn.current)
        setError(
          e instanceof DOMException && e.name === 'NotSupportedError'
            ? 'Este aparelho ou navegador não permite usar o microfone aqui.'
            : microphoneError(e),
        );
      return false;
    }
  }, [deviceId, close]);

  // trocar a entrada ou sair da tela fecha a que estava aberta
  useEffect(
    () => () => {
      turn.current++;
      mic.current?.close();
      mic.current = null;
      setActive(false);
    },
    [deviceId],
  );

  /** Atraso da entrada informado pelo aparelho, em segundos. */
  const latency = useCallback(() => mic.current?.latency ?? 0, []);
  return { active, error, inputs, open, close, latency };
}
