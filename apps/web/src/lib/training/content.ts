/** Conteúdo do treino: exercícios, trilhas, técnicas e partituras embutidas. */
import { parseScore, transposeScore, type Score } from '@cifrasync/core';
import type { TrainingBlockId, VocalLine, VocalPassage } from '@cifrasync/sync';

import raw from '../../content/treino/treino.json';
import { barRange, buildPlan, type SingingPlan } from '../singing';

export interface ItemPass {
  afinadas?: number;
  de?: number;
  ultimaAfinada?: boolean;
  compassosSeguidosSemTroca?: number;
}
export interface Item {
  id: string;
  nome: string;
  ficha: string;
  partitura: string;
  /** Base 1, inclusive. */
  compassos: [number, number][];
  linha: string;
  outra: string | null;
  /** A outra voz existe, mas fica calada. */
  outraMuda?: boolean;
  silaba: string;
  /** Cânone: a voz 1 entra primeiro. */
  papel?: 'segurar' | 'mover' | 'canone';
  etapa: number;
  /** Conteúdo que ainda pode mudar. */
  provisorio?: boolean;
  facilita?: string;
  /** Não é exigido para o teste da etapa. */
  apoio?: boolean;
  reforco?: boolean;
  avaliar?: boolean;
  bpm: number;
  notas: number;
  segundos: number;
  extensao: [number, number];
  passa: ItemPass | null;
}
export interface Card {
  nome: string;
  paraQue: string;
  comoFazer: string[];
  certo: string;
  erro: string;
  maisFacil: string;
  maisDificil: string;
  origem: string;
}
export interface TrackSession {
  id: string;
  novo: string[];
  misturar: string[];
  contra: string[];
  tecnica: string;
  consolidacao?: boolean;
  guiaDoParceiro?: boolean;
  preparar?: string;
  gravarDueto?: string;
}
export interface Technique {
  id: string;
  nome: string;
  etapa: number;
  minutos: number;
  voz: number;
  paraQue: string;
  passos: string[];
  certo: string;
  erro: string;
  aplicar: string;
  videos: string[];
  base: string;
  sinais: string[];
  /** Itens em que a técnica se pratica. */
  pratica: string[];
}
export interface Video {
  id: string;
  titulo: string;
  canal: string;
  idioma: string;
  duracao: number;
  inicio: number;
  veja: string;
  ressalva?: string;
}
interface TestPart {
  linha: string;
  outra?: string;
  compassos: [number, number];
  notas?: number;
  passa: number | { compassosSeguidosSemTroca: number };
}
export interface Trouble {
  id: string;
  area: string;
  sintoma: string;
  causas: string[];
  agora: string;
  depois: string;
  alerta?: string;
  tecnicas: string[];
}
interface Share {
  proporcao: number;
  ultimaAfinada: boolean;
}
export interface Extra {
  id: string;
  nome: string;
  /** Minutos de voz. */
  voz: number;
  minutos: number;
  texto: string;
  requer?: string;
}
export interface Stage {
  n: number;
  nome: string;
  estado: 'pronta' | 'provisoria' | 'em-preparo';
  treina?: string;
  duasVozes?: string;
  avanca: string;
}
export interface Content {
  versao: string;
  parametros: {
    toleranciaCents: number;
    janela: { tentativas: number; acertos: number };
    novosPorSessao: number;
    errosSeguidosParaFacilitar: number;
    sessoesParadoParaTriagem: number;
    sessoesParadoParaSeguir: number;
    minutosSessao: number;
    minutosSessaoCurta: number;
    minutosVozPorDia: number;
    minutosVozMaximoComExtra: number;
    diasMinimosPorSemana: number;
    margemSemitons: number;
    diferencaMaximaTomDaDupla: number;
    intervaloEntreMedidasDias: number;
    ruidoEntreMedidasPontos: number;
    medidasSemMelhoraParaAviso: number;
    diasSemMelhoraParaAviso: number;
    parceiroMinimoParaEnviar: number;
    segundosAntesDeRevelar: number;
    trilhaReforcoAbaixoDe: number;
    atalhoAPartirDe: number;
    totalTesteInicial: number;
  };
  blocos: { id: TrainingBlockId | 'checagem'; minutos: number; texto?: string }[];
  sessaoCurta: { id: TrainingBlockId; minutos: number }[];
  aquecimentos: { id: string; nome: string; material?: string; passos: string[] }[];
  partituras: Record<
    string,
    {
      origem: 'embutida' | 'biblioteca';
      arquivo?: string;
      surpresa?: boolean;
      titulo?: string;
      artista?: string;
    }
  >;
  fichas: Record<string, Card>;
  itens: Item[];
  trilhas: { reforco: TrackSession[]; padrao: TrackSession[]; etapa2: TrackSession[] };
  dicas: {
    porCausa: Record<string, string[]>;
    porBloco: Record<string, string[]>;
    porFicha: Record<string, string[]>;
    gerais: Record<'gravacao' | 'adistancia' | 'acordeon' | 'violao' | 'sozinho', string[]>;
  };
  problemas: Trouble[];
  tecnicas: Technique[];
  tecnicasEtapa0: string[];
  videos: Video[];
  medidas: {
    inicial: {
      partitura: string;
      linha: string;
      outra: string;
      secoes: { nome: string; compassos: [number, number]; notas: number }[];
    };
  };
  testes: [
    {
      id: string;
      etapa: 1;
      dias: ({ partitura: string } & Record<'melodia' | 'mover' | 'segurar', TestPart>)[];
    },
    {
      id: string;
      etapa: 2;
      dias: { musica: string; canone: string }[];
      passaMusica: Share;
      passaCanone: Share;
    },
  ];
  etapas: Stage[];
  extras: Extra[];
  /** Treino de escuta: módulos, níveis e textos. */
  ouvido: {
    modulos: EarModule[];
    sessao: { blocos: number; perguntas: number; exemplos: number };
    testeACadaDias: number;
    sugerirAcimaDeCents: number;
  };
}

export type EarModuleId =
  'direcao' | 'desenho' | 'afinacao' | 'inicio' | 'segura' | 'salto' | 'errada' | 'junto' | 'vozes';
export type EarGroup = 'nota' | 'voz' | 'dupla';
/** Nível: cents, ou o que muda na frase ou na distância entre as vozes. */
export type EarLevel =
  number | { n: number; c: number } | { abre: number; passos: number[]; juntas?: boolean };
export interface EarModule {
  id: EarModuleId;
  grupo: EarGroup;
  nome: string;
  tipo: 'escada' | 'conjunto';
  unidade?: 'cents';
  inicio: number;
  pergunta: string;
  treina: string;
  niveis: { valor: EarLevel; texto: string }[];
  opcoes?: [id: string, texto: string][];
}

export const CONTENT = raw as unknown as Content;
export const PARAMS = CONTENT.parametros;

const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x]));
const items = byId(CONTENT.itens);
const techniques = byId(CONTENT.tecnicas);
const videos = byId(CONTENT.videos);
export const getItem = (id: string) => items.get(id);
export const getTechnique = (id: string) => techniques.get(id);
export const getVideo = (id: string) => videos.get(id);
/** Sem os apoios e reforços: o que o teste da etapa exige. */
export const requiredOf = (stage: number) =>
  CONTENT.itens.filter((i) => i.etapa === stage && !i.apoio && !i.reforco);
export const REQUIRED = requiredOf(1);
export const ALL_TRACKS = Object.values(CONTENT.trilhas).flat();
export const trackSession = (id: string | null) => ALL_TRACKS.find((t) => t.id === id);

const files = import.meta.glob<unknown>('../../content/treino/partituras/*.json', {
  eager: true,
  import: 'default',
});
const parsed = new Map<string, Score>();

/** Partitura que vem no app. */
export function builtInScore(id: string): Score | null {
  const known = parsed.get(id);
  if (known) return known;
  const file = Object.entries(files).find(([path]) => path.endsWith(`/${id}.partitura.json`));
  const score = file ? parseScore(file[1]).score : null;
  if (score) parsed.set(id, score);
  return score;
}

/** Nas gravações, o lugar do id da música. É igual em todo aparelho: permite trocar gravações. */
export const trainingSongId = (scoreId: string) => `treino:${scoreId}`;
export const isTrainingSong = (songId: string) => songId.startsWith('treino:');

export interface ScoreSource {
  score: Score;
  songId: string;
  title: string;
}
/** Partituras à mão: as embutidas e as achadas na biblioteca. */
export type Scores = (id: string) => ScoreSource | null;

const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Procura na biblioteca, pelo título, as partituras que não podem vir no app. */
export function scoreFinder(
  songs: readonly { id: string; title: string; artist?: string | null; score?: string | null }[],
): Scores {
  const cache = new Map<string, ScoreSource | null>();
  const find = (id: string): ScoreSource | null => {
    const entry = CONTENT.partituras[id];
    if (!entry) return null;
    if (entry.origem === 'embutida') {
      const score = builtInScore(id);
      return score && { score, songId: trainingSongId(id), title: score.title };
    }
    const same = songs.filter((s) => s.score && plain(s.title) === plain(entry.titulo!));
    same.sort(
      (a, b) =>
        Number(plain(b.artist ?? '') === plain(entry.artista!)) -
        Number(plain(a.artist ?? '') === plain(entry.artista!)),
    );
    for (const s of same) {
      const { score } = parseScore(s.score);
      // uma versão mudada na biblioteca não serve de medida
      const fits =
        score &&
        CONTENT.itens
          .filter((i) => i.partitura === id)
          .every((i) => buildPlan(score, itemPassage(i, 0))?.mine.length === i.notas);
      if (fits) return { score, songId: s.id, title: s.title };
    }
    return null;
  };
  return (id) => {
    if (!cache.has(id)) cache.set(id, find(id));
    return cache.get(id)!;
  };
}

const libraryTitles = new Set(
  Object.values(CONTENT.partituras).flatMap((p) => (p.titulo ? [plain(p.titulo)] : [])),
);
let lastScores: { key: string; scores: Scores } | null = null;

/**
 * Como `scoreFinder`, mas devolve o mesmo objeto enquanto as partituras do treino não mudam: a
 * sincronização de outra música não pode remontar, e com isso parar, o exercício em curso.
 */
export function trainingScores(songs: Parameters<typeof scoreFinder>[0]): Scores {
  const used = songs.filter((s) => s.score && libraryTitles.has(plain(s.title)));
  const key = JSON.stringify(used.map((s) => [s.id, s.title, s.artist, s.score]));
  if (lastScores?.key !== key) lastScores = { key, scores: scoreFinder(used) };
  return lastScores.scores;
}

export const line = (part: string): VocalLine => ({ part, voice: 0, pick: 'top' });

/** Semitons em tom (até 11) e oitavas, como o trecho pede. */
export function splitShift(shift: number): { semitones: number; octave: number } {
  if (Math.abs(shift) <= 11) return { semitones: shift, octave: 0 };
  const octave = Math.trunc(shift / 12);
  return { semitones: shift - 12 * octave, octave };
}

/** Trecho do item num tom. A outra linha vai junto: tem volume próprio e muda de oitava com a voz. */
export function itemPassage(item: Item, shift: number, bpm = item.bpm): VocalPassage {
  return {
    bars: item.compassos.flatMap(([a, b]) => barRange(a - 1, b - 1)),
    line: line(item.linha),
    other: item.outra ? line(item.outra) : null,
    ...splitShift(shift),
    bpm,
  };
}

export const itemPlan = (item: Item, scores: Scores, shift: number, bpm?: number) => {
  const source = scores(item.partitura);
  return source && buildPlan(source.score, itemPassage(item, shift, bpm));
};

/** Partitura do trecho como a pessoa vê: na oitava dela, sem cifras nem andamento repetidos. */
export function sheetOf(plan: SingingPlan): Score {
  const score = transposeScore(plan.score, 12 * plan.passage.octave);
  return {
    ...score,
    measures: score.measures.map((m) => {
      const out = { ...m };
      delete out.bpm;
      delete out.chords;
      delete out.section;
      return out;
    }),
  };
}

/** Segundos cantados no trecho, sem pausas nem a parte da guia. */
export const voiceSeconds = (plan: SingingPlan) =>
  plan.mine.reduce((n, t) => n + (t.lead ? 0 : t.end - t.start), 0);
