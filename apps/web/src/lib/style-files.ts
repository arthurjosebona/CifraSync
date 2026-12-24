/**
 * Arquivos de ritmo do usuário. Ficam só no aparelho, como os SoundFonts: a música guarda o nome
 * e a identificação, para achar o mesmo ritmo no aparelho de outra pessoa.
 */
import { parseStyle, type Style } from '@cifrasync/core';
import { listStyleFiles, saveStyleFiles, type StyleFile } from '@cifrasync/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';

import { platform } from '../platform';
import { db } from './data';
import { hashFile } from './playback-sync';
import { importSoundFont, SoundFontError } from './soundfont';

export const STYLE_EXTENSIONS = ['.sty', '.prs', '.sst', '.bcs', '.pcs', '.fps', '.pst'];
const SOUND_EXTENSIONS = ['.sf2', '.sf3'];
/** Arquivos reais têm até uns 200 KB. */
const MAX_STYLE_BYTES = 4 * 1024 * 1024;

const extension = (name: string) => /\.[^.]+$/.exec(name)?.[0].toLowerCase() ?? '';

export async function readStyleFile(file: File): Promise<StyleFile> {
  const data = await file.arrayBuffer();
  const style = parseStyle(data);
  const path = file.webkitRelativePath.split('/');
  return {
    id: await hashFile(data),
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 200),
    // a pasta escolhida em si não diz nada: vale a subpasta
    folder: path.length > 2 ? path.at(-2)! : '',
    time: `${style.time.num}/${style.time.den}`,
    bpm: style.bpm,
    sections: Object.keys(style.sections),
    data,
  };
}

export interface ImportResult {
  styles: StyleFile[];
  sounds: string[];
  failed: string[];
}

/** Guarda os ritmos e os arquivos de sons de uma lista; o que for de outro tipo é ignorado. */
export async function importFiles(files: File[]): Promise<ImportResult> {
  const out: ImportResult = { styles: [], sounds: [], failed: [] };
  for (const file of files) {
    const ext = extension(file.name);
    if (STYLE_EXTENSIONS.includes(ext)) {
      try {
        if (file.size > MAX_STYLE_BYTES) throw new Error('grande demais');
        out.styles.push(await readStyleFile(file));
      } catch {
        out.failed.push(file.name);
      }
    } else if (SOUND_EXTENSIONS.includes(ext)) {
      try {
        out.sounds.push((await importSoundFont(file)).name);
      } catch (e) {
        out.failed.push(e instanceof SoundFontError ? `${file.name} (${e.message})` : file.name);
      }
    }
  }
  if (out.styles.length) await saveStyleFiles(db, out.styles);
  return out;
}

export function importMessage(r: ImportResult): string {
  const parts = [
    r.styles.length ? `${r.styles.length} ${r.styles.length === 1 ? 'ritmo' : 'ritmos'}` : '',
    r.sounds.length
      ? `${r.sounds.length} ${r.sounds.length === 1 ? 'arquivo de sons' : 'arquivos de sons'}`
      : '',
  ].filter(Boolean);
  const added = parts.length
    ? `Adicionado: ${parts.join(' e ')}.`
    : 'Nenhum ritmo ou arquivo de sons encontrado.';
  if (!r.failed.length) return added;
  const some = r.failed.slice(0, 3).join(', ');
  return `${added} Não foi possível ler ${some}${r.failed.length > 3 ? ` e mais ${r.failed.length - 3}` : ''}.`;
}

/** Abre a escolha de uma pasta inteira (com as subpastas). */
function pickFolder(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.webkitdirectory = true;
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Celulares não escolhem pastas: lá, só arquivos soltos. */
export const canPickFolder = () =>
  platform().kind !== 'android' && matchMedia('(pointer: fine)').matches;

/** Pede arquivos ou uma pasta e cuida de espera e mensagem. */
export function useImportStyles(onAdded?: (styles: StyleFile[]) => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (folder: boolean) => {
    setMessage(null);
    const fine = platform().kind === 'desktop' || matchMedia('(pointer: fine)').matches;
    const files = folder
      ? await pickFolder()
      : await platform().openFiles(fine ? [...STYLE_EXTENSIONS, ...SOUND_EXTENSIONS] : []);
    if (!files.length) return;
    setBusy(true);
    try {
      const result = await importFiles(files);
      setMessage(importMessage(result));
      if (result.styles.length) onAdded?.(result.styles);
    } catch {
      setMessage('Não foi possível guardar os arquivos. Verifique o espaço livre no aparelho.');
    } finally {
      setBusy(false);
    }
  };
  return { addFiles: () => run(false), addFolder: () => run(true), busy, message };
}

/** Ritmos deste aparelho; `undefined` enquanto carrega. */
export const useStyleFiles = () => useLiveQuery(() => listStyleFiles(db), []);

/** O mesmo arquivo; senão, um de mesmo nome (outra versão dele). */
export function findStyle(
  wanted: { styleId: string; styleName: string },
  files: StyleFile[],
): StyleFile | undefined {
  const name = wanted.styleName.toLowerCase();
  return (
    files.find((f) => f.id === wanted.styleId) ?? files.find((f) => f.name.toLowerCase() === name)
  );
}

const opened = new Map<string, Style | null>();

/** Conteúdo do ritmo; null se o arquivo não puder ser lido. */
export function openStyle(file: StyleFile): Style | null {
  if (!opened.has(file.id)) {
    try {
      opened.set(file.id, parseStyle(file.data));
    } catch {
      opened.set(file.id, null);
    }
    // poucos bastam: o da música e os que estão sendo experimentados
    if (opened.size > 12) opened.delete(opened.keys().next().value!);
  }
  return opened.get(file.id) ?? null;
}
