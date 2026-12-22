import {
  barAt,
  bpmTimeMap,
  buildTimeline,
  formatKey,
  parseKey,
  parseScore,
  stringifyScore,
  syncedTimeMap,
  syncScale,
  transposeScore,
  type SyncPoint,
} from '@cifrasync/core';
import { deletePlayback, getPlayback, savePlayback, saveSong } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  AudioLines,
  Music2,
  Pause,
  Pencil,
  Play,
  SkipBack,
  SlidersHorizontal,
  Timer,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import { ScoreSheet, type ScoreSheetApi } from '../components/score/ScoreSheet';
import { Button, IconButton, Select } from '../components/ui';
import { db, useSong } from '../lib/data';
import { useMyId } from '../lib/groups';
import { keyLabel } from '../lib/music';
import { ScorePlayer } from '../lib/score-player';
import { useScorePrefs } from '../lib/score-prefs';
import { platform } from '../platform';

const AUDIO_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
};

const NO_POINTS: SyncPoint[] = [];

function Toggle({
  on,
  label,
  onClick,
  children,
}: {
  on: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg transition ${on ? 'bg-accent text-accent-contrast' : 'text-muted hover:bg-surface-2'}`}
    >
      {children}
    </button>
  );
}

function Volume({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-28 shrink-0 truncate text-muted">{label}</span>
      <input
        type="range"
        min={0}
        max={1.5}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 min-w-0 flex-1 accent-(--accent)"
      />
    </label>
  );
}

export default function Partitura() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { semitones?: number } | null };
  const song = useSong(id);
  const myId = useMyId();
  const audio = useLiveQuery(async () => (id ? ((await getPlayback(db, id)) ?? null) : null), [id]);
  const isMine = !!song && (!myId || song.ownerId === myId);

  const [prefs, setPrefs] = useScorePrefs();
  const [player] = useState(() => new ScorePlayer());
  const [playing, setPlaying] = useState({ playing: false, counting: false });
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<'mix' | 'playback' | null>(null);
  const [rate, setRate] = useState(1);
  const [bpmNow, setBpmNow] = useState<number | null>(null);
  const [semitonesNow, setSemitones] = useState<number | null>(state?.semitones ?? null);
  const [usePlaybackAudio, setUsePlaybackAudio] = useState(true);
  const [muted, setMuted] = useState<Record<string, boolean>>({});
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [bar, setBar] = useState(0);
  const [intro, setIntro] = useState(0);
  /** Modo de sincronizar: pontos já marcados e o próximo compasso a marcar (a partir de 1). */
  const [sync, setSync] = useState<{ points: SyncPoint[]; next: number } | null>(null);
  const sheet = useRef<ScoreSheetApi>(null);

  // ------------------------------------------------------------ partitura e tempo
  const scoreText = song?.score;
  const written = useMemo(() => (scoreText ? parseScore(scoreText).score : null), [scoreText]);
  const semitones = semitonesNow ?? song?.transpose ?? 0;
  const score = useMemo(
    () => (written ? transposeScore(written, semitones) : null),
    [written, semitones],
  );
  const timeline = useMemo(() => (score ? buildTimeline(score) : null), [score]);
  const savedBpm = song?.bpm ?? written?.bpm ?? 90;
  const bpm = bpmNow ?? savedBpm;

  const withAudio = !!audio && usePlaybackAudio;
  const sharedPoints = written?.playback?.points;
  const points = (isMine ? sharedPoints : (audio?.sync ?? sharedPoints)) ?? NO_POINTS;
  const nominal = useMemo(
    () => (score && timeline ? bpmTimeMap(score, timeline, bpm) : null),
    [score, timeline, bpm],
  );
  const map = useMemo(
    () => (nominal && timeline && withAudio ? syncedTimeMap(nominal, timeline, points) : nominal),
    [nominal, timeline, withAudio, points],
  );
  const audioBpm =
    withAudio && nominal && timeline && points.length > 1
      ? bpm / syncScale(nominal, timeline, points)
      : null;
  const shownBpm = (audioBpm ?? bpm) * rate;

  // ------------------------------------------------------------ player
  useEffect(() => {
    player.listen(setPlaying, setError);
    return () => player.dispose();
  }, [player]);
  const bytes = audio?.data;
  const audioType = audio?.type;
  useEffect(() => {
    player.setPlayback(withAudio && bytes ? new Blob([bytes], { type: audioType }) : null);
  }, [player, withAudio, bytes, audioType]);
  useEffect(() => {
    if (timeline && map && score)
      player.setScore(
        timeline,
        map,
        Object.fromEntries(score.parts.map((p) => [p.id, p.instrument])),
      );
  }, [player, timeline, map, score, withAudio, bytes]);
  useEffect(() => {
    player.setRate(sync ? 1 : rate);
    player.setCountIn(prefs.countIn && !sync);
    const guide = prefs.guide && !sync ? prefs.guideVolume : 0;
    player.setVolumes({
      parts: Object.fromEntries((written?.parts ?? []).map((p) => [p.id, muted[p.id] ? 0 : guide])),
      click: prefs.metronome && !sync ? prefs.clickVolume : 0,
      audio: prefs.playbackVolume,
    });
  }, [player, prefs, rate, sync, muted, written]);

  useEffect(() => {
    void platform().keepAwake(true);
    return () => void platform().keepAwake(false);
  }, []);

  // cursor a cada quadro, lendo a posição que se ouve
  const syncNext = sync?.next;
  useEffect(() => {
    if (!timeline) return;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (syncNext !== undefined) {
        const target = timeline.bars[syncNext - 1];
        sheet.current?.setCursor(target ? { measure: target.measure, tick: 0 } : null);
        return;
      }
      const tick = Math.min(player.getTick(), timeline.end - 1);
      const i = barAt(timeline, Math.max(0, tick));
      const b = timeline.bars[i];
      if (b) sheet.current?.setCursor({ measure: b.measure, tick: Math.max(0, tick - b.start) });
      setBar(i);
      setIntro(player.isPlaying() ? Math.ceil(player.getIntroRemaining() - 0.05) : 0);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [player, timeline, syncNext]);

  const toggle = () => {
    setError(null);
    if (player.isPlaying()) player.pause();
    else void player.play();
  };
  const goToBar = (i: number) => {
    const target = timeline?.bars[Math.max(0, Math.min(i, timeline.bars.length - 1))];
    if (target) player.seekTick(target.start);
  };

  // ------------------------------------------------------------ playback e sincronia
  const savePoints = async (next: SyncPoint[]) => {
    if (!written || !song) return;
    const rounded = next.map((p) => ({ bar: p.bar, time: Math.round(p.time * 1000) / 1000 }));
    if (isMine) {
      await saveSong(db, {
        id: song.id,
        score: stringifyScore({
          ...written,
          playback: { points: rounded, ...(audio ? { file: audio.name } : {}) },
        }),
      });
    } else if (audio) {
      await savePlayback(db, { ...audio, sync: rounded });
    }
  };

  const chooseAudio = async () => {
    if (!song) return;
    const file = await platform().openFile(Object.keys(AUDIO_TYPES).map((e) => `.${e}`));
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const type = file.type || AUDIO_TYPES[ext];
    if (!type?.startsWith('audio/')) {
      setError('Escolha um arquivo de áudio (mp3, m4a, ogg, wav ou flac).');
      return;
    }
    try {
      await savePlayback(db, {
        songId: song.id,
        name: file.name,
        type,
        // copia o conteúdo: no Android a referência ao arquivo original pode expirar
        data: await file.arrayBuffer(),
      });
      setUsePlaybackAudio(true);
      setError(null);
    } catch {
      setError('Não foi possível guardar o áudio. Verifique o espaço livre no aparelho.');
    }
  };

  const startSync = () => {
    player.stop();
    setRate(1);
    setPanel(null);
    setSync({ points: [], next: 1 });
  };
  const markBar = () => {
    if (!sync || !timeline || !player.isPlaying()) return;
    const time = player.getMediaTime();
    if (sync.next > timeline.bars.length || time <= (sync.points.at(-1)?.time ?? -1)) return;
    setSync({ points: [...sync.points, { bar: sync.next, time }], next: sync.next + 1 });
  };
  const endSync = async (save: boolean) => {
    player.stop();
    if (save && sync?.points.length) await savePoints(sync.points);
    setSync(null);
  };
  const nudge = (ms: number) =>
    void savePoints(points.map((p) => ({ ...p, time: p.time + ms / 1000 })));

  // ------------------------------------------------------------ teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || e.ctrlKey || e.metaKey) return;
      if (e.key === ' ' || (sync && e.key === 'Enter')) {
        e.preventDefault();
        if (e.repeat) return;
        if (sync && player.isPlaying()) markBar();
        else toggle();
      } else if (sync) return;
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToBar(bar + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToBar(bar - 1);
      } else if (e.key === 'Home') player.stop();
      else if (e.key === 'Escape') {
        if (panel) setPanel(null);
        else navigate(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------ render
  if (song === undefined || audio === undefined) return null;
  if (!song || !written || !score || !timeline)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p>{song ? 'Esta música ainda não tem partitura.' : 'Música não encontrada.'}</p>
        {song && isMine && (
          <Link to={`/partitura/${song.id}/editar`} replace className="text-accent underline">
            Criar partitura
          </Link>
        )}
        <Link to="/" className="text-accent underline">
          Voltar para as músicas
        </Link>
      </div>
    );

  const visible = score.parts.filter((p) => !hidden[p.id]).map((p) => p.id);
  const soundingKey = parseKey(score.key);
  const bars = timeline.bars.length;

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <IconButton label="Voltar" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-5" />
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate font-semibold">
          {song.title}
          {song.artist && <span className="font-normal text-muted"> · {song.artist}</span>}
        </h1>
        <div className="w-32 shrink-0">
          <Select
            aria-label="Tom"
            value={semitones}
            onChange={(e) => setSemitones(Number(e.target.value))}
            className="font-mono"
          >
            {Array.from({ length: 23 }, (_, i) => i - 11).map((n) => {
              const key = parseKey(transposeScore({ ...written, measures: [] }, n).key);
              return (
                <option key={n} value={n}>
                  {keyLabel(key)} {n ? `(${n > 0 ? '+' : ''}${n})` : ''}
                </option>
              );
            })}
          </Select>
        </div>
        {isMine && !sync && (
          <IconButton
            label="Editar partitura"
            onClick={() => navigate(`/partitura/${song.id}/editar`)}
          >
            <Pencil className="size-5" />
          </IconButton>
        )}
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-1 py-2 md:px-6">
        <ScoreSheet
          ref={sheet}
          score={score}
          zoom={prefs.zoom}
          parts={visible.length ? visible : score.parts.map((p) => p.id)}
          onPick={(p) => {
            if (sync) return;
            // compasso repetido: prefere a passagem mais perto de onde a música está
            const all = timeline.bars
              .map((b, i) => ({ i, b }))
              .filter(({ b }) => b.measure === p.measure)
              .sort((a, b) => Math.abs(a.i - bar) - Math.abs(b.i - bar));
            if (all[0]) goToBar(all[0].i);
          }}
        />
        <div className="h-[40vh]" />
      </main>

      {error && (
        <p role="alert" className="shrink-0 bg-surface px-4 py-2 text-center text-sm text-danger">
          {error}
        </p>
      )}

      {panel && (
        <section
          aria-label={panel === 'mix' ? 'Ajustes' : 'Playback'}
          className="max-h-[55vh] shrink-0 overflow-y-auto border-t border-border bg-surface p-4"
        >
          <div className="mx-auto max-w-2xl">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-semibold">{panel === 'mix' ? 'Ajustes' : 'Playback'}</h2>
              <IconButton label="Fechar painel" onClick={() => setPanel(null)}>
                <X className="size-5" />
              </IconButton>
            </div>
            {panel === 'mix' ? (
              <>
                <label className="flex items-center gap-3 text-sm">
                  <span className="w-28 shrink-0 text-muted">Tamanho</span>
                  <input
                    type="range"
                    min={0.6}
                    max={2.2}
                    step={0.1}
                    value={prefs.zoom}
                    onChange={(e) => setPrefs({ zoom: Number(e.target.value) })}
                    className="h-11 min-w-0 flex-1 accent-(--accent)"
                  />
                </label>
                <Volume
                  label="Partitura"
                  value={prefs.guideVolume}
                  onChange={(guideVolume) => setPrefs({ guideVolume })}
                />
                <Volume
                  label="Metrônomo"
                  value={prefs.clickVolume}
                  onChange={(clickVolume) => setPrefs({ clickVolume })}
                />
                {audio && (
                  <Volume
                    label="Playback"
                    value={prefs.playbackVolume}
                    onChange={(playbackVolume) => setPrefs({ playbackVolume })}
                  />
                )}
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={prefs.countIn}
                    onChange={(e) => setPrefs({ countIn: e.target.checked })}
                    className="size-5 accent-(--accent)"
                  />
                  Contar um compasso antes de começar
                </label>
                {score.parts.length > 1 &&
                  score.parts.map((p) => (
                    <div key={p.id} className="flex min-h-11 items-center gap-4 text-sm">
                      <span className="w-28 shrink-0 truncate text-muted">{p.name}</span>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!hidden[p.id]}
                          onChange={(e) => setHidden({ ...hidden, [p.id]: !e.target.checked })}
                          className="size-5 accent-(--accent)"
                        />
                        Mostrar
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={!muted[p.id]}
                          onChange={(e) => setMuted({ ...muted, [p.id]: !e.target.checked })}
                          className="size-5 accent-(--accent)"
                        />
                        Tocar
                      </label>
                    </div>
                  ))}
              </>
            ) : audio ? (
              <div className="flex flex-col gap-3 text-sm">
                <div className="flex items-center gap-2">
                  <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                    <input
                      type="checkbox"
                      checked={usePlaybackAudio}
                      onChange={(e) => setUsePlaybackAudio(e.target.checked)}
                      className="size-5 shrink-0 accent-(--accent)"
                    />
                    <span className="truncate">Tocar com “{audio.name}”</span>
                  </label>
                  <Button onClick={() => void chooseAudio()}>Trocar</Button>
                  <IconButton
                    label="Remover áudio"
                    onClick={() => {
                      if (confirm('Remover o áudio deste aparelho? A sincronia continua salva.'))
                        void deletePlayback(db, song.id);
                    }}
                  >
                    <Trash2 className="size-5" />
                  </IconButton>
                </div>
                <p className="text-muted">
                  {points.length === 0
                    ? 'Ainda não sincronizado: a partitura começa junto com o áudio e segue o BPM da música.'
                    : points.length === 1
                      ? `Compasso ${points[0]!.bar} em ${points[0]!.time.toFixed(2)} s, seguindo o BPM da música.`
                      : `${points.length} compassos marcados · a gravação está em cerca de ${audioBpm?.toFixed(1)} BPM.`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" onClick={startSync} disabled={!usePlaybackAudio}>
                    {points.length ? 'Sincronizar de novo' : 'Sincronizar'}
                  </Button>
                  {audioBpm && isMine && Math.round(audioBpm) !== savedBpm && (
                    <Button
                      onClick={() => {
                        setBpmNow(null);
                        void saveSong(db, { id: song.id, bpm: Math.round(audioBpm) });
                      }}
                    >
                      Usar {Math.round(audioBpm)} BPM na música
                    </Button>
                  )}
                </div>
                {points.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted">Ajuste fino da partitura:</span>
                    {[-50, -10, 10, 50].map((ms) => (
                      <Button key={ms} onClick={() => nudge(ms)}>
                        {ms > 0 ? `+${ms}` : ms} ms
                      </Button>
                    ))}
                    <span className="w-full text-xs text-muted">
                      Partitura entrando antes do áudio? Use “+”. Entrando depois? Use “−”.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3 text-sm">
                <p className="text-muted">
                  Escolha o áudio (playback) desta música para tocar junto com a partitura. O
                  arquivo fica só neste aparelho; a sincronia vai com a música para os outros.
                  {written.playback?.file && (
                    <>
                      {' '}
                      Já existe sincronia feita com <strong>{written.playback.file}</strong>:
                      escolha o mesmo arquivo.
                    </>
                  )}
                </p>
                <Button variant="primary" onClick={() => void chooseAudio()}>
                  <AudioLines className="size-4" aria-hidden />
                  Escolher áudio
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {sync ? (
        <footer
          data-bottom-bar
          className="shrink-0 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            <p className="text-center text-sm text-muted">
              {!playing.playing
                ? 'Dê o play e toque no botão exatamente no começo de cada compasso (ou use a barra de espaço).'
                : sync.next > bars
                  ? 'Todos os compassos marcados. Salve para terminar.'
                  : 'Um toque já alinha o começo. Marque mais compassos para seguir as variações de andamento.'}
            </p>
            {playing.playing ? (
              <button
                type="button"
                disabled={sync.next > bars}
                onPointerDown={(e) => {
                  // no toque, não ao soltar: a precisão do ponto depende disso
                  e.preventDefault();
                  markBar();
                }}
                className="min-h-20 rounded-2xl bg-accent text-lg font-semibold text-accent-contrast active:opacity-80 disabled:opacity-40"
              >
                {sync.next > bars ? 'Fim da partitura' : `Marcar compasso ${sync.next}`}
              </button>
            ) : (
              <Button variant="primary" className="min-h-20 text-lg" onClick={toggle}>
                <Play className="size-5" aria-hidden />
                Tocar o áudio
              </Button>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                disabled={!sync.points.length}
                onClick={() =>
                  setSync({ next: sync.points.at(-1)!.bar, points: sync.points.slice(0, -1) })
                }
              >
                <Undo2 className="size-4" aria-hidden />
                Desfazer
              </Button>
              <Button
                disabled={sync.next >= bars}
                title="Deixa este compasso sem marca e passa para o próximo"
                onClick={() => setSync({ ...sync, next: sync.next + 1 })}
              >
                Pular compasso
              </Button>
              <Button onClick={() => void endSync(false)}>Cancelar</Button>
              <Button
                variant="primary"
                disabled={!sync.points.length}
                onClick={() => void endSync(true)}
              >
                Salvar ({sync.points.length})
              </Button>
            </div>
          </div>
        </footer>
      ) : (
        <footer
          data-bottom-bar
          className="shrink-0 border-t border-border bg-surface px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <IconButton label="Voltar ao começo" onClick={() => player.stop()}>
              <SkipBack className="size-5" />
            </IconButton>
            <button
              type="button"
              aria-label={playing.playing ? 'Pausar' : 'Tocar'}
              onClick={toggle}
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast"
            >
              {playing.playing ? <Pause className="size-6" /> : <Play className="size-6" />}
            </button>
            <span className="w-24 text-center text-sm tabular-nums" aria-live="off">
              {playing.counting ? (
                'Contagem…'
              ) : intro > 0 ? (
                `Entra em ${intro} s`
              ) : (
                <>
                  <span className="text-muted">Comp.</span> {bar + 1}/{bars}
                </>
              )}
            </span>

            <div className="flex items-center">
              {!audioBpm && (
                <IconButton
                  label="Diminuir BPM"
                  onClick={() => setBpmNow(Math.max(20, Math.round(bpm) - 1))}
                >
                  −
                </IconButton>
              )}
              <span className="min-w-20 text-center text-sm tabular-nums">
                <strong>{Math.round(shownBpm)}</strong> <span className="text-muted">BPM</span>
              </span>
              {!audioBpm && (
                <IconButton
                  label="Aumentar BPM"
                  onClick={() => setBpmNow(Math.min(400, Math.round(bpm) + 1))}
                >
                  +
                </IconButton>
              )}
            </div>
            {bpm !== savedBpm && isMine && (
              <Button
                onClick={() => {
                  void saveSong(db, { id: song.id, bpm }).then(() => setBpmNow(null));
                }}
              >
                Salvar BPM
              </Button>
            )}
            <div className="w-24 shrink-0">
              <Select
                aria-label="Velocidade"
                title="Velocidade para estudar (não muda o tom)"
                value={rate}
                onChange={(e) => setRate(Number(e.target.value))}
              >
                {[0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.2].map((r) => (
                  <option key={r} value={r}>
                    {Math.round(r * 100)}%
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-1">
              <Toggle
                on={prefs.guide}
                label="Som da partitura"
                onClick={() => setPrefs({ guide: !prefs.guide })}
              >
                <Music2 className="size-5" />
              </Toggle>
              <Toggle
                on={prefs.metronome}
                label="Metrônomo"
                onClick={() => setPrefs({ metronome: !prefs.metronome })}
              >
                <Timer className="size-5" />
              </Toggle>
              <Button
                aria-expanded={panel === 'playback'}
                onClick={() => setPanel(panel === 'playback' ? null : 'playback')}
              >
                <AudioLines className={`size-4 ${withAudio ? 'text-accent' : ''}`} aria-hidden />
                Playback
              </Button>
              <IconButton
                label="Ajustes"
                aria-expanded={panel === 'mix'}
                onClick={() => setPanel(panel === 'mix' ? null : 'mix')}
              >
                <SlidersHorizontal className="size-5" />
              </IconButton>
            </div>
          </div>
          <span className="sr-only">Tom {soundingKey ? formatKey(soundingKey) : ''}</span>
        </footer>
      )}
    </div>
  );
}
