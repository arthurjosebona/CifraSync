/**
 * Texto com várias músicas e repertórios, para importar tudo de uma vez (RF-13).
 *
 *   === Título da música
 *   Artista: Fulano
 *   Tom: G
 *   Estilo: Pop
 *   Capotraste: 2
 *   BPM: 80
 *
 *   G        D
 *   Letra da música
 *
 *   === Repertório: Casamento
 *   Data: 20/02/2027
 *   1. Título da música
 *   2. Outra música | Fulano | D
 *   [Intervalo]
 */
import { autoFormat } from './format';
import { formatKey, parseKey } from './notes';

export interface BatchSong {
  title: string;
  artist: string;
  key: string | null;
  style: string;
  capo: number;
  bpm: number | null;
  content: string;
}

export type BatchItem =
  | { kind: 'moment'; label: string }
  | { kind: 'song'; title: string; artist: string; key: string | null };

export interface BatchSetlist {
  name: string;
  eventDate: string | null;
  items: BatchItem[];
}

export interface Batch {
  songs: BatchSong[];
  setlists: BatchSetlist[];
  issues: string[];
}

const HEADER_RE = /^\s*={3,}\s*([^=\s].*?)\s*=*\s*$/;
const SETLIST_RE = /^repert[oó]rio\s*:\s*(.+)$/i;
const FIELD_RE = /^\s*(artista|tom|estilo|capotraste|capo|bpm|data)\s*:\s*(.*?)\s*$/i;

/** Só é um lote se a primeira linha com texto for um "=== Título". */
export function isBatch(text: string): boolean {
  const first = text
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .find((l) => l.trim());
  return !!first && HEADER_RE.test(first);
}

/** Compara nomes sem diferenciar acentos, maiúsculas, pontuação nem espaços repetidos. */
export function looseName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function readKey(s: string): string | null {
  const k = parseKey(s);
  return k ? formatKey(k) : null;
}

function readDate(s: string): string | null {
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const iso = br ? `${br[3]}-${br[2]!.padStart(2, '0')}-${br[1]!.padStart(2, '0')}` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

function readInt(s: string, min: number, max: number): number | null {
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  return n >= min && n <= max ? n : null;
}

function readItem(line: string): BatchItem {
  const moment = /^\[(.+)\]$/.exec(line) ?? /^[—–]\s*(.+?)\s*[—–]$/.exec(line);
  if (moment) return { kind: 'moment', label: moment[1]!.trim().slice(0, 100) };
  const [first = '', ...rest] = line.split('|').map((p) => p.trim());
  let title = first;
  let artist = '';
  let key: string | null = null;
  for (const part of rest) {
    const k = readKey(part.replace(/^tom\s*:\s*/i, ''));
    if (k) key = k;
    else if (part) artist = part.replace(/^artista\s*:\s*/i, '');
  }
  // "1. Título (Artista) — G", como o app copia o repertório
  const suffix = /^(.+?)\s+—\s+(\S+)$/.exec(title);
  const suffixKey = suffix && readKey(suffix[2]!);
  if (suffix && suffixKey) {
    title = suffix[1]!;
    key ??= suffixKey;
  }
  return { kind: 'song', title, artist, key };
}

export function parseBatch(text: string): Batch {
  const out: Batch = { songs: [], setlists: [], issues: [] };
  const sections: { name: string; lines: string[] }[] = [];
  let before = false;
  for (const line of text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    const h = HEADER_RE.exec(line);
    if (h) sections.push({ name: h[1]!, lines: [] });
    else if (sections.length) sections.at(-1)!.lines.push(line);
    else if (line.trim()) before = true;
  }
  if (before) out.issues.push('O texto antes do primeiro "===" foi ignorado.');

  for (const { name, lines } of sections) {
    const setlist = SETLIST_RE.exec(name);
    const title = (setlist ? setlist[1]! : name).slice(0, 200).trim();
    const fields = new Map<string, string>();
    let i = 0;
    for (; i < lines.length; i++) {
      if (!lines[i]!.trim()) continue;
      const f = FIELD_RE.exec(lines[i]!);
      if (!f) break;
      const field = f[1]!.toLowerCase().replace('capotraste', 'capo');
      if (f[2]) fields.set(field, f[2]);
    }
    /** Lê um campo; se veio preenchido e não deu para entender, avisa. */
    const read = <T>(field: string, fn: (s: string) => T | null): T | null => {
      const raw = fields.get(field);
      if (raw === undefined) return null;
      const value = fn(raw);
      if (value === null) out.issues.push(`${title}: não entendi "${field}: ${raw}".`);
      return value;
    };

    if (setlist) {
      const items = lines
        .slice(i)
        .map((l) => l.trim())
        .filter(Boolean)
        .map(readItem);
      if (!items.length) out.issues.push(`${title}: repertório sem músicas.`);
      out.setlists.push({ name: title, eventDate: read('data', readDate), items });
      continue;
    }

    const formatted = autoFormat(lines.slice(i).join('\n'));
    if (!formatted.text.trim()) {
      out.issues.push(`${title}: sem cifra nem letra, ficou de fora.`);
      continue;
    }
    if (formatted.text.length > 100_000) {
      out.issues.push(`${title}: texto grande demais, ficou de fora.`);
      continue;
    }
    out.songs.push({
      title,
      artist: (fields.get('artista') ?? '').slice(0, 200).trim(),
      key: read('tom', readKey) ?? (formatted.report.key ? readKey(formatted.report.key) : null),
      style: (fields.get('estilo') ?? '').slice(0, 60).trim(),
      capo: read('capo', (s) => readInt(s.replace(/\s*[ªa]?\s*casa$/i, ''), 0, 11)) ?? 0,
      bpm: read('bpm', (s) => readInt(s, 20, 400)),
      content: formatted.text,
    });
  }
  return out;
}
