/**
 * Arquivos de sons (SoundFont) do usuário: importar, achar o som que uma partitura pede e separar
 * só esse som do arquivo. O arquivo fica no aparelho; a conta guarda apenas nome e identificação.
 */
import type { ScorePart, ScoreSound } from '@cifrasync/core';
import type { SoundFontRef } from '@cifrasync/shared';
import {
  deleteSoundFont,
  getSoundFontData,
  listSoundFonts,
  saveSettings,
  saveSoundFont,
  type SoundFont,
} from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import type { BasicSoundBank } from 'spessasynth_core';
import { useEffect, useMemo, useState } from 'react';

import { platform } from '../platform';
import { db } from './data';
import type { ScorePlayer, SoundSource } from './score-player';

export const MAX_SOUNDFONT_MB = 250;

/** Erro com texto pronto para mostrar. */
export class SoundFontError extends Error {}

const presetKey = (p: { bankMSB: number; bankLSB: number; program: number }) =>
  `${p.bankMSB}:${p.bankLSB}:${p.program}`;

async function parse(data: ArrayBuffer): Promise<BasicSoundBank> {
  const core = await import('spessasynth_core');
  await core.BasicSoundBank.ready;
  return core.SoundBankLoader.fromArrayBuffer(data, { copySampleData: false });
}

// ------------------------------------------------------------ importar e remover

export async function readSoundFont(name: string, data: ArrayBuffer): Promise<SoundFont> {
  let bank: BasicSoundBank;
  try {
    bank = await parse(data);
  } catch {
    throw new SoundFontError('Este arquivo não é um SoundFont válido (.sf2 ou .sf3).');
  }
  const presets = new Map<string, string>();
  // bateria fica de fora: a partitura não tem notação de percussão
  for (const p of bank.presets)
    if (!p.isDrum && !presets.has(presetKey(p))) presets.set(presetKey(p), p.name.trim());
  if (!presets.size) throw new SoundFontError('Este arquivo não tem nenhum instrumento.');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return {
    id: [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join(''),
    name,
    size: data.byteLength,
    presets: [...presets].map(([key, n]) => ({ key, name: n || key })),
  };
}

const knownFonts = (data: Record<string, unknown>) =>
  Array.isArray(data.soundfonts) ? (data.soundfonts as SoundFontRef[]) : [];

/** Tira o arquivo da lista da conta (os outros aparelhos deixam de lembrar dele). */
export async function forgetSoundFont(id: string): Promise<void> {
  await saveSettings(
    db,
    (s) => ({ ...s, soundfonts: knownFonts(s).filter((f) => f.id !== id) }),
    'global',
  );
}

/** Pede um arquivo e guarda neste aparelho. `null` se a pessoa cancelar. */
export async function addSoundFont(): Promise<SoundFont | null> {
  // celulares não conhecem a extensão e esconderiam o arquivo: lá, mostra todos
  const filter = platform().kind === 'desktop' || matchMedia('(pointer: fine)').matches;
  const file = await platform().openFile(filter ? ['.sf2', '.sf3'] : []);
  if (!file) return null;
  if (file.size > MAX_SOUNDFONT_MB * 1024 * 1024)
    throw new SoundFontError(`O arquivo passa do limite de ${MAX_SOUNDFONT_MB} MB.`);
  const data = await file.arrayBuffer();
  const font = await readSoundFont(file.name, data);
  try {
    await saveSoundFont(db, font, data);
  } catch {
    throw new SoundFontError(
      'Não foi possível guardar o arquivo. Verifique o espaço livre no aparelho.',
    );
  }
  const ref = { id: font.id, name: font.name.slice(0, 200), size: font.size };
  await saveSettings(
    db,
    (s) => ({ ...s, soundfonts: [...knownFonts(s).filter((f) => f.id !== ref.id), ref] }),
    'global',
  );
  return font;
}

export async function removeSoundFont(id: string): Promise<void> {
  if (parsed?.id === id) parsed = null;
  await deleteSoundFont(db, id);
}

// ------------------------------------------------------------ achar e carregar um som

/** Mesmo arquivo; senão, um de mesmo nome que tenha o som (outra versão do mesmo pacote). */
export function findSound(sound: ScoreSound, fonts: SoundFont[]): SoundFont | null {
  const name = sound.fileName.toLowerCase();
  return (
    fonts.find((f) => f.id === sound.file) ??
    fonts.find(
      (f) => f.name.toLowerCase() === name && f.presets.some((p) => p.key === sound.preset),
    ) ??
    null
  );
}

/** Último arquivo aberto, por alguns segundos: experimentar vários sons fica imediato. */
let parsed: { id: string; bank: Promise<BasicSoundBank> } | null = null;
let forget: ReturnType<typeof setTimeout> | undefined;

function openBank(id: string): Promise<BasicSoundBank> {
  if (parsed?.id !== id) {
    const bank = getSoundFontData(db, id).then((data) => {
      if (!data) throw new SoundFontError('O arquivo de sons não está mais neste aparelho.');
      return parse(data);
    });
    parsed = { id, bank };
    bank.catch(() => (parsed = null));
  }
  clearTimeout(forget);
  forget = setTimeout(() => (parsed = null), 20_000);
  return parsed!.bank;
}

/** Um arquivo só com o som pedido: é o que vai para a memória de quem toca. */
export async function extractSound(bank: BasicSoundBank, key: string): Promise<ArrayBuffer> {
  const { BasicSoundBank } = await import('spessasynth_core');
  const preset = bank.presets.find((p) => !p.isDrum && presetKey(p) === key);
  if (!preset) throw new SoundFontError('O arquivo de sons não tem mais este som.');
  const one = new BasicSoundBank('sf2');
  one.addCompletePresets([preset]);
  const copy = one.presets[0]!;
  copy.program = 0;
  copy.bankMSB = 0;
  copy.bankLSB = 0;
  return one.writeSF3();
}

const CACHE_BYTES = 48 * 1024 * 1024;
const cache = new Map<string, ArrayBuffer>();

async function loadSound(fontId: string, preset: string): Promise<ArrayBuffer> {
  const key = `${fontId}/${preset}`;
  const hit = cache.get(key);
  const data = hit ?? (await extractSound(await openBank(fontId), preset));
  // o mais recente vai para o fim; sai primeiro o que não é usado há mais tempo
  cache.delete(key);
  cache.set(key, data);
  let total = [...cache.values()].reduce((n, d) => n + d.byteLength, 0);
  for (const [k, d] of cache) {
    if (total <= CACHE_BYTES || k === key) break;
    cache.delete(k);
    total -= d.byteLength;
  }
  return data;
}

export function soundSource(sound: ScoreSound, fonts: SoundFont[]): SoundSource | undefined {
  const font = findSound(sound, fonts);
  if (!font) return undefined;
  return {
    key: `${font.id}/${sound.preset}`,
    load: () => loadSound(font.id, sound.preset),
  };
}

// ------------------------------------------------------------ telas

/** Arquivos deste aparelho; `undefined` enquanto carrega. */
export function useSoundFonts() {
  return useLiveQuery(() => listSoundFonts(db), []);
}

const NO_PARTS: ScorePart[] = [];

/** Liga os sons das partes ao player e diz quais arquivos faltam neste aparelho. */
export function useScoreSounds(player: ScorePlayer, parts: ScorePart[] = NO_PARTS) {
  const fonts = useSoundFonts();
  const { sources, missing } = useMemo(() => {
    const sources = new Map<string, SoundSource>();
    const missing = new Map<string, ScoreSound>();
    for (const p of fonts ? parts : NO_PARTS) {
      if (!p.sound) continue;
      const source = soundSource(p.sound, fonts!);
      if (source) sources.set(p.id, source);
      else missing.set(p.sound.file, p.sound);
    }
    return { sources, missing: [...missing.values()] };
  }, [fonts, parts]);
  useEffect(() => player.setSounds(sources), [player, sources]);
  return { fonts: fonts ?? [], missing };
}

/** Pede o arquivo e cuida de espera e erro; usado em todo botão de "adicionar arquivo". */
export function useAddSoundFont(onAdded?: (font: SoundFont) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setError(null);
    setBusy(true);
    try {
      const font = await addSoundFont();
      if (font) onAdded?.(font);
    } catch (e) {
      setError(e instanceof SoundFontError ? e.message : 'Não foi possível abrir o arquivo.');
    } finally {
      setBusy(false);
    }
  };
  return { add, busy, error };
}
