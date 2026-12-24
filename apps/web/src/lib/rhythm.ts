/**
 * Acompanhamento da música aberta: qual ritmo e qual mix valem (o do grupo ou o individual), as
 * notas geradas pelas cifras e a ligação com o player.
 */
import {
  buildBacking,
  MAX_RHYTHM_SLOT,
  rhythmSlots,
  STYLE_CHANNELS,
  type Backing,
  type Score,
  type Timeline,
} from '@cifrasync/core';
import type {
  ExtraRhythm,
  MixChannel,
  MixChannels,
  RhythmMix,
  SongRhythm,
} from '@cifrasync/shared';
import {
  deleteSongRhythm,
  getSongRhythms,
  listRhythmMixes,
  saveExtraRhythm,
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
export function activeMix(
  row: Pick<SongRhythm, 'mixId' | 'mix'> | null | undefined,
  mixes: RhythmMix[],
): MixChannels {
  if (!row) return {};
  return mixes.find((m) => m.id === row.mixId)?.channels ?? row.mix;
}

/** Mix de cada ritmo da música, pelo número dele. */
export type MixBySlot = Record<number, MixChannels>;

/** Volume de cada linha do acompanhamento, já com o que está desligado. */
export function lineVolumes(backing: Backing, mixes: MixBySlot, master: number) {
  return new Map(
    backing.lines.map((l) => {
      const c = channelOf(mixes[l.slot] ?? {}, l.channel);
      return [l.id, c.on ? c.volume * master : 0];
    }),
  );
}

/** Aplica os instrumentos trocados no mix. */
export function withVoices(backing: Backing, mixes: MixBySlot): Backing {
  return {
    ...backing,
    lines: backing.lines.map((l) => {
      const program = mixes[l.slot]?.[l.channel]?.program;
      return program === undefined ? l : { ...l, voice: { drum: l.voice.drum, program } };
    }),
  };
}

const NO_FILES: StyleFile[] = [];
const NO_MIXES: RhythmMix[] = [];

const slotsInUse = (sheet: number[]) => [...new Set([1, ...sheet])].sort((a, b) => a - b);

/** Acompanhamento com todos os ritmos da música; null se nenhum está neste aparelho. */
function generate(
  recipe: string,
  files: StyleFile[],
  score: Score,
  timeline: Timeline,
  autoFill: boolean,
): Backing | null {
  const list = (
    JSON.parse(recipe) as { n: number; set: boolean; file?: string; part?: SongRhythm['part'] }[]
  ).map((r) => {
    const f = files.find((x) => x.id === r.file);
    return { ...r, part: r.part ?? 'A', style: f ? openStyle(f) : null };
  });
  if (!list.some((r) => r.style)) return null;
  const [main, ...others] = list;
  return buildBacking(main!.style, score, timeline, {
    part: main!.part,
    autoFill,
    others: Object.fromEntries(others.filter((r) => r.set).map((r) => [r.n, r])),
  });
}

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

  // ritmos que entram no meio: o individual que não define um deles usa o do grupo
  const groupExtras = rows?.group?.extras;
  const ownExtras = row?.extras;
  const extras = useMemo(
    (): Record<string, ExtraRhythm> => ({ ...groupExtras, ...ownExtras }),
    [groupExtras, ownExtras],
  );
  /** Números que a partitura usa; o 1 é o principal. */
  const sheetSlots = useMemo(() => (score ? rhythmSlots(score) : []), [score]);
  const used = useMemo(() => slotsInUse(sheetSlots), [sheetSlots]);
  /** Número para um ritmo novo: de preferência um que nunca foi definido. */
  const free = Array.from({ length: MAX_RHYTHM_SLOT - 1 }, (_, i) => i + 2).filter(
    (n) => !used.includes(n),
  );
  const [wantedSlot, setWantedSlot] = useState(1);
  /** Ritmo que o painel está mostrando. */
  const slot = used.includes(wantedSlot) ? wantedSlot : 1;
  const at = (n: number): ExtraRhythm | SongRhythm | null =>
    n === 1 ? row : ((row && extras[n]) ?? null);
  const current = at(slot);

  /** Mix sendo mexido: vale na hora, e é gravado quando a mão para. */
  const [draft, setDraft] = useState<{ row: string; slot: number; mix: MixChannels } | null>(null);
  const mixAt = (n: number) =>
    draft && draft.row === row?.id && draft.slot === n ? draft.mix : activeMix(at(n), mixes);
  const mix = mixAt(slot);
  // a tela só refaz o que depende do conteúdo, não de cada objeto novo que o banco devolve
  const mixText = JSON.stringify(Object.fromEntries(used.map((n) => [n, mixAt(n)])));

  const fileAt = (n: number) => {
    const r = at(n);
    return r ? findStyle(r, files) : undefined;
  };
  const styleAt = (n: number) => {
    const f = fileAt(n);
    return f ? openStyle(f) : null;
  };
  const style = styleAt(slot);
  const autoFill = row?.autoFill ?? false;
  const recipe = JSON.stringify(
    used.map((n) => ({ n, set: !!at(n), file: fileAt(n)?.id, part: at(n)?.part })),
  );
  const generated = useMemo(
    () => (score && timeline ? generate(recipe, files, score, timeline, autoFill) : null),
    [recipe, files, score, timeline, autoFill],
  );
  const font = fonts && backingFont(fonts, prefs.backingFont);
  const voices = JSON.stringify(
    used.map((n) => [n, Object.entries(mixAt(n)).map(([k, c]) => [k, c.program])]),
  );
  const fontId = font?.id;
  const loaded = !!fonts;
  const setup = useMemo(() => {
    if (!generated || !loaded) return null;
    const programs = Object.fromEntries(
      (JSON.parse(voices) as [number, [string, number | null][]][]).map(([n, channels]) => [
        n,
        Object.fromEntries(
          channels
            .filter(([, p]) => p !== null)
            .map(([k, program]) => [k, { on: true, volume: 1, program: program! }]),
        ),
      ]),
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
        lineVolumes(setup.backing, JSON.parse(mixText) as MixBySlot, prefs.backingVolume),
      );
  }, [player, setup, mixText, prefs.backingVolume]);

  const offset = useRhythmOffset(songId, current?.styleId);
  const offsets = JSON.stringify(
    used.flatMap((n) => {
      const id = at(n)?.styleId;
      return id ? [[n, offset.msOf(id) / 1000]] : [];
    }),
  );
  useEffect(
    () => player.setBackingOffsets(new Map(JSON.parse(offsets) as [number, number][])),
    [player, offsets],
  );

  // ------------------------------------------------------------ alterações
  const scope: SongRhythm['scope'] = rows?.own?.active ? 'user' : 'group';
  const save = async (patch: Partial<SongRhythmInput>) => {
    if (!songId) return;
    if (slot !== 1) return saveExtra(slot, patch);
    await saveMain(patch);
  };
  const saveMain = async (patch: Partial<SongRhythmInput>) => {
    if (!songId || (!row && !patch.styleId)) return;
    await saveSongRhythm(db, songId, scope, {
      styleId: row?.styleId ?? '',
      styleName: row?.styleName ?? '',
      mixId: row?.mixId ?? null,
      mix: tidyMix(mixAt(1)),
      part: row?.part ?? 'A',
      autoFill: row?.autoFill ?? true,
      ...patch,
    });
  };
  const saveExtra = async (n: number, patch: Partial<ExtraRhythm>) => {
    if (!row) return;
    const old = extras[n];
    await saveExtraRhythm(db, row.id, n, {
      styleId: patch.styleId ?? old?.styleId ?? '',
      styleName: patch.styleName ?? old?.styleName ?? '',
      mixId: patch.mixId !== undefined ? patch.mixId : (old?.mixId ?? null),
      mix: patch.mix ?? tidyMix(mixAt(n)),
      part: patch.part ?? old?.part ?? 'A',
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
    setDraft({ row: row.id, slot, mix: next });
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
  /** Tudo o que se ouve agora, para passar do grupo para o individual e vice-versa. */
  const copyOf = (r: SongRhythm): SongRhythmInput => ({
    styleId: r.styleId,
    styleName: r.styleName,
    mixId: r.mixId,
    mix: tidyMix(mixAt(1)),
    part: r.part,
    autoFill: r.autoFill,
    extras: Object.fromEntries(
      Object.entries(extras).map(([n, x]) => [n, { ...x, mix: tidyMix(mixAt(Number(n))) }]),
    ),
  });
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
      ...(f.id === current?.styleId ? {} : { mixId: null, mix: tidyMix(kept) }),
    });
  };

  return {
    loading: !loadedFiles || !rows,
    files,
    fonts: fonts ?? [],
    font,
    /** Há ritmo principal: é ele que liga o acompanhamento da música. */
    active: !!row,
    /** Nenhum dos ritmos da música está neste aparelho. */
    silent: !!row && !!loadedFiles && !generated,
    /** Ritmo mostrado no painel: o principal ou um dos que entram no meio. */
    row: row && current && { ...current, id: row.id, autoFill },
    slot,
    /** Ritmos que a partitura usa. */
    slots: used.map((n) => ({
      slot: n,
      name: at(n)?.styleName ?? null,
      missing: !!at(n) && !!loadedFiles && !styleAt(n),
    })),
    /** Ritmos já definidos, para marcar num compasso. */
    choices: [1, ...Object.keys(extras).map(Number)]
      .filter((n) => at(n))
      .map((n) => ({ slot: n, name: at(n)!.styleName })),
    showSlot: (n: number) => {
      flush();
      setWantedSlot(n);
    },
    freeSlot: free.find((n) => !extras[n]) ?? free[0],
    /** Define o ritmo de um número, com o mix original dele. */
    defineSlot: (n: number, f: StyleFile) =>
      saveExtra(n, { styleId: f.id, styleName: f.name, mixId: null, mix: {}, part: 'A' }),
    fileIdOf: (n: number) => fileAt(n)?.id,
    /** Ritmo que toca num compasso da partitura. */
    styleAtMeasure: (i: number) => {
      const n = sheetSlots[i] ?? 1;
      return styleAt(at(n) ? n : 1);
    },
    group: rows?.group ?? null,
    own: rows?.own ?? null,
    scope,
    style,
    /** O ritmo da música não está neste aparelho. */
    missing: !!current && !!loadedFiles && !style,
    offset,
    mix,
    mixes: mixesOf(mixes, current),
    /** Canais que este ritmo usa, com o som de cada um. */
    channels: STYLE_CHANNELS.flatMap((c) => {
      const line = generated?.lines.find((l) => l.slot === slot && l.channel === c.channel);
      return line ? [{ ...c, voice: line.voice }] : [];
    }),
    chooseStyle,
    chooseMix,
    changeChannel,
    setPart: (p: SongRhythm['part']) => save({ part: p }),
    setAutoFill: (value: boolean) => saveMain({ autoFill: value }),
    /** Passa a usar o individual (criado a partir do que está em uso) ou volta para o do grupo. */
    switchTo: async (own: boolean) => {
      if (!songId) return;
      flush();
      if (!own || rows?.own) return setOwnRhythmActive(db, songId, own);
      if (!row) return;
      await saveSongRhythm(db, songId, 'user', copyOf(row));
    },
    /** O individual passa a ser também o do grupo. */
    sendToGroup: async () => {
      if (!songId || !rows?.own) return;
      flush();
      await saveSongRhythm(db, songId, 'group', copyOf(rows.own));
      await setOwnRhythmActive(db, songId, false);
    },
    remove: async () => {
      if (row) await deleteSongRhythm(db, row.id);
    },
  };
}
