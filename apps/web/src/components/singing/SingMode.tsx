import { barAt, timeToTick, transposeScore, type Score } from '@cifrasync/core';
import { Mic, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { ScorePlayer } from '../../lib/score-player';
import { errorBars, type SingingPlan } from '../../lib/singing';
import type { SetSingingPrefs, SingingPrefs } from '../../lib/singing-prefs';
import { ScoreSheet, type ScoreSheetApi } from '../score/ScoreSheet';
import { Button } from '../ui';
import { Check, HeadphoneNotice, InputFields, ResultView, ToleranceField, Volume } from './parts';
import { PitchRoll } from './PitchRoll';
import { useSinging, type Guide, type Outcome } from './useSinging';

export type { Guide } from './useSinging';

/** Pausa entre uma volta e outra do laço. */
const BREAK_MS = 1800;

export function SingMode({
  songId,
  title,
  written,
  plan,
  lineName,
  only,
  guide,
  player,
  prefs,
  setPrefs,
  onErrors,
  onOpenTake,
}: {
  songId: string;
  title: string;
  written: Score;
  plan: SingingPlan;
  lineName: string;
  /** Compassos com erro sendo repetidos, se for o caso. */
  only: string | null;
  guide: Guide | null;
  player: ScorePlayer;
  prefs: SingingPrefs;
  setPrefs: SetSingingPrefs;
  /** Passa a treinar só estes compassos; null volta ao trecho inteiro. */
  onErrors: (bars: SingingPlan['passage']['bars'] | null) => void;
  onOpenTake: (id: string) => void;
}) {
  const [between, setBetween] = useState(false);
  const [saved, setOutcome] = useState<Outcome | null>(null);
  const outcome = saved?.plan === plan ? saved : null;
  const [bar, setBar] = useState(0);
  const again = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** O trecho novo começa sozinho assim que o player o receber. */
  const startNext = useRef(false);
  const sheet = useRef<ScoreSheetApi>(null);

  const singing = useSinging({
    songId,
    title,
    plan,
    lineName,
    guide,
    player,
    volumes: {
      mine: prefs.mineVolume,
      other: prefs.otherVolume,
      backing: prefs.backingVolume,
      click: prefs.clickVolume,
    },
    guideVolume: prefs.guideVolume,
    tolerance: prefs.tolerance,
    deviceId: prefs.deviceId,
    delay: prefs.delay,
    onOutcome: (o, stopped) => {
      setOutcome(o);
      if (!prefs.loop || stopped || !o.takeId) return;
      setBetween(true);
      again.current = setTimeout(() => void latest.current.start(), BREAK_MS);
    },
  });
  const { counting, voice, heardNow } = singing;
  const phase = between ? 'between' : singing.phase;

  const start = async () => {
    // o espaço também "clicaria" no botão em foco
    (document.activeElement as HTMLElement | null)?.blur();
    if (again.current) clearTimeout(again.current);
    setBetween(false);
    await singing.start();
  };
  const stop = () => {
    if (again.current) clearTimeout(again.current);
    setBetween(false);
    singing.stop();
  };

  const { guideVolume } = prefs;
  const busy = phase !== 'idle';
  const toggle = () => {
    if (phase === 'idle') void start();
    else if (phase === 'singing' || phase === 'between') stop();
  };
  const drawCursor = () => {
    const time = heardNow();
    const tick = Math.max(0, Math.min(timeToTick(plan.map, time), plan.timeline.end - 1));
    const i = barAt(plan.timeline, tick);
    const b = plan.timeline.bars[i]!;
    sheet.current?.setCursor({ measure: plan.passage.bars[i]!.measure, tick: tick - b.start });
    setBar(i);
  };
  const latest = useRef({ start, toggle, drawCursor });
  useEffect(() => {
    latest.current = { start, toggle, drawCursor };
  });

  useEffect(() => {
    if (!startNext.current) return;
    startNext.current = false;
    void latest.current.start();
  }, [plan]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key !== ' ' || e.repeat || /^(INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY)$/.test(tag)) return;
      e.preventDefault();
      latest.current.toggle();
    };
    window.addEventListener('keydown', key);
    return () => {
      if (again.current) clearTimeout(again.current);
      window.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    if (phase !== 'singing') return;
    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      latest.current.drawCursor();
    };
    loop();
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  const { semitones, octave, line, other } = plan.passage;
  const shown = useMemo(
    () => transposeScore(written, semitones + 12 * octave),
    [written, semitones, octave],
  );
  const parts = [...new Set([line.part, ...(other ? [other.part] : [])])];
  const wrong = outcome?.result.filter((n) => n.verdict !== 'afinada') ?? [];
  const measure = (plan.passage.bars[bar]?.measure ?? 0) + 1;

  return (
    <div className="flex flex-col gap-4">
      {!busy && !outcome && <HeadphoneNotice />}
      {only && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span>
            Repetindo só <strong>{only}</strong>.
          </span>
          <Button disabled={busy} onClick={() => onErrors(null)}>
            Voltar ao trecho inteiro
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {phase === 'singing' || phase === 'between' ? (
          <Button variant="primary" className="min-h-14 px-6 text-base" onClick={stop}>
            <Square className="size-5" aria-hidden />
            Parar
          </Button>
        ) : (
          <Button
            variant="primary"
            className="min-h-14 px-6 text-base"
            disabled={busy}
            onClick={() => void start()}
          >
            <Mic className="size-5" aria-hidden />
            {outcome ? 'Cantar de novo' : 'Cantar'}
          </Button>
        )}
        <strong role="status" className="text-sm">
          {phase === 'starting'
            ? 'Preparando…'
            : phase === 'saving'
              ? 'Avaliando…'
              : phase === 'between'
                ? 'De novo em instantes…'
                : phase === 'singing'
                  ? counting
                    ? 'Contagem…'
                    : `Compasso ${measure}`
                  : ''}
        </strong>
        <Check
          label="Repetir em laço"
          checked={prefs.loop}
          onChange={(loop) => setPrefs({ loop })}
        />
        <Check
          label="Sem ver"
          checked={prefs.blind}
          disabled={phase === 'singing'}
          onChange={(blind) => setPrefs({ blind })}
        />
      </div>
      {prefs.blind && phase === 'idle' && !outcome && (
        <p className="text-sm text-muted">A sua linha só aparece no fim, com o resultado.</p>
      )}
      {singing.error && (
        <p role="alert" className="text-sm text-danger">
          {singing.error}
        </p>
      )}

      {phase === 'singing' ? (
        <PitchRoll
          mine={plan.mine}
          other={plan.other}
          seconds={plan.seconds}
          musicKey={plan.key}
          tolerance={prefs.tolerance}
          live={() => ({
            time: heardNow(),
            sung: prefs.blind ? [] : singing.shown(),
          })}
        />
      ) : (
        <PitchRoll
          mine={plan.mine}
          other={plan.other}
          seconds={plan.seconds}
          musicKey={plan.key}
          tolerance={prefs.tolerance}
          result={outcome?.result}
          sung={outcome?.sung}
        />
      )}

      {outcome && (phase === 'idle' || phase === 'between') && (
        <section
          aria-label="Resultado"
          className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
        >
          <ResultView result={outcome.result} musicKey={plan.key} />
          <div className="flex flex-wrap gap-2">
            {wrong.length > 0 && (
              <Button
                onClick={() => {
                  if (again.current) clearTimeout(again.current);
                  setBetween(false);
                  const bars = errorBars(wrong);
                  if (JSON.stringify(bars) === JSON.stringify(plan.passage.bars))
                    return void start();
                  startNext.current = true;
                  onErrors(bars);
                }}
              >
                <RotateCcw className="size-4" aria-hidden />
                Repetir só os compassos com erro
              </Button>
            )}
            {outcome.takeId && (
              <Button onClick={() => onOpenTake(outcome.takeId!)}>
                <Play className="size-4" aria-hidden />
                Ouvir a gravação
              </Button>
            )}
          </div>
        </section>
      )}

      <section
        aria-label="Volumes"
        className="rounded-xl border border-border bg-surface px-4 py-2"
      >
        <Volume
          label="Minha linha"
          value={prefs.mineVolume}
          onChange={(mineVolume) => setPrefs({ mineVolume })}
        />
        {plan.passage.other && (
          <Volume
            label="Outra voz"
            value={prefs.otherVolume}
            onChange={(otherVolume) => setPrefs({ otherVolume })}
          />
        )}
        <Volume
          label="Acompanhamento"
          value={prefs.backingVolume}
          onChange={(backingVolume) => setPrefs({ backingVolume })}
        />
        <Volume
          label="Metrônomo"
          value={prefs.clickVolume}
          onChange={(clickVolume) => setPrefs({ clickVolume })}
        />
        {guide &&
          (singing.guided ? (
            <Volume
              label="Voz guia"
              value={guideVolume}
              onChange={(v) => setPrefs({ guideVolume: v })}
            />
          ) : (
            <p className="py-2 text-sm text-muted">
              A voz guia ({guide.name}) não vai tocar: ela é de outro tom, BPM ou trecho. Em
              Preparar dá para voltar aos ajustes dela.
            </p>
          ))}
      </section>

      <div className="rounded-xl border border-border bg-surface px-1 py-2">
        <ScoreSheet ref={sheet} score={shown} parts={parts} />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <ToleranceField prefs={prefs} setPrefs={setPrefs} />
        {!busy && <InputFields prefs={prefs} setPrefs={setPrefs} inputs={voice.inputs} />}
      </div>
    </div>
  );
}
