import {
  BEAT_UNITS,
  beatToTick,
  bpmTimeMap,
  buildTimeline,
  checkScore,
  chordsAsText,
  emptyScore,
  isChord,
  lyricVerses,
  measureContexts,
  formatKey,
  NOTE_BASES,
  parseChordMarks,
  parseKey,
  parseScore,
  parseTime,
  parseVoices,
  pitchToMidi,
  pitchToStep,
  placeChords,
  removeChord,
  SCORE_CLEFS,
  SCORE_JUMPS,
  shiftChord,
  stepToPitch,
  stringifyScore,
  tickToBeat,
  type BeatUnit,
  type NoteBase,
  type Pitch,
  type PitchLetter,
  type Score,
  type ScoreClef,
  type ScoreElement,
  type ScoreIssue,
  type ScoreJump,
  type ScoreMeasure,
} from '@cifrasync/core';
import type { Song } from '@cifrasync/shared';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  ClipboardCopy,
  Copy,
  Delete,
  FileUp,
  Keyboard,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router';

import { ChordEntry } from '../components/score/ChordEntry';
import { Piano } from '../components/score/Piano';
import { RecordPanel } from '../components/score/RecordPanel';
import { RhythmMarksEditor } from '../components/RhythmMarksEditor';
import { ScoreSheet, type ScoreSheetApi, type SheetPick } from '../components/score/ScoreSheet';
import { Shortcuts } from '../components/score/Shortcuts';
import { MissingSounds, SoundPicker } from '../components/SoundPicker';
import { Button, Field, IconButton, Input, Select, Textarea } from '../components/ui';
import aiTemplate from '../content/partitura-template-ia.md?raw';
import { useSong } from '../lib/data';
import { useCanEditSong, useSongShared } from '../lib/groups';
import { handOverFiles, takeFiles } from '../lib/pending-files';
import {
  barsAreEmpty,
  changeBars,
  clearBars,
  clearChords,
  copyBars,
  copyNotes,
  deleteBars,
  duplicateBars,
  pasteBars,
  pasteNotes,
  readClipboard,
  writeClipboard,
  type Bars,
} from '../lib/score-clipboard';
import {
  addPart,
  getElements,
  insertElement,
  insertMeasure,
  insertTuplet,
  keyAccidental,
  moveCaret,
  patchMeasure,
  pitchFromLetter,
  pitchFromMidi,
  rangeBetween,
  removeElement,
  removeElements,
  removePart,
  samePos,
  silenceElements,
  updateElement,
  updateElements,
  type Caret,
  type EditResult,
  type NotePos,
} from '../lib/score-edit';
import { ScorePlayer } from '../lib/score-player';
import { saveEdited, useFastSync } from '../lib/song-edit';
import { soundName } from '../lib/sound-catalog';
import { soundSource, useScoreSounds } from '../lib/soundfont';
import { platform } from '../platform';

/** Símbolos da fonte musical (Bravura/SMuFL), a mesma do desenho da partitura. */
const GLYPH: Record<NoteBase, string> = {
  1: '\uE1D2',
  2: '\uE1D3',
  4: '\uE1D5',
  8: '\uE1D7',
  16: '\uE1D9',
  32: '\uE1DB',
};
const BASE_NAME: Record<NoteBase, string> = {
  1: 'Semibreve',
  2: 'Mínima',
  4: 'Semínima',
  8: 'Colcheia',
  16: 'Semicolcheia',
  32: 'Fusa',
};
const CLEF_NAME: Record<ScoreClef, string> = {
  treble: 'Sol',
  treble8: 'Sol 8ª abaixo',
  bass: 'Fá',
  alto: 'Dó (3ª linha)',
  tenor: 'Dó (4ª linha)',
};
const BEAT_NAME: Record<BeatUnit, string> = {
  '2': 'Mínima',
  '2.': 'Mínima pontuada',
  '4': 'Semínima',
  '4.': 'Semínima pontuada',
  '8': 'Colcheia',
};

/** Compassos inteiros selecionados: de onde partiu e até onde vai. */
interface BarSelection {
  anchor: number;
  head: number;
  /** Acabaram de ser colados: colar de novo continua depois deles. */
  pasted?: boolean;
}
interface ChordSelection {
  measure: number;
  index: number;
}
interface ChordTyping {
  measure: number;
  text: string;
  select: [number, number];
  /** Onde o campo aparece, em ticks do compasso. */
  tick: number;
  /** Tempo clicado: lugar da próxima cifra nova. */
  at?: number;
}

type Tab = 'notas' | 'gravar' | 'compasso' | 'partitura' | 'json';
const TABS: { id: Tab; label: string }[] = [
  { id: 'notas', label: 'Notas' },
  { id: 'gravar', label: 'Gravar' },
  { id: 'compasso', label: 'Compasso' },
  { id: 'partitura', label: 'Partitura' },
  { id: 'json', label: 'JSON / IA' },
];

function Key({
  label,
  on = false,
  disabled,
  onClick,
  children,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border px-2 text-sm disabled:opacity-40 ${on ? 'border-accent bg-accent text-accent-contrast' : 'border-border bg-surface hover:bg-surface-2'}`}
    >
      {children}
    </button>
  );
}

const Glyph = ({ children }: { children: ReactNode }) => (
  <span className="score-glyph" aria-hidden>
    {children}
  </span>
);

/** Campo de texto que só confirma ao sair ou apertar Enter (um passo de "desfazer" por edição). */
function CommitInput({
  value,
  onCommit,
  ...props
}: {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: 'numeric';
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <Input
      {...props}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
      }}
    />
  );
}

function Issues({ issues, onGo }: { issues: ScoreIssue[]; onGo: (measure: number) => void }) {
  if (!issues.length) return null;
  return (
    <ul className="max-h-40 overflow-y-auto rounded-lg border border-border p-2 text-sm">
      {issues.map((x, i) => (
        <li key={i} className={x.level === 'error' ? 'text-danger' : ''}>
          {x.measure !== undefined ? (
            <button type="button" className="text-left underline" onClick={() => onGo(x.measure!)}>
              Compasso {x.measure + 1}
            </button>
          ) : (
            'Partitura'
          )}
          : {x.message}
        </li>
      ))}
    </ul>
  );
}

export default function PartituraEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const song = useSong(id);
  const canEdit = useCanEditSong(song);
  useFastSync(useSongShared(id));
  /** A música como estava ao abrir: ao salvar, é o que separa as minhas mudanças das dos outros. */
  const [opened, setOpened] = useState<Song | null>(null);

  const [history, setHistory] = useState<{ past: Score[]; now: Score; future: Score[] } | null>(
    null,
  );
  const [bpm, setBpm] = useState(90);
  const [dirty, setDirty] = useState(false);
  const [caret, setCaret] = useState<Caret>({ measure: 0, part: 'melodia', voice: 0, index: -1 });
  /** Seleção de várias notas (na pauta e voz do cursor), com o ponto de onde ela partiu. */
  const [multi, setMulti] = useState<{ anchor: NotePos; items: NotePos[] } | null>(null);
  const [barSel, setBarSel] = useState<BarSelection | null>(null);
  const [chordSel, setChordSel] = useState<ChordSelection | null>(null);
  const [typing, setTyping] = useState<ChordTyping | null>(null);
  /** O compasso do cursor já foi aberto: clicar numa nota dele escolhe só a nota. */
  const [entered, setEntered] = useState(false);
  const [help, setHelp] = useState(false);
  /** Para tela de toque: cada toque estende a seleção, como o Shift+clique. */
  const [selecting, setSelecting] = useState(false);
  const [inserting, setInserting] = useState(true);
  const [base, setBase] = useState<NoteBase>(4);
  const [dots, setDots] = useState(0);
  const [chordMode, setChordMode] = useState(false);
  const [tab, setTab] = useState<Tab>('notas');
  const [open, setOpen] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [json, setJson] = useState<string | null>(null);
  const [jsonIssues, setJsonIssues] = useState<ScoreIssue[]>([]);
  const [playing, setPlaying] = useState(false);
  const [counting, setCounting] = useState(false);
  /** O que aparece enquanto uma gravação está em andamento. */
  const [live, setLive] = useState<Score | null>(null);
  const [player] = useState(() => new ScorePlayer());
  /** Parte cujo som está sendo escolhido. */
  const [soundOf, setSoundOf] = useState<string | null>(null);
  const sheet = useRef<ScoreSheetApi>(null);
  const leaving = useRef(false);

  // carrega uma vez: mudanças do sync não atropelam a edição em andamento
  if (song && !history) {
    const parsed = song.score ? parseScore(song.score).score : null;
    const first =
      parsed ??
      emptyScore({
        title: song.title,
        artist: song.artist,
        key: song.key ?? 'C',
        bpm: song.bpm ?? 90,
      });
    setOpened(song);
    setHistory({ past: [], now: first, future: [] });
    setBpm(song.bpm ?? first.bpm);
    setCaret((c) => ({ ...c, part: first.parts[0]!.id }));
  }
  const score = history?.now;

  useEffect(() => {
    player.listen((s) => {
      setPlaying(s.playing);
      setCounting(s.counting);
    }, setMessage);
    return () => player.dispose();
  }, [player]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const blocker = useBlocker(() => dirty && !leaving.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (confirm('Sair sem salvar a partitura?')) blocker.proceed();
    else {
      takeFiles(); // desistiu também de importar os arquivos escolhidos
      blocker.reset();
    }
  }, [blocker]);

  const issues = useMemo(() => (score ? checkScore(score) : []), [score]);
  const marked = useMemo(
    () => multi?.items.map((p) => ({ ...p, part: caret.part, voice: caret.voice })),
    [multi, caret.part, caret.voice],
  );
  const contexts = useMemo(() => (score ? measureContexts(score) : []), [score]);
  const bars = useMemo<Bars | null>(
    () =>
      barSel && {
        from: Math.min(barSel.anchor, barSel.head),
        to: Math.max(barSel.anchor, barSel.head),
      },
    [barSel],
  );
  /** O que os comandos de compasso atingem: a seleção ou o compasso do cursor. */
  const target: Bars = bars ?? { from: caret.measure, to: caret.measure };

  // ------------------------------------------------------------ edição
  const commit = (next: Score) => {
    if (!history || next === history.now) return;
    player.stop();
    setHistory({ past: [...history.past.slice(-99), history.now], now: next, future: [] });
    setDirty(true);
    setMulti(null);
  };
  const unselect = () => {
    setMulti(null);
    setBarSel(null);
    setChordSel(null);
  };
  /** Põe o cursor num lugar e desfaz as seleções. */
  const place = (c: Caret, enter = true) => {
    setCaret(c);
    unselect();
    setEntered(enter);
  };
  const clamp = (s: Score) => {
    unselect();
    setTyping(null);
    setCaret((c) => ({
      ...c,
      measure: Math.min(c.measure, s.measures.length - 1),
      part: s.parts.some((p) => p.id === c.part) ? c.part : s.parts[0]!.id,
      index: -1,
    }));
  };
  const undo = () => {
    const prev = history?.past.at(-1);
    if (!history || !prev) return;
    setHistory({
      past: history.past.slice(0, -1),
      now: prev,
      future: [history.now, ...history.future],
    });
    clamp(prev);
  };
  const redo = () => {
    const next = history?.future[0];
    if (!history || !next) return;
    setHistory({
      past: [...history.past, history.now],
      now: next,
      future: history.future.slice(1),
    });
    clamp(next);
  };

  const selected = score ? getElements(score, caret)[caret.index] : undefined;
  const { fonts, missing } = useScoreSounds(player, score?.parts);
  const picking = score?.parts.find((p) => p.id === soundOf);
  const keyNow = contexts[caret.measure]?.key ?? 'C';

  /** Seleciona compassos inteiros; o cursor fica no fim do último, pronto para continuar. */
  const selectBars = (sel: BarSelection, s = score, part = caret.part) => {
    if (!s) return;
    unselect();
    const at = { measure: sel.head, part, voice: 0 };
    setCaret({ ...at, index: getElements(s, at).length - 1 });
    setBarSel(sel);
    setInserting(true);
  };
  const extendBars = (head: number) => {
    if (!score) return;
    const to = Math.max(0, Math.min(score.measures.length - 1, head));
    selectBars({ anchor: barSel?.anchor ?? caret.measure, head: to });
  };
  /** Grava uma mudança feita em compassos inteiros e deixa `now` selecionado. */
  const applyBars = (next: Score, now: Bars, pasted = false) => {
    commit(next);
    selectBars({ anchor: now.from, head: now.to, pasted }, next);
  };

  // --- cifras
  const chordsOf = (measure: number) =>
    parseChordMarks(score?.measures[measure]?.chords).sort((a, b) => a.beat - b.beat);
  const selectChord = (sel: ChordSelection) => {
    place({ ...caret, measure: sel.measure, index: -1 });
    setChordSel(sel);
  };
  /** Abre o campo de digitar as cifras. `index`: já com essa cifra marcada para trocar. */
  const typeChords = (
    measure: number,
    o: { tick?: number; index?: number; text?: string } = {},
  ) => {
    if (!score?.measures[measure] || live) return;
    const { time } = contexts[measure] ?? contexts[0]!;
    const marks = chordsOf(measure);
    const names = marks.map((c) => c.text);
    const mark = o.index === undefined ? undefined : marks[o.index];
    setMessage(null);
    if (mark) {
      const start = names.slice(0, o.index).join(' ').length + (o.index ? 1 : 0);
      const name = o.text ?? mark.text;
      names[o.index!] = name;
      setTyping({
        measure,
        text: names.join(' '),
        select: [o.text === undefined ? start : start + name.length, start + name.length],
        tick: beatToTick(mark.beat, time),
      });
      return;
    }
    // já tem cifra: o cursor espera a próxima depois dela
    const text = names.length ? `${names.join(' ')} ` : '';
    const beat = o.tick === undefined ? undefined : Math.round(tickToBeat(o.tick, time));
    setTyping({
      measure,
      text,
      select: [text.length, text.length],
      tick: 0,
      ...(names.length && beat && beat <= time.num ? { at: beat } : {}),
    });
  };
  const commitChords = (t: ChordTyping, text: string, go: 0 | 1 | -1) => {
    setTyping(null);
    if (!score) return;
    const current = score.measures[t.measure]?.chords;
    let next = score;
    if (text.trim() !== chordsAsText(current)) {
      const chords = placeChords(text, current, contexts[t.measure]!.time, t.at);
      next = patchMeasure(score, t.measure, { chords });
      commit(next);
      const unknown = parseChordMarks(chords).filter((c) => !isChord(c.text));
      setMessage(
        unknown.length
          ? `Não reconheci como acorde: ${unknown.map((c) => c.text).join(', ')}. Ficou como você digitou.`
          : null,
      );
    }
    const to = t.measure + go;
    const inside = to >= 0 && to < score.measures.length ? to : t.measure;
    selectBars({ anchor: inside, head: inside }, next);
    if (go && inside === to) typeChords(to);
  };
  const deleteChord = () => {
    if (!score || !chordSel) return;
    const { measure, index } = chordSel;
    commit(
      patchMeasure(score, measure, { chords: removeChord(score.measures[measure]!.chords, index) }),
    );
    const left = chordsOf(measure).length - 1;
    // a próxima cifra do compasso fica selecionada; sem nenhuma, nada fica (nem a nota)
    if (left > 0) selectChord({ measure, index: Math.min(index, left - 1) });
    else place({ ...caret, measure, index: -1 });
  };
  const moveChord = (by: 1 | -1) => {
    if (!score || !chordSel) return;
    const { measure, index } = chordSel;
    const old = score.measures[measure]!.chords;
    const chords = shiftChord(old, index, by, contexts[measure]!.time);
    if (chords !== old) commit(patchMeasure(score, measure, { chords }));
  };
  const nextChord = (dir: 1 | -1) => {
    if (!score || !chordSel) return;
    const all = score.measures.flatMap((_, measure) =>
      chordsOf(measure).map((_, index) => ({ measure, index })),
    );
    const at = all.findIndex((c) => c.measure === chordSel.measure && c.index === chordSel.index);
    const to = all[at + dir];
    if (to) selectChord(to);
  };

  const apply = (r: EditResult, sound = false) => {
    setMessage(r.error ?? null);
    if (r.error) return;
    commit(r.score);
    // escrever não abre o compasso: o primeiro clique nele ainda pega o compasso todo
    place(r.caret, entered && !bars && r.caret.measure === caret.measure);
    const e = sound ? getElements(r.score, r.caret)[r.caret.index] : undefined;
    if (!e?.pitches.length) return;
    const p = r.score.parts.find((x) => x.id === r.caret.part);
    void player.preview(
      e.pitches.map(pitchToMidi),
      p?.instrument ?? 'piano',
      p?.sound && soundSource(p.sound, fonts),
    );
  };

  /** Muda a nota do cursor ou, havendo seleção, todas as notas dela. */
  const change = (fn: (e: ScoreElement) => ScoreElement, sound = false) => {
    if (!score) return;
    if (bars) return commit(changeBars(score, bars, fn));
    if (!multi) return apply(updateElement(score, caret, fn), sound);
    const r = updateElements(score, caret, multi.items, fn);
    apply(r);
    // se alguma figura foi consumida, as posições selecionadas já são de outras notas
    const count = (s: Score, measure: number) => getElements(s, { ...caret, measure }).length;
    const same = multi.items.every((p) => count(score, p.measure) === count(r.score, p.measure));
    if (same) setMulti(multi);
  };
  const items: NotePos[] = bars ? [] : (multi?.items ?? (selected ? [caret] : []));
  const anySelected = !!bars || items.length > 0;
  const select = (anchor: NotePos, list: NotePos[], at: NotePos) => {
    const sorted = [...list].sort((a, b) => a.measure - b.measure || a.index - b.index);
    place({ ...caret, measure: at.measure, index: at.index });
    setMulti(sorted.length ? { anchor, items: sorted } : null);
    setInserting(false);
  };
  const extendTo = (at: NotePos) => {
    if (!score) return;
    const anchor = multi?.anchor ?? { measure: caret.measure, index: caret.index };
    select(anchor, rangeBetween(score, caret, anchor, at), at);
  };
  const selectAll = () => {
    if (score) selectBars({ anchor: 0, head: score.measures.length - 1 });
  };
  const pick = (p: SheetPick) => {
    if (!score || live) return;
    const voice = p.note?.voice ?? 0;
    const sameLine = p.part === caret.part && (!p.note || voice === caret.voice);
    const at = { measure: p.measure, part: p.part, voice, index: p.note?.index ?? -1 };
    setMessage(null);
    if (p.shift || selecting) {
      // a partir de uma nota, estende por notas; a partir de um compasso, por compassos
      if (!bars && entered && selected && p.note && sameLine) extendTo(at);
      else extendBars(p.measure);
      return;
    }
    if (p.chord !== null) {
      selectChord({ measure: p.measure, index: p.chord });
      return;
    }
    if (p.ctrl && sameLine && p.note) {
      const rest = items.filter((x) => !samePos(x, at));
      const list = rest.length < items.length ? rest : [...items, at];
      // tirou esta da seleção: o cursor fica numa que continua marcada
      select(at, list, list.includes(at) ? at : (list.at(-1) ?? at));
      return;
    }
    // primeiro clique: o compasso inteiro; clicando de novo numa nota dele, só a nota
    const active = bars
      ? bars.from === bars.to && bars.from === p.measure
      : entered && caret.measure === p.measure;
    if (!active || !p.note) {
      selectBars({ anchor: p.measure, head: p.measure }, score, p.part);
      return;
    }
    place(at);
    setInserting(false);
  };
  const double = (p: SheetPick) => {
    if (p.shift || p.ctrl || selecting) return;
    typeChords(p.measure, p.chord === null ? { tick: p.tick } : { index: p.chord });
  };

  const copy = () => {
    if (!score || !anySelected) {
      setMessage('Selecione um compasso ou as notas para copiar.');
      return false;
    }
    if (bars) {
      writeClipboard(copyBars(score, bars));
      const n = bars.to - bars.from + 1;
      setMessage(n === 1 ? '1 compasso copiado.' : `${n} compassos copiados.`);
      return true;
    }
    const clip = copyNotes(score, caret, items);
    writeClipboard(clip);
    const n = clip.kind === 'notes' ? clip.elements.length : 0;
    setMessage(n === 1 ? '1 figura copiada.' : `${n} figuras copiadas.`);
    return true;
  };
  const cut = () => {
    if (!score || !copy()) return;
    if (bars) return applyBars(clearBars(score, bars, true), bars);
    // vira pausa: o resto não sai do lugar e colar ali mesmo devolve o que havia
    apply(silenceElements(score, caret, items));
    setInserting(false);
  };
  /** `insert`: em compassos novos, sem escrever por cima. */
  const paste = (insert = false) => {
    if (!score) return;
    const clip = readClipboard();
    if (!clip) return setMessage('Nada copiado ainda.');
    if (clip.kind === 'bars') {
      const at = insert || barSel?.pasted ? target.to + 1 : target.from;
      let room = score;
      if (insert) for (const _ of clip.bars) room = insertMeasure(room, target.to);
      const r = pasteBars(room, at, clip.bars);
      setMessage(r.error ?? null);
      if (!r.error) applyBars(r.score, r.bars, true);
      return;
    }
    const at = bars
      ? { ...caret, measure: bars.from, index: 0 }
      : multi
        ? { ...caret, ...multi.items[0]! }
        : caret;
    const r = pasteNotes(score, at, clip, !!bars || !!multi || !inserting);
    apply(r);
    // colar de novo continua dali
    if (!r.error) setInserting(true);
  };
  const duplicate = () => {
    if (!score) return;
    const r = duplicateBars(score, target);
    applyBars(r.score, r.bars);
  };
  const removeBars = () => {
    if (!score) return;
    const next = deleteBars(score, target);
    commit(next);
    const at = Math.min(target.from, next.measures.length - 1);
    selectBars({ anchor: at, head: at }, next);
  };
  const eraseChords = () => {
    if (!score) return;
    commit(clearChords(score, target));
    setChordSel(null);
    setMessage('Cifras apagadas; as notas ficaram.');
  };
  /** Limpa os compassos: primeiro as notas; se já não há nota, as cifras. */
  const emptyBars = (range: Bars) => {
    if (!score) return;
    const chords = score.measures.slice(range.from, range.to + 1).some((m) => m.chords);
    if (chords && barsAreEmpty(score, range)) return eraseChords();
    applyBars(clearBars(score, range), range);
    setMessage(
      chords ? 'Notas apagadas; as cifras ficaram. Delete de novo apaga as cifras.' : null,
    );
  };
  const erase = () => {
    if (chordSel) return deleteChord();
    if (bars) return emptyBars(bars);
    if (score) apply(multi ? removeElements(score, caret, items) : removeElement(score, caret));
  };
  const silence = () => {
    if (chordSel) return deleteChord();
    if (bars) return emptyBars(bars);
    if (score && items.length) apply(silenceElements(score, caret, items));
  };

  /** Última nota antes do cursor, para escolher a oitava mais próxima. */
  const previousPitch = (): Pitch | null => {
    if (!score) return null;
    for (let m = caret.measure; m >= 0; m--) {
      const els = getElements(score, { ...caret, measure: m });
      const upTo = m === caret.measure ? caret.index : els.length - 1;
      for (let i = upTo; i >= 0; i--) if (els[i]?.pitches[0]) return els[i]!.pitches[0]!;
    }
    const clef = score.parts.find((p) => p.id === caret.part)?.clef;
    return clef === 'bass' ? stepToPitch(3 * 7 + 1) : null;
  };

  const enterPitch = (pitch: Pitch) => {
    if (!score) return;
    if (chordMode && selected?.pitches.length) {
      const midi = pitchToMidi(pitch);
      const has = selected.pitches.some((p) => pitchToMidi(p) === midi);
      const pitches = has
        ? selected.pitches.filter((p) => pitchToMidi(p) !== midi)
        : [...selected.pitches, pitch].sort((a, b) => pitchToMidi(a) - pitchToMidi(b));
      if (pitches.length)
        apply(
          updateElement(score, caret, (e) => ({ ...e, pitches })),
          true,
        );
      return;
    }
    if (!inserting && selected)
      apply(
        updateElement(score, caret, (e) => ({ ...e, pitches: [pitch] })),
        true,
      );
    else apply(insertElement(score, caret, { pitches: [pitch], base, dots }), true);
  };
  const enterRest = () => {
    if (!score) return;
    if (!inserting && selected)
      apply(updateElement(score, caret, (e) => ({ ...e, pitches: [], tie: false })));
    else apply(insertElement(score, caret, { pitches: [], base, dots }));
  };
  const chooseBase = (b: NoteBase) => {
    setBase(b);
    if (!inserting && selected) change((e) => ({ ...e, base: b }));
  };
  const toggleDot = () => {
    const next = (!inserting && selected ? selected.dots : dots) ? 0 : 1;
    setDots(next);
    if (!inserting && selected) change((e) => ({ ...e, dots: next }));
  };
  const setAccidental = (acc: number) => {
    change((e) => ({ ...e, pitches: e.pitches.map((p) => ({ ...p, acc })) }), true);
  };
  const shiftPitch = (steps: number) => {
    change(
      (e) => ({
        ...e,
        pitches: e.pitches.map((p) => {
          const moved = stepToPitch(Math.max(0, Math.min(62, pitchToStep(p) + steps)));
          return { ...moved, acc: steps % 7 ? keyAccidental(keyNow, moved.letter) : p.acc };
        }),
      }),
      true,
    );
  };
  const move = (dir: 1 | -1) => {
    if (!score) return;
    if (chordSel) return nextChord(dir);
    if (!bars) return place(moveCaret(score, caret, dir));
    // sai da seleção por uma das pontas, na nota
    const at = { ...caret, measure: dir < 0 ? bars.from : bars.to };
    place({ ...at, index: dir < 0 ? 0 : getElements(score, at).length - 1 });
    setInserting(false);
  };
  const patch = (p: Partial<ScoreMeasure>) => {
    if (score) commit(patchMeasure(score, caret.measure, p));
  };

  const togglePlay = () => {
    if (!score) return;
    if (player.isPlaying()) {
      player.pause();
      sheet.current?.setCursor(null);
      return;
    }
    const timeline = buildTimeline(score);
    player.setCountIn(0);
    player.setVolumes({ parts: {}, click: 0, audio: 0 });
    player.setScore(
      timeline,
      bpmTimeMap(score, timeline, bpm),
      Object.fromEntries(score.parts.map((p) => [p.id, p.instrument])),
    );
    const from = timeline.bars.find((b) => b.measure === target.from);
    player.seekTick(from?.start ?? 0);
    void player.play();
  };
  useEffect(() => {
    if (!playing || !score || live) return;
    const timeline = buildTimeline(score);
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const tick = Math.max(0, player.getTick());
      const b = timeline.bars.findLast((x) => x.start <= tick);
      if (b) sheet.current?.setCursor({ measure: b.measure, tick: tick - b.start });
    };
    draw();
    const api = sheet.current;
    return () => {
      cancelAnimationFrame(frame);
      api?.setCursor(null);
    };
  }, [playing, player, score, live]);

  const save = async () => {
    if (!score || !song || !opened) return;
    const key = parseKey(score.key);
    const saved = await saveEdited(opened, {
      bpm,
      // na música só de partitura, o tom dela é o da música (aparece na lista e no repertório)
      ...(!song.content.trim() && key ? { key: formatKey(key) } : {}),
      score: stringifyScore(score),
    });
    if (!saved) return;
    leaving.current = true;
    setDirty(false);
    navigate(`/partitura/${song.id}`, { replace: true });
  };

  const applyJson = (text: string) => {
    const r = parseScore(text);
    setJsonIssues(r.issues);
    if (!r.score) return;
    commit(r.score);
    clamp(r.score);
    if (!song?.bpm || !song.score) setBpm(Math.round(r.score.bpm));
    setJson(null);
    setMessage(
      r.issues.length
        ? `Partitura carregada com ${r.issues.length} ponto(s) para conferir.`
        : 'Partitura carregada sem problemas.',
    );
  };

  // ------------------------------------------------------------ teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || live) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod) {
        if (k === 's') void save();
        else if (k === 'z' && !e.shiftKey) undo();
        else if (k === 'y' || (k === 'z' && e.shiftKey)) redo();
        else if (k === 'c') copy();
        else if (k === 'x') cut();
        else if (k === 'v') paste(e.shiftKey);
        else if (k === 'a') selectAll();
        else if (k === 'd') duplicate();
        else if (k === 'k') typeChords(target.from, chordSel ?? {});
        else if (k === 'delete') eraseChords();
        else if (k === 'backspace') removeBars();
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) {
        if (!chordSel || (k !== 'arrowleft' && k !== 'arrowright')) return;
        moveChord(k === 'arrowleft' ? -1 : 1);
      } else if (/^[a-g]$/.test(k) && chordSel)
        // com uma cifra selecionada, digitar troca a cifra
        typeChords(chordSel.measure, { index: chordSel.index, text: k.toUpperCase() });
      else if (/^[a-g]$/.test(k))
        enterPitch(pitchFromLetter(k.toUpperCase() as PitchLetter, keyNow, previousPitch()));
      else if (/^[1-6]$/.test(k)) chooseBase(NOTE_BASES[Number(k) - 1]!);
      else if (k === 'r' || k === '0') enterRest();
      else if (k === '.') toggleDot();
      else if (k === 'arrowup') shiftPitch(e.shiftKey ? 7 : 1);
      else if (k === 'arrowdown') shiftPitch(e.shiftKey ? -7 : -1);
      else if (k === 'arrowleft' || k === 'arrowright') {
        const dir = k === 'arrowleft' ? -1 : 1;
        if (e.shiftKey && bars) extendBars(barSel!.head + dir);
        else if (e.shiftKey && score && !chordSel) extendTo(moveCaret(score, caret, dir));
        else move(dir);
      } else if (k === 'backspace') erase();
      else if (k === 'delete') silence();
      else if (k === 'escape') unselect();
      else if (k === 'k') typeChords(target.from, chordSel ?? {});
      else if (k === 'enter' && chordSel && tag !== 'BUTTON')
        typeChords(chordSel.measure, chordSel);
      else if (k === '?') setHelp(!help);
      else if (k === '#') setAccidental(1);
      else if (k === '-') setAccidental(-1);
      else if (k === '=') setAccidental(0);
      else if (k === ' ' && tag !== 'BUTTON') togglePlay();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ------------------------------------------------------------ render
  if (song === undefined) return null;
  if (!song || !score) return <p className="p-8">Música não encontrada.</p>;
  if (canEdit === undefined) return null;
  if (!canEdit)
    return (
      <p className="p-8">
        Só quem criou esta música pode mudar a partitura. Para o grupo todo editar, o repertório
        precisa estar aberto para edição.
      </p>
    );
  if (!song.score && song.content.trim())
    return (
      <p className="p-8">
        Esta música já tem cifra. Para a partitura, crie outra música em “Nova música”.
      </p>
    );

  const measure = score.measures[caret.measure]!;
  const part = score.parts.find((p) => p.id === caret.part) ?? score.parts[0]!;
  const voiceCount = parseVoices(measure.notes[part.id]).voices.length;
  const verses = lyricVerses(measure.lyrics?.[part.id]);
  const activeBase = !inserting && selected ? selected.base : base;
  const activeDots = !inserting && selected ? selected.dots : dots;
  const goTo = (m: number) => place({ ...caret, measure: m, index: -1 });
  const flag = (k: keyof ScoreMeasure, label: string) => (
    <label key={k} className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={!!measure[k]}
        onChange={(e) => patch({ [k]: e.target.checked })}
        className="size-5 accent-(--accent)"
      />
      {label}
    </label>
  );

  return (
    <div className="flex h-full flex-col bg-bg">
      <header
        data-bottom-bar
        className="flex shrink-0 items-center gap-1 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]"
      >
        <IconButton label="Voltar" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-5" />
        </IconButton>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{song.title}</h1>
        <IconButton label="Desfazer" disabled={!history?.past.length || !!live} onClick={undo}>
          <Undo2 className="size-5" />
        </IconButton>
        <IconButton label="Refazer" disabled={!history?.future.length || !!live} onClick={redo}>
          <Redo2 className="size-5" />
        </IconButton>
        <IconButton
          label={playing ? 'Pausar' : 'Ouvir a partir deste compasso'}
          disabled={!!live}
          onClick={togglePlay}
        >
          {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
        </IconButton>
        <Button variant="primary" disabled={!!live} onClick={() => void save()}>
          <Save className="size-4" aria-hidden />
          Salvar
        </Button>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-1 py-2 md:px-6">
        <ScoreSheet
          ref={sheet}
          score={live ?? score}
          selected={
            live
              ? null
              : {
                  measure: caret.measure,
                  note: caret.index >= 0 && !multi && !bars ? { ...caret } : null,
                }
          }
          multi={live ? undefined : marked}
          bars={live ? null : bars}
          chord={live ? null : chordSel}
          overlay={
            typing && {
              measure: typing.measure,
              tick: typing.tick,
              content: (
                <ChordEntry
                  key={`${typing.measure}|${typing.text}|${typing.select}`}
                  measure={typing.measure}
                  text={typing.text}
                  select={typing.select}
                  onCommit={(text, go) => commitChords(typing, text, go)}
                  onCancel={() => setTyping(null)}
                />
              ),
            }
          }
          onPick={pick}
          onDouble={double}
          onDrag={(from, to) => {
            if (!live) selectBars({ anchor: from, head: to });
          }}
        />
        <div className="p-3">
          <Button
            disabled={!!live}
            onClick={() => {
              commit(insertMeasure(score, score.measures.length - 1));
              goTo(score.measures.length);
            }}
          >
            <Plus className="size-4" aria-hidden />
            Compasso no fim
          </Button>
        </div>
      </main>

      <section
        aria-label="Ferramentas"
        className="shrink-0 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto max-w-5xl px-3">
          <div className="flex items-center gap-1 py-1">
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  disabled={!!live}
                  onClick={() => {
                    setTab(t.id);
                    setOpen(true);
                  }}
                  className={`min-h-10 rounded-lg px-2 text-sm whitespace-nowrap sm:px-3 ${tab === t.id ? 'bg-surface-2 font-medium' : 'text-muted'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {issues.length > 0 && (
              <button
                type="button"
                title="Compassos para conferir"
                onClick={() => {
                  setTab('json');
                  setOpen(true);
                }}
                className="flex min-h-10 items-center gap-1 px-2 text-sm text-danger"
              >
                <TriangleAlert className="size-4" aria-hidden />
                {issues.length}
              </button>
            )}
            <IconButton
              label={help ? 'Fechar atalhos' : 'Atalhos (?)'}
              aria-expanded={help}
              disabled={!!live}
              onClick={() => {
                setHelp(!help);
                setOpen(true);
              }}
            >
              <Keyboard className="size-5" />
            </IconButton>
            <IconButton
              label={open ? 'Recolher ferramentas' : 'Abrir ferramentas'}
              disabled={!!live}
              onClick={() => setOpen(!open)}
            >
              {open ? <ChevronDown className="size-5" /> : <ChevronUp className="size-5" />}
            </IconButton>
          </div>

          {message && (
            <p role="status" className="pb-1 text-sm text-muted">
              {message}
            </p>
          )}

          {open && (
            <div className="max-h-[48vh] overflow-y-auto pb-3">
              {help && (
                <div className="mb-3 rounded-lg border border-border p-3">
                  <Shortcuts />
                </div>
              )}
              {tab === 'notas' && (
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <Key
                      label="Inserir notas novas"
                      on={inserting}
                      onClick={() => setInserting(true)}
                    >
                      Inserir
                    </Key>
                    <Key
                      label="Trocar a nota selecionada"
                      on={!inserting}
                      onClick={() => {
                        setInserting(false);
                        setBarSel(null);
                      }}
                    >
                      Editar
                    </Key>
                    <span className="mx-1 h-8 border-l border-border" />
                    {NOTE_BASES.map((b, i) => (
                      <Key
                        key={b}
                        label={`${BASE_NAME[b]} (tecla ${i + 1})`}
                        on={activeBase === b}
                        onClick={() => chooseBase(b)}
                      >
                        <Glyph>{GLYPH[b]}</Glyph>
                      </Key>
                    ))}
                    <Key label="Ponto de aumento (tecla .)" on={activeDots > 0} onClick={toggleDot}>
                      <Glyph>{'\uE1E7'}</Glyph>
                    </Key>
                    <Key label="Pausa (tecla R)" onClick={enterRest}>
                      Pausa
                    </Key>
                    <Key
                      label="Tercina com a figura escolhida"
                      onClick={() => apply(insertTuplet(score, caret, base))}
                    >
                      Tercina
                    </Key>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <Key label="Bemol" disabled={!anySelected} onClick={() => setAccidental(-1)}>
                      <Glyph>{'\uE260'}</Glyph>
                    </Key>
                    <Key label="Bequadro" disabled={!anySelected} onClick={() => setAccidental(0)}>
                      <Glyph>{'\uE261'}</Glyph>
                    </Key>
                    <Key label="Sustenido" disabled={!anySelected} onClick={() => setAccidental(1)}>
                      <Glyph>{'\uE262'}</Glyph>
                    </Key>
                    <Key
                      label="Ligar à próxima nota igual"
                      on={!!selected?.tie}
                      disabled={!selected?.pitches.length}
                      onClick={() => {
                        const tie = !selected?.tie;
                        change((e) => ({ ...e, tie: tie && e.pitches.length > 0 }));
                      }}
                    >
                      Ligar
                    </Key>
                    <Key
                      label="As próximas notas entram no mesmo acorde"
                      on={chordMode}
                      onClick={() => setChordMode(!chordMode)}
                    >
                      Acorde
                    </Key>
                    <Key
                      label="Subir (seta para cima)"
                      disabled={!anySelected}
                      onClick={() => shiftPitch(1)}
                    >
                      ↑
                    </Key>
                    <Key
                      label="Descer (seta para baixo)"
                      disabled={!anySelected}
                      onClick={() => shiftPitch(-1)}
                    >
                      ↓
                    </Key>
                    <Key label="Nota anterior" onClick={() => move(-1)}>
                      ←
                    </Key>
                    <Key label="Próxima nota" onClick={() => move(1)}>
                      →
                    </Key>
                    <Key
                      label={
                        chordSel
                          ? 'Apagar só a cifra (Delete)'
                          : bars
                            ? 'Apagar as notas do compasso (Delete)'
                            : 'Apagar e fechar o espaço (Backspace)'
                      }
                      onClick={erase}
                    >
                      <Delete className="size-5" />
                    </Key>
                    <Key
                      label="Cifras do compasso (K, ou dois cliques no compasso)"
                      onClick={() => typeChords(target.from, chordSel ?? {})}
                    >
                      Cifra
                    </Key>
                    <span className="mx-1 h-8 border-l border-border" />
                    <Key
                      label="Selecionar vários: toque no primeiro e no último (Shift+clique)"
                      on={selecting}
                      onClick={() => setSelecting(!selecting)}
                    >
                      Selecionar
                    </Key>
                    <Key label="Recortar (Ctrl+X)" disabled={!anySelected} onClick={cut}>
                      <Scissors className="size-5" />
                    </Key>
                    <Key
                      label="Copiar (Ctrl+C)"
                      disabled={!anySelected}
                      onClick={() => void copy()}
                    >
                      <Copy className="size-5" />
                    </Key>
                    <Key label="Colar (Ctrl+V)" onClick={() => paste()}>
                      <ClipboardPaste className="size-5" />
                    </Key>
                    <div className="w-32 shrink-0">
                      <Select
                        aria-label="Voz"
                        value={caret.voice}
                        onChange={(e) =>
                          place({ ...caret, voice: Number(e.target.value), index: -1 })
                        }
                      >
                        <option value={0}>1ª voz</option>
                        <option value={1}>2ª voz{voiceCount > 1 ? '' : ' (vazia)'}</option>
                      </Select>
                    </div>
                    {score.parts.length > 1 && (
                      <div className="w-32 shrink-0">
                        <Select
                          aria-label="Parte"
                          value={part.id}
                          onChange={(e) =>
                            place({ ...caret, part: e.target.value, voice: 0, index: -1 })
                          }
                        >
                          {score.parts.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                      </div>
                    )}
                    <span className="text-sm text-muted">
                      {bars && bars.to > bars.from
                        ? `Compassos ${bars.from + 1} a ${bars.to + 1}`
                        : multi
                          ? `${multi.items.length} selecionada${multi.items.length > 1 ? 's' : ''}`
                          : `Compasso ${caret.measure + 1}`}
                    </span>
                  </div>
                  <Piano
                    center={part.clef === 'bass' ? 48 : 67}
                    onPress={(midi) => enterPitch(pitchFromMidi(midi, keyNow))}
                  />
                </div>
              )}

              {tab === 'gravar' && (
                <RecordPanel
                  score={score}
                  caret={caret}
                  songBpm={bpm}
                  player={player}
                  counting={counting}
                  sheet={sheet}
                  sound={part.sound && soundSource(part.sound, fonts)}
                  onLive={setLive}
                  onDone={(next, at, text) => {
                    commit(next);
                    place(at);
                    setInserting(true);
                    setMessage(text);
                  }}
                />
              )}

              {tab === 'compasso' && (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">
                      {bars && bars.to > bars.from
                        ? `Compassos ${bars.from + 1} a ${bars.to + 1}`
                        : `Compasso ${caret.measure + 1}`}
                    </strong>
                    <Button
                      onClick={() => {
                        commit(insertMeasure(score, caret.measure));
                        goTo(caret.measure + 1);
                      }}
                    >
                      <Plus className="size-4" aria-hidden />
                      Inserir depois
                    </Button>
                    <Button onClick={duplicate}>
                      <Copy className="size-4" aria-hidden />
                      Duplicar
                    </Button>
                    <Button variant="danger" onClick={removeBars}>
                      <Trash2 className="size-4" aria-hidden />
                      Excluir
                    </Button>
                  </div>
                  <div
                    key={`${caret.measure}|${part.id}`}
                    className="grid grid-cols-2 gap-3 md:grid-cols-4"
                  >
                    <div className="col-span-2">
                      <Field label="Cifras (acorde@tempo)">
                        <CommitInput
                          value={measure.chords ?? ''}
                          placeholder="G@1 D/F#@3"
                          onCommit={(chords) => patch({ chords })}
                        />
                      </Field>
                    </div>
                    <Field label="Seção">
                      <CommitInput
                        value={measure.section ?? ''}
                        placeholder="Refrão"
                        onCommit={(section) => patch({ section })}
                      />
                    </Field>
                    <Field label="Casa de repetição">
                      <CommitInput
                        value={measure.ending ?? ''}
                        placeholder="1, 2 ou 1,2"
                        onCommit={(v) =>
                          !v || /^\d+(\s*,\s*\d+)*$/.test(v)
                            ? patch({ ending: v.replace(/\s/g, '') })
                            : setMessage('Casa inválida: use 1, 2 ou 1,2.')
                        }
                      />
                    </Field>
                    <Field label="Muda o compasso para">
                      <CommitInput
                        value={measure.time ?? ''}
                        placeholder={`${contexts[caret.measure]!.time.num}/${contexts[caret.measure]!.time.den}`}
                        onCommit={(time) =>
                          !time || parseTime(time)
                            ? patch({ time })
                            : setMessage('Fórmula inválida: use, por exemplo, 3/4.')
                        }
                      />
                    </Field>
                    <Field label="Muda o tom para">
                      <CommitInput
                        value={measure.key ?? ''}
                        placeholder={keyNow}
                        onCommit={(key) =>
                          !key || parseKey(key)
                            ? patch({ key })
                            : setMessage('Tom inválido: use, por exemplo, G ou F#m.')
                        }
                      />
                    </Field>
                    <Field label="Muda o BPM para">
                      <CommitInput
                        inputMode="numeric"
                        value={measure.bpm ? String(measure.bpm) : ''}
                        placeholder={String(contexts[caret.measure]!.bpm)}
                        onCommit={(v) => {
                          const n = Number(v);
                          if (!v) patch({ bpm: undefined });
                          else if (n >= 20 && n <= 400) patch({ bpm: n });
                          else setMessage('BPM deve ficar entre 20 e 400.');
                        }}
                      />
                    </Field>
                    <Field label="Salto">
                      <Select
                        value={measure.jump ?? ''}
                        onChange={(e) =>
                          patch({ jump: (e.target.value || undefined) as ScoreJump })
                        }
                      >
                        <option value="">Nenhum</option>
                        {SCORE_JUMPS.map((j) => (
                          <option key={j}>{j}</option>
                        ))}
                      </Select>
                    </Field>
                    <div className="col-span-2 md:col-span-4">
                      <Field
                        label={`Letra${score.parts.length > 1 ? ` (${part.name})` : ''}: uma sílaba por nota, hífen no fim liga, _ prolonga; uma estrofe por linha`}
                      >
                        <Textarea
                          rows={Math.max(2, verses.length)}
                          defaultValue={verses.join('\n')}
                          onBlur={(e) => {
                            const lines = e.target.value.split('\n').map((l) => l.trim());
                            while (lines.length && !lines.at(-1)) lines.pop();
                            if (lines.join('\n') === verses.join('\n')) return;
                            const lyrics = { ...measure.lyrics };
                            if (lines.length)
                              lyrics[part.id] = lines.length > 1 ? lines : lines[0]!;
                            else delete lyrics[part.id];
                            patch({ lyrics: Object.keys(lyrics).length ? lyrics : undefined });
                          }}
                        />
                      </Field>
                    </div>
                  </div>
                  <section className="flex flex-col gap-2">
                    <h3 className="text-sm font-medium">Ritmo do acompanhamento</h3>
                    <RhythmMarksEditor
                      key={caret.measure}
                      value={measure.rhythm}
                      time={contexts[caret.measure]!.time}
                      style={null}
                      onChange={(rhythm) => patch({ rhythm })}
                    />
                  </section>
                  <div className="flex flex-wrap gap-x-5">
                    {flag('partial', 'Incompleto (anacruse)')}
                    {flag('repeatStart', 'Início de repetição')}
                    {flag('repeatEnd', 'Fim de repetição')}
                    {flag('segno', 'Segno')}
                    {flag('toCoda', 'Ao Coda')}
                    {flag('coda', 'Coda')}
                    {flag('fine', 'Fine')}
                  </div>
                </div>
              )}

              {tab === 'partitura' && (
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    <Field label="BPM da música">
                      <CommitInput
                        inputMode="numeric"
                        value={String(bpm)}
                        onCommit={(v) => {
                          const n = Math.round(Number(v));
                          if (n >= 20 && n <= 400) {
                            setBpm(n);
                            setDirty(true);
                          } else setMessage('BPM deve ficar entre 20 e 400.');
                        }}
                      />
                    </Field>
                    <Field label="O BPM conta">
                      <Select
                        value={score.beatUnit ?? ''}
                        onChange={(e) => {
                          const { beatUnit: _b, ...rest } = score;
                          const unit = e.target.value as BeatUnit | '';
                          commit(unit ? { ...rest, beatUnit: unit } : rest);
                        }}
                      >
                        <option value="">Automático</option>
                        {BEAT_UNITS.map((b) => (
                          <option key={b} value={b}>
                            {BEAT_NAME[b]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Tom">
                      <CommitInput
                        value={score.key}
                        onCommit={(key) =>
                          parseKey(key)
                            ? commit({ ...score, key })
                            : setMessage('Tom inválido: use, por exemplo, G ou F#m.')
                        }
                      />
                    </Field>
                    <Field label="Fórmula de compasso">
                      <CommitInput
                        value={score.time}
                        onCommit={(time) =>
                          parseTime(time)
                            ? commit({ ...score, time })
                            : setMessage('Fórmula inválida: use, por exemplo, 3/4.')
                        }
                      />
                    </Field>
                  </div>
                  {picking && (
                    <SoundPicker
                      part={picking}
                      player={player}
                      onChange={({ instrument, sound }) =>
                        commit({
                          ...score,
                          parts: score.parts.map((q) =>
                            q.id === picking.id ? { ...q, instrument, sound } : q,
                          ),
                        })
                      }
                      onClose={() => setSoundOf(null)}
                    />
                  )}
                  {score.parts.map((p) => {
                    const change = (x: Partial<typeof p>) =>
                      commit({
                        ...score,
                        parts: score.parts.map((q) => (q.id === p.id ? { ...q, ...x } : q)),
                      });
                    return (
                      <div key={p.id} className="flex flex-wrap items-end gap-2">
                        <div className="min-w-32 flex-1">
                          <Field label="Parte">
                            <CommitInput
                              value={p.name}
                              onCommit={(name) => name && change({ name })}
                            />
                          </Field>
                        </div>
                        <Field label="Clave">
                          <Select
                            value={p.clef}
                            onChange={(e) => change({ clef: e.target.value as ScoreClef })}
                          >
                            {SCORE_CLEFS.map((c) => (
                              <option key={c} value={c}>
                                {CLEF_NAME[c]}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Som">
                          <Button
                            className="max-w-48"
                            aria-label={`Som de ${p.name}: ${soundName(p)}`}
                            onClick={() => setSoundOf(p.id)}
                          >
                            <span className="truncate">{soundName(p)}</span>
                            <ChevronRight className="size-4 shrink-0" aria-hidden />
                          </Button>
                        </Field>
                        <IconButton
                          label={`Remover ${p.name}`}
                          disabled={score.parts.length < 2}
                          onClick={() => {
                            const next = removePart(score, p.id);
                            commit(next);
                            clamp(next);
                          }}
                        >
                          <Trash2 className="size-5" />
                        </IconButton>
                      </div>
                    );
                  })}
                  <MissingSounds missing={missing} />
                  <div>
                    <Button
                      onClick={() =>
                        commit(
                          addPart(score, {
                            name: 'Mão esquerda',
                            clef: 'bass',
                            instrument: 'piano',
                          }),
                        )
                      }
                    >
                      <Plus className="size-4" aria-hidden />
                      Adicionar pauta
                    </Button>
                  </div>
                </div>
              )}

              {tab === 'json' && (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted">
                    Para converter um PDF: copie as instruções, cole numa IA que leia arquivos junto
                    com o PDF e traga a resposta para cá. Depois confira ouvindo.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      onClick={() =>
                        navigator.clipboard.writeText(aiTemplate).then(
                          () => setMessage('Instruções copiadas. Cole na IA junto com o PDF.'),
                          () =>
                            platform().saveFile(
                              'partitura-instrucoes-ia.md',
                              new Blob([aiTemplate], { type: 'text/markdown' }),
                            ),
                        )
                      }
                    >
                      <ClipboardCopy className="size-4" aria-hidden />
                      Copiar instruções para IA
                    </Button>
                    <Button
                      onClick={async () => {
                        const files = await platform().openFiles(['.json', '.txt']);
                        if (files.length > 1) {
                          // várias de uma vez são músicas novas, não esta
                          handOverFiles(files);
                          navigate('/importar');
                        } else if (files[0]) applyJson(await files[0].text());
                      }}
                    >
                      <FileUp className="size-4" aria-hidden />
                      Abrir arquivo
                    </Button>
                    <Button disabled={json === null} onClick={() => applyJson(json!)}>
                      Aplicar JSON
                    </Button>
                  </div>
                  <Issues
                    issues={jsonIssues.some((i) => i.level === 'error') ? jsonIssues : issues}
                    onGo={goTo}
                  />
                  <Textarea
                    aria-label="JSON da partitura"
                    rows={8}
                    spellCheck={false}
                    className="font-mono text-xs"
                    value={json ?? stringifyScore(score)}
                    onChange={(e) => setJson(e.target.value)}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
