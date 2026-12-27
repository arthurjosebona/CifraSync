import { Mic, Pause, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { between, PitchRange, RecentSound } from '../../lib/pitch-view';
import { median } from '../../lib/singing-eval';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import type { VoicePoint } from '../../lib/voice-meter';
import { Button } from '../ui';
import { centsLabel, InputFields, noteName } from './parts';
import { useVoiceInput } from './useVoiceInput';

/** Segundos à vista e guardados para voltar no tempo. */
const VIEW = 12;
const KEEP = 120;
const GUTTER = 40;

/** Visor contínuo: a altura de qualquer som, sem alvo nem fim. Só para quando a pessoa manda. */
export function PitchMonitor({
  context,
  prefs,
  setPrefs,
  onNote,
  compact = false,
}: {
  context: () => AudioContext;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  /** Nota firme ouvida agora (muda poucas vezes por segundo). */
  onNote?: (midi: number | null) => void;
  /** Só a leitura e a linha, sem voltar no tempo nem escolher microfone. */
  compact?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const cents = useRef<HTMLSpanElement>(null);
  const level = useRef<HTMLDivElement>(null);
  const points = useRef<VoicePoint[]>([]);
  const sound = useRef<RecentSound | null>(null);
  const range = useRef(new PitchRange());
  const steady = useRef<number | null>(null);
  /** Instante mostrado na borda direita enquanto congelado. */
  const [frozen, setFrozen] = useState<{ last: number; first: number; at: number } | null>(null);
  const playing = useRef<{ source: AudioBufferSourceNode; from: number; start: number } | null>(
    null,
  );
  const [listening, setListening] = useState(false);

  const voice = useVoiceInput({
    context,
    deviceId: prefs.deviceId,
    onFrame: (p) => {
      points.current.push(p);
      if (points.current.length > KEEP * 120)
        points.current = between(points.current, p.time - KEEP, Infinity);
    },
    onSamples: (samples, time) => {
      sound.current ??= new RecentSound(context().sampleRate, KEEP);
      sound.current.push(samples, time);
    },
  });

  const hush = () => {
    if (playing.current) {
      playing.current.source.onended = null;
      playing.current.source.stop();
      playing.current = null;
    }
    setListening(false);
  };
  const toggle = () => {
    hush();
    setFrozen(null);
    if (voice.active) return voice.close();
    void context().resume();
    void voice.open();
  };
  const freeze = () => {
    hush();
    if (frozen) return setFrozen(null);
    const last = points.current.at(-1)?.time;
    if (last === undefined) return;
    const first = Math.min(last, Math.max(points.current[0]!.time, last - KEEP) + VIEW);
    setFrozen({ last, first, at: last });
  };
  const listen = () => {
    if (listening) return hush();
    if (!frozen || !sound.current) return;
    const ctx = context();
    const data = sound.current.cut(frozen.at - VIEW, frozen.at);
    const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buffer.getChannelData(0).set(data);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      playing.current = null;
      setListening(false);
    };
    playing.current = { source, from: frozen.at - VIEW, start: ctx.currentTime };
    source.start();
    setListening(true);
  };
  useEffect(
    () => () => {
      if (playing.current) {
        playing.current.source.onended = null;
        playing.current.source.stop();
      }
    },
    [],
  );

  const { active } = voice;
  const latest = useRef({ context, onNote });
  useEffect(() => {
    latest.current = { context, onNote };
  });
  useEffect(() => {
    const el = canvas.current!;
    let frame = 0;
    let before = performance.now();
    const paint = (now: number) => {
      frame = requestAnimationFrame(paint);
      const passed = (now - before) / 1000;
      before = now;
      const ctx = latest.current.context();
      const time = frozen
        ? frozen.at
        : active
          ? ctx.currentTime
          : (points.current.at(-1)?.time ?? 0);
      const seen = between(points.current, time - VIEW, time + 0.001);
      range.current.follow(seen, passed);
      const cursor = playing.current
        ? playing.current.from + ctx.currentTime - playing.current.start
        : null;
      draw(el, seen, time, range.current, cursor);

      const at = cursor ?? time;
      const recent = between(points.current, at - 0.25, at + 0.001).flatMap((p) =>
        p.pitch === null ? [] : [p.pitch],
      );
      const pitch = (active || frozen) && recent.length ? median(recent.slice(-9)) : null;
      const midi = pitch === null ? null : Math.round(pitch);
      note.current!.textContent = midi === null ? '–' : noteName(midi);
      cents.current!.textContent =
        midi === null ? '' : centsLabel(Math.round((pitch! - midi) * 100));
      const loud = active && !frozen ? (points.current.at(-1)?.level ?? 0) : 0;
      const db = loud > 0 ? 20 * Math.log10(loud) : -100;
      level.current!.style.transform = `scaleX(${Math.max(0, Math.min(1, (db + 70) / 65))})`;

      // nota firme: 0,4 s em volta da mesma altura
      const held = between(points.current, time - 0.4, time + 0.001).flatMap((p) =>
        p.pitch === null ? [] : [p.pitch],
      );
      if (active && held.length > 25) {
        const middle = median(held);
        const spread = held.filter((p) => Math.abs(p - middle) > 0.6).length;
        const firm = Math.round(middle);
        if (spread < held.length * 0.1 && firm !== steady.current) {
          steady.current = firm;
          latest.current.onNote?.(firm);
        }
      }
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [active, frozen]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-center gap-4 tabular-nums">
        <span
          ref={note}
          data-testid="nota"
          className={`min-w-[2.5ch] text-right font-bold ${compact ? 'text-5xl' : 'text-7xl'}`}
        >
          –
        </span>
        <span ref={cents} className="min-w-[9ch] text-xl text-muted" />
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <div
          ref={level}
          className="h-full origin-left bg-text"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>
      <canvas
        ref={canvas}
        role="img"
        aria-label="Linha da altura do som nos últimos segundos"
        className="block w-full rounded-xl border border-border bg-surface"
        style={{ height: compact ? 200 : 'min(48vh, 420px)' }}
      />
      {frozen && !compact && (
        <label className="flex items-center gap-3 text-sm">
          <span className="shrink-0 text-muted">Voltar no tempo</span>
          <input
            type="range"
            min={frozen.first}
            max={frozen.last}
            step={0.1}
            value={frozen.at}
            disabled={frozen.first >= frozen.last}
            onChange={(e) => {
              hush();
              setFrozen({ ...frozen, at: Number(e.target.value) });
            }}
            className="h-11 min-w-0 flex-1 accent-(--accent)"
          />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={active ? 'secondary' : 'primary'} onClick={toggle}>
          {active ? (
            <Square className="size-4" aria-hidden />
          ) : (
            <Mic className="size-4" aria-hidden />
          )}
          {active ? 'Desligar microfone' : 'Ligar microfone'}
        </Button>
        {active && !compact && (
          <Button aria-pressed={!!frozen} onClick={freeze}>
            {frozen ? (
              <Play className="size-4" aria-hidden />
            ) : (
              <Pause className="size-4" aria-hidden />
            )}
            {frozen ? 'Voltar ao vivo' : 'Congelar'}
          </Button>
        )}
        {frozen && !compact && (
          <Button onClick={listen}>
            {listening ? (
              <Square className="size-4" aria-hidden />
            ) : (
              <Play className="size-4" aria-hidden />
            )}
            {listening ? 'Parar' : 'Ouvir este trecho'}
          </Button>
        )}
      </div>
      {voice.error && (
        <p role="alert" className="text-sm text-danger">
          {voice.error}
        </p>
      )}
      {!compact && voice.inputs.length > 1 && (
        <div className="flex flex-wrap gap-3">
          <InputFields prefs={prefs} setPrefs={setPrefs} inputs={voice.inputs} />
        </div>
      )}
    </div>
  );
}

function draw(
  el: HTMLCanvasElement,
  points: readonly VoicePoint[],
  time: number,
  { low, high }: PitchRange,
  cursor: number | null,
) {
  const w = el.clientWidth;
  const h = el.clientHeight;
  const g = el.getContext('2d');
  if (!g || !w) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (el.width !== Math.round(w * ratio)) el.width = Math.round(w * ratio);
  if (el.height !== Math.round(h * ratio)) el.height = Math.round(h * ratio);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);
  const css = getComputedStyle(el);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const x = (t: number) => w - ((time - t) / VIEW) * (w - GUTTER);
  const step = h / (high - low);
  const y = (midi: number) => h - (midi - low) * step;

  g.font = '11px Inter, system-ui, sans-serif';
  g.textBaseline = 'middle';
  for (let m = Math.ceil(low); m <= high; m++) {
    const sharp = [1, 3, 6, 8, 10].includes(m % 12);
    if (sharp) {
      g.fillStyle = color('--surface-2');
      g.fillRect(GUTTER, y(m + 0.5), w - GUTTER, step);
    }
    g.fillStyle = color(m % 12 ? '--border' : '--muted');
    g.fillRect(GUTTER, y(m), w - GUTTER, 1);
    if (step >= 12 || !sharp) {
      g.fillStyle = color(m % 12 ? '--muted' : '--text');
      g.fillText(noteName(m), 6, y(m));
    }
  }

  g.save();
  g.beginPath();
  g.rect(GUTTER, 0, w - GUTTER, h);
  g.clip();
  g.strokeStyle = color('--sing-line');
  g.lineWidth = 3;
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  let last: number | null = null;
  for (const p of points) {
    if (p.pitch !== null) {
      // vão e salto de nota não viram risco
      if (last !== null && Math.abs(last - p.pitch) < 3) g.lineTo(x(p.time), y(p.pitch));
      else {
        g.moveTo(x(p.time), y(p.pitch));
        g.lineTo(x(p.time) + 0.5, y(p.pitch));
      }
    }
    last = p.pitch;
  }
  g.stroke();
  if (cursor !== null) {
    g.fillStyle = color('--accent');
    g.fillRect(x(cursor), 0, 2, h);
  }
  g.restore();
}
