/**
 * Acompanhamento da música aberta: qual ritmo e qual mix valem (o do grupo ou o individual), as
 * notas geradas pelas cifras e a ligação com o player.
 */
import {
  buildBacking,
  STYLE_CHANNELS,
  type Backing,
  type Score,
  type Timeline,
} from '@cifrasync/core';
import type { MixChannel, MixChannels, RhythmMix, SongRhythm } from '@cifrasync/shared';
import {
  deleteSongRhythm,
  getSongRhythms,
  listRhythmMixes,
  saveSongRhythm,
  setOwnRhythmActive,
  type SongRhythmInput,
  type StyleFile,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';

import { db } from './data';
import { useRhythmOffset } from './rhythm-offset';
import type { ScorePlayer, SoundSource } from './score-player';
import type { ScorePrefs } from './score-prefs';
import { backingFont, useSoundFonts, voiceSource } from './soundfont';
import { findStyle, openStyle, useStyleFiles } from './style-files';

const only = (...channels: number[]): MixChannels =>
  Object.fromEntries(
    STYLE_CHANNELS.filter((c) => !channels.includes(c.channel)).map((c) => [
      c.channel,
      { on: false, volume: 1 },
    ]),
  );

/** Mixes que servem para qualquer ritmo. */
export const BASIC_MIXES: { name: string; channels: MixChannels }[] = [
  { name: 'Completo', channels: {} },
  { name: 'Só bateria', channels: only(8, 9) },
  { name: 'Só baixo', channels: only(10) },
  { name: 'Bateria e baixo', channels: only(8, 9, 10) },
  {
    name: 'Sem bateria',
    channels: { 8: { on: false, volume: 1 }, 9: { on: false, volume: 1 } },
  },
];

const DEFAULT_CHANNEL: MixChannel = { on: true, volume: 1 };
export const channelOf = (mix: MixChannels, channel: number): MixChannel =>
  mix[channel] ?? DEFAULT_CHANNEL;

/** Canais iguais ao padrão não precisam ser guardados; e a comparação fica direta. */
export function tidyMix(mix: MixChannels): MixChannels {
  return Object.fromEntries(
    Object.entries(mix)
      .filter(([, c]) => !c.on || c.volume !== 1 || c.program !== undefined)
      .sort(([a], [b]) => Number(a) - Number(b)),
  );
}
export function sameMix(a: MixChannels, b: MixChannels): boolean {
  const flat = (m: MixChannels) =>
    JSON.stringify(
      Object.entries(tidyMix(m)).map(([k, c]) => [k, c.on, c.volume, c.program ?? null]),
    );
  return flat(a) === flat(b);
}

/** Mixes prontos deste ritmo (o mesmo arquivo ou outro de mesmo nome). */
export const mixesOf = (
  mixes: RhythmMix[],
  style: { styleId: string; styleName: string } | null,
): RhythmMix[] =>
  mixes.filter(
    (m) =>
      style &&
      (m.styleId === style.styleId || m.styleName.toLowerCase() === style.styleName.toLowerCase()),
  );

/** Mix em vigor: o pronto, sempre atualizado; se ele sumiu, a cópia que ficou na música. */
export function activeMix(row: SongRhythm | null, mixes: RhythmMix[]): MixChannels {
  if (!row) return {};
  return mixes.find((m) => m.id === row.mixId)?.channels ?? row.mix;
}

/** Volume de cada linha do acompanhamento, já com o que está desligado. */
export function lineVolumes(backing: Backing, mix: MixChannels, master: number) {
  return new Map(
    backing.lines.map((l) => {
      const c = channelOf(mix, l.channel);
      return [l.id, c.on ? c.volume * master : 0];
    }),
  );
}

/** Aplica os instrumentos trocados no mix. */
export function withVoices(backing: Backing, mix: MixChannels): Backing {
  return {
    ...backing,
    lines: backing.lines.map((l) => {
      const program = mix[l.channel]?.program;
      return program === undefined ? l : { ...l, voice: { drum: l.voice.drum, program } };
    }),
  };
}

const NO_FILES: StyleFile[] = [];
const NO_MIXES: RhythmMix[] = [];

export type SongRhythmState = ReturnType<typeof useSongRhythm>;

export function useSongRhythm({
  songId,
  myId,
  score,
  timeline,
  player,
  playing,
  enabled,
  prefs,
}: {
  songId: string | undefined;
  myId: string | undefined;
  score: Score | null;
  timeline: Timeline | null;
  player: ScorePlayer;
  playing: boolean;
  /** false = não toca (treino, sincronia ou áudio no lugar). */
  enabled: boolean;
  prefs: Pick<ScorePrefs, 'backing' | 'backingVolume' | 'backingFont'>;
}) {
  const loadedFiles = useStyleFiles();
  const files = loadedFiles ?? NO_FILES;
  const fonts = useSoundFonts();
  const mixes = useLiveQuery(() => listRhythmMixes(db), []) ?? NO_MIXES;
  const latest = useLiveQuery(
    async () => ({
      songId,
      rows: songId ? await getSongRhythms(db, songId, myId) : { group: null, own: null },
    }),
    [songId, myId],
  );

  // com a música tocando, a troca feita por um colega espera a pausa
  const [held, setHeld] = useState<{ songId?: string | undefined; row: SongRhythm | null }>({
    row: null,
  });
  const rows = latest?.songId === songId ? latest?.rows : undefined;
  if (rows) {
    const next = rows.own?.active ? rows.own : rows.group;
    const changed = held.songId !== songId || JSON.stringify(next) !== JSON.stringify(held.row);
    const wait = playing && held.songId === songId && !!next && next.userId !== myId;
    if (changed && !wait) setHeld({ songId, row: next });
  }
  const row = held.songId === songId ? held.row : null;

  const saved = activeMix(row, mixes);
  /** Mix sendo mexido: vale na hora, e é gravado quando a mão para. */
  const [draft, setDraft] = useState<{ row: string; mix: MixChannels } | null>(null);
  const mix = draft && draft.row === row?.id ? draft.mix : saved;
  // a tela só refaz o que depende do conteúdo, não de cada objeto novo que o banco devolve
  const mixText = JSON.stringify(mix);

  const file = row ? findStyle(row, files) : undefined;
  const style = useMemo(() => (file ? openStyle(file) : null), [file]);
  const part = row?.part ?? 'A';
  const autoFill = row?.autoFill ?? false;
  const generated = useMemo(
    () =>
      style && score && timeline ? buildBacking(style, score, timeline, { part, autoFill }) : null,
    [style, score, timeline, part, autoFill],
  );
  const font = fonts && backingFont(fonts, prefs.backingFont);
  const voices = JSON.stringify(Object.entries(mix).map(([k, c]) => [k, c.program]));
  const fontId = font?.id;
  const loaded = !!fonts;
  const setup = useMemo(() => {
    if (!generated || !loaded) return null;
    const programs = Object.fromEntries(
      (JSON.parse(voices) as [string, number | null][])
        .filter(([, p]) => p !== null)
        .map(([k, program]) => [k, { on: true, volume: 1, program: program! }]),
    );
    const backing = withVoices(generated, programs);
    const sounds = new Map<string, SoundSource>();
    if (font) for (const l of backing.lines) sounds.set(l.id, voiceSource(font, l.voice));
    return { backing, sounds };
    // `font` muda de objeto a cada leitura do banco: vale o id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generated, voices, fontId, loaded]);

  const on = enabled && prefs.backing;
  useEffect(() => {
    player.setBacking(on ? setup : null);
  }, [player, on, setup]);
  useEffect(() => {
    if (setup)
      player.setBackingVolumes(
        lineVolumes(setup.backing, JSON.parse(mixText) as MixChannels, prefs.backingVolume),
      );
  }, [player, setup, mixText, prefs.backingVolume]);

  const offset = useRhythmOffset(songId, row?.styleId);
  useEffect(() => player.setBackingOffset(offset.ms / 1000), [player, offset.ms]);

  // ------------------------------------------------------------ alterações
  const scope: SongRhythm['scope'] = rows?.own?.active ? 'user' : 'group';
  const save = async (patch: Partial<SongRhythmInput>) => {
    if (!songId) return;
    if (!row && !patch.styleId) return;
    await saveSongRhythm(db, songId, scope, {
      styleId: row?.styleId ?? '',
      styleName: row?.styleName ?? '',
      mixId: row?.mixId ?? null,
      mix: tidyMix(mix),
      part,
      autoFill: row?.autoFill ?? true,
      ...patch,
    });
  };

  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; run: () => void } | null>(null);
  const flush = () => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    const { run } = pending.current;
    pending.current = null;
    run();
  };
  // sair da tela no meio de um ajuste não o perde
  useEffect(() => flush, []);

  const changeChannel = (channel: number, patch: Partial<MixChannel>) => {
    if (!row) return;
    const { program, ...rest } = { ...channelOf(mix, channel), ...patch };
    const next = tidyMix({
      ...mix,
      [channel]: { ...rest, ...(program === undefined ? {} : { program }) },
    });
    setDraft({ row: row.id, mix: next });
    if (pending.current) clearTimeout(pending.current.timer);
    const run = () => {
      pending.current = null;
      void save({ mixId: null, mix: next }).then(() =>
        // só solta o rascunho se nada mudou enquanto gravava
        setDraft((d) => (d?.mix === next ? null : d)),
      );
    };
    pending.current = { run, timer: setTimeout(run, 400) };
  };
  const chooseMix = async (chosen: { id: string | null; channels: MixChannels }) => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = null;
    setDraft(null);
    await save({ mixId: chosen.id, mix: tidyMix(chosen.channels) });
  };
  const chooseStyle = async (f: StyleFile) => {
    flush();
    // outro ritmo tem outros instrumentos: o que estava trocado não se aplica
    const kept = Object.fromEntries(
      Object.entries(mix).map(([k, { on: isOn, volume }]) => [k, { on: isOn, volume }]),
    );
    await save({
      styleId: f.id,
      styleName: f.name,
      ...(f.id === row?.styleId ? {} : { mixId: null, mix: tidyMix(kept) }),
    });
  };

  return {
    loading: !loadedFiles || !rows,
    files,
    fonts: fonts ?? [],
    font,
    row,
    group: rows?.group ?? null,
    own: rows?.own ?? null,
    scope,
    style,
    /** O ritmo da música não está neste aparelho. */
    missing: !!row && !!loadedFiles && !style,
    offset,
    mix,
    mixes: mixesOf(mixes, row),
    /** Canais que este ritmo usa, com o som de cada um. */
    channels: STYLE_CHANNELS.flatMap((c) => {
      const line = generated?.lines.find((l) => l.channel === c.channel);
      return line ? [{ ...c, voice: line.voice }] : [];
    }),
    chooseStyle,
    chooseMix,
    changeChannel,
    setPart: (p: SongRhythm['part']) => save({ part: p }),
    setAutoFill: (value: boolean) => save({ autoFill: value }),
    /** Passa a usar o individual (criado a partir do que está em uso) ou volta para o do grupo. */
    switchTo: async (own: boolean) => {
      if (!songId) return;
      flush();
      if (!own || rows?.own) return setOwnRhythmActive(db, songId, own);
      if (!row) return;
      const { styleId, styleName, mixId } = row;
      const copy = { styleId, styleName, mixId, mix: tidyMix(mix), part, autoFill };
      await saveSongRhythm(db, songId, 'user', copy);
    },
    /** O individual passa a ser também o do grupo. */
    sendToGroup: async () => {
      if (!songId || !rows?.own) return;
      const { styleId, styleName, mixId, part: p, autoFill: a } = rows.own;
      const copy = { styleId, styleName, mixId, mix: tidyMix(mix), part: p, autoFill: a };
      await saveSongRhythm(db, songId, 'group', copy);
      await setOwnRhythmActive(db, songId, false);
    },
    remove: async () => {
      if (row) await deleteSongRhythm(db, row.id);
    },
  };
}
