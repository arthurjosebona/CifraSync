import { parseKey, parseScore, transposeScore, type Score } from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';
import { getVocalAudio, listVocalTakes, type VocalBar, type VocalTake } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';

import { NoteTrainer } from '../components/singing/NoteTrainer';
import { PrepareTab } from '../components/singing/PrepareTab';
import { takeDate } from '../components/singing/parts';
import { SingMode, type Guide } from '../components/singing/SingMode';
import { TakesTab } from '../components/singing/TakesTab';
import { IconButton } from '../components/ui';
import { db, useSong } from '../lib/data';
import { keyLabel } from '../lib/music';
import { ScorePlayer } from '../lib/score-player';
import { MAX_BPM, MIN_BPM } from '../lib/score-prefs';
import { barRange, barsLabel, buildPlan, lineKey, otherLine, singableLines } from '../lib/singing';
import {
  readSongSetup,
  saveSongSetup,
  useSingingPrefs,
  type SongSetup,
} from '../lib/singing-prefs';
import { soundSource, useSoundFonts } from '../lib/soundfont';
import { VoiceFileError } from '../lib/voice-audio';
import { importTake } from '../lib/voice-files';
import { openVoice } from '../lib/voice-playback';
import { platform } from '../platform';

const TABS = [
  { id: 'preparar', label: 'Preparar' },
  { id: 'nota', label: 'Nota' },
  { id: 'cantar', label: 'Cantar' },
  { id: 'gravacoes', label: 'Gravações' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  Number.isInteger(v) ? Math.max(min, Math.min(max, v as number)) : fallback;

/** Junta o que foi preparado antes com o que a partitura tem hoje. */
function resolveSetup(
  saved: Partial<SongSetup>,
  lines: ReturnType<typeof singableLines>,
  measures: number,
  tone: number,
  bpm: number,
): SongSetup {
  const known = (l: SongSetup['other']) => lines.find((x) => l && lineKey(x.line) === lineKey(l));
  const from = clamp(saved.from, 0, measures - 1, 0);
  const other = saved.other === null ? null : known(saved.other)?.line;
  const line = known(saved.line)?.line ?? lines[0]!.line;
  return {
    from,
    to: clamp(saved.to, from, measures - 1, measures - 1),
    line,
    other: other && lineKey(other) === lineKey(line) ? undefined : other,
    semitones: clamp(saved.semitones, -11, 11, tone),
    octave: clamp(saved.octave, -2, 2, 0),
    bpm: clamp(saved.bpm, MIN_BPM, MAX_BPM, bpm),
    guideId: typeof saved.guideId === 'string' ? saved.guideId : undefined,
  };
}

export default function CantoMusica() {
  const { id } = useParams();
  const song = useSong(id);
  const scoreText = song?.score;
  const written = useMemo(() => (scoreText ? parseScore(scoreText).score : null), [scoreText]);
  const lines = useMemo(() => (written ? singableLines(written) : []), [written]);
  if (song === undefined) return null;
  if (!song || !written || !lines.length)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p>
          {!song
            ? 'Música não encontrada.'
            : written
              ? 'Esta partitura ainda não tem notas para cantar.'
              : 'Esta música não tem partitura.'}
        </p>
        <Link to="/canto" className="text-accent underline">
          Ir para o Canto
        </Link>
      </div>
    );
  return <SongSinging key={song.id} song={song} written={written} lines={lines} />;
}

function SongSinging({
  song,
  written,
  lines,
}: {
  song: Song;
  written: Score;
  lines: ReturnType<typeof singableLines>;
}) {
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { semitones?: number } | null };
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get('aba'))?.id ?? 'preparar';
  const setTab = (t: Tab) => setParams({ aba: t }, { replace: true, state });
  const [player] = useState(() => new ScorePlayer());
  const [prefs, setPrefs] = useSingingPrefs();
  const [saved, setSaved] = useState(() => readSongSetup(song.id));
  const [only, setOnly] = useState<VocalBar[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const takes = useLiveQuery(() => listVocalTakes(db, song.id), [song.id]);
  const fonts = useSoundFonts();

  useEffect(() => () => player.dispose(), [player]);
  useEffect(() => {
    void platform().keepAwake(true);
    return () => void platform().keepAwake(false);
  }, []);

  const songBpm = song.bpm ?? written.bpm;
  const baseTone = state?.semitones ?? song.transpose ?? 0;
  const setup = useMemo(
    () => resolveSetup(saved, lines, written.measures.length, baseTone, Math.round(songBpm)),
    [saved, lines, written, baseTone, songBpm],
  );
  const change = (patch: Partial<SongSetup>) => {
    const next = { ...setup, ...patch };
    setSaved(next);
    saveSongSetup(song.id, next);
    if ('from' in patch || 'to' in patch || 'line' in patch) setOnly(null);
  };
  const plan = useMemo(
    () =>
      buildPlan(written, {
        bars: only ?? barRange(setup.from, setup.to),
        line: setup.line,
        other: setup.other === undefined ? otherLine(lines, setup.line) : setup.other,
        semitones: setup.semitones,
        octave: setup.octave,
        bpm: setup.bpm,
      }),
    [written, lines, setup, only],
  );
  const lineName = lines.find((l) => lineKey(l.line) === lineKey(setup.line))!.name;

  // ------------------------------------------------------------ voz guia
  const guideTake = takes?.find((t) => t.id === setup.guideId);
  const guideAudio = useLiveQuery(
    async () => (setup.guideId ? await getVocalAudio(db, setup.guideId) : undefined),
    [setup.guideId],
  );
  const guideName = (t: VocalTake) =>
    `${t.kind === 'imported' ? 'Voz do parceiro' : 'Minha gravação'} de ${takeDate(t)}: ${t.lineName}, ${barsLabel(t.passage.bars)}`;
  const guide = useMemo((): Guide | null => {
    if (tab !== 'cantar' || !guideTake || guideAudio?.id !== guideTake.id) return null;
    const guidePlan = buildPlan(written, guideTake.passage);
    if (!guidePlan || Math.abs(guidePlan.seconds - guideTake.seconds) > 0.05) return null;
    try {
      const voice = openVoice(player.context(), guideAudio.data, guideTake.lead);
      return { id: guideTake.id, name: guideName(guideTake), plan: guidePlan, voice };
    } catch {
      return null;
    }
  }, [tab, guideTake, guideAudio, written, player]);

  /** Prepara tudo como na gravação, para cantar a outra linha por cima dela. */
  const followGuide = (t: VocalTake) => {
    const p = t.passage;
    const sung = p.bars.map((b) => b.measure);
    const partner = lines.find((l) => p.other && lineKey(l.line) === lineKey(p.other))?.line;
    const line = partner ?? otherLine(lines, p.line) ?? p.line;
    change({
      from: Math.min(...sung),
      to: Math.max(...sung),
      semitones: p.semitones,
      octave: p.octave,
      bpm: p.bpm,
      line,
      other: lineKey(line) === lineKey(p.line) ? undefined : p.line,
      guideId: t.id,
    });
  };
  const startImport = async () => {
    setNotice(null);
    try {
      const t = await importTake(song, written);
      if (!t) return;
      followGuide(t);
      setNotice({
        text: 'Gravação importada como guia. O trecho, o tom e o BPM ficaram iguais aos dela, e a sua linha é a outra voz.',
        error: false,
      });
      setTab('preparar');
    } catch (e) {
      setNotice({
        text:
          e instanceof VoiceFileError
            ? e.message
            : 'Não foi possível guardar o arquivo. Verifique o espaço livre no aparelho.',
        error: true,
      });
    }
  };

  const part = written.parts.find((p) => p.id === setup.line.part)!;
  const toneName = (t: VocalTake) => {
    const { semitones, octave } = t.passage;
    const key = keyLabel(parseKey(transposeScore({ ...written, measures: [] }, semitones).key));
    const up = Math.abs(octave) > 1 ? 'oitavas' : 'oitava';
    return octave ? `${key} (${Math.abs(octave)} ${up} ${octave > 0 ? 'acima' : 'abaixo'})` : key;
  };

  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="shrink-0 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2">
          <IconButton label="Voltar" onClick={() => navigate(-1)}>
            <ArrowLeft className="size-5" />
          </IconButton>
          <h1 className="min-w-0 flex-1 truncate font-semibold">
            Canto<span className="font-normal text-muted"> · {song.title}</span>
          </h1>
        </div>
        <div role="tablist" aria-label="Canto" className="mx-auto flex max-w-3xl">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => {
                setNotice(null);
                setTab(t.id);
              }}
              className={`min-h-11 flex-1 border-b-2 px-1 text-sm font-medium ${tab === t.id ? 'border-accent text-accent' : 'border-transparent text-muted'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 px-3 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
          {notice && (
            <p
              role={notice.error ? 'alert' : 'status'}
              className={`rounded-xl border border-border bg-surface p-3 text-sm ${notice.error ? 'text-danger' : ''}`}
            >
              {notice.text}
            </p>
          )}
          {tab === 'preparar' ? (
            <PrepareTab
              written={written}
              lines={lines}
              setup={setup}
              change={change}
              plan={plan}
              baseTone={baseTone}
              songBpm={Math.round(songBpm)}
              player={player}
              prefs={prefs}
              setPrefs={setPrefs}
              guide={
                guideTake
                  ? {
                      name: guideName(guideTake),
                      restore: () => followGuide(guideTake),
                      drop: () => change({ guideId: undefined }),
                    }
                  : null
              }
              onNext={setTab}
            />
          ) : tab === 'gravacoes' ? (
            takes && (
              <TakesTab
                takes={takes}
                openId={openId}
                setOpenId={setOpenId}
                guideId={setup.guideId}
                setGuide={(t) => {
                  if (!t) return change({ guideId: undefined });
                  followGuide(t);
                  setTab('preparar');
                }}
                onImport={() => void startImport()}
                toneName={toneName}
                written={written}
                player={player}
                prefs={prefs}
                setPrefs={setPrefs}
              />
            )
          ) : !plan ? (
            <p role="alert" className="text-sm text-danger">
              Esta linha não tem notas neste trecho. Volte a Preparar e escolha outra linha ou
              outros compassos.
            </p>
          ) : tab === 'nota' ? (
            <NoteTrainer
              notes={plan.mine.map((n) => n.midi)}
              musicKey={plan.key}
              player={player}
              instrument={part.instrument}
              sound={part.sound && fonts && soundSource(part.sound, fonts)}
              prefs={prefs}
              setPrefs={setPrefs}
            />
          ) : (
            <SingMode
              songId={song.id}
              title={song.title}
              written={written}
              plan={plan}
              lineName={lineName}
              only={only && barsLabel(only)}
              guide={guide}
              player={player}
              prefs={prefs}
              setPrefs={setPrefs}
              onErrors={setOnly}
              onOpenTake={(id) => {
                setOpenId(id);
                setTab('gravacoes');
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
