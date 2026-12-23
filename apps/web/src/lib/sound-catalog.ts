/** Nomes e grupos dos sons, para achar "acordeon" num arquivo que diz "Accordion". */
import type { ScoreInstrument, ScorePart, ScoreSound } from '@cifrasync/core';
import type { SoundFont } from '@cifrasync/sync';

export const INSTRUMENT_NAME: Record<ScoreInstrument, string> = {
  piano: 'Piano',
  organ: 'Órgão',
  strings: 'Cordas',
  flute: 'Flauta',
  guitar: 'Violão',
  bass: 'Baixo',
};

/** Os 16 grupos do General MIDI (8 programas cada) e o som do app mais parecido. */
const FAMILIES: [name: string, fallback: ScoreInstrument, programs: string][] = [
  [
    'Pianos',
    'piano',
    'Piano de cauda|Piano brilhante|Piano elétrico de cauda|Piano honky-tonk|Piano elétrico 1|Piano elétrico 2|Cravo|Clavinete',
  ],
  [
    'Teclas e sinos',
    'piano',
    'Celesta|Glockenspiel|Caixa de música|Vibrafone|Marimba|Xilofone|Sinos tubulares|Saltério',
  ],
  [
    'Órgão, acordeon e gaita',
    'organ',
    'Órgão Hammond|Órgão percussivo|Órgão de rock|Órgão de igreja|Harmônio|Acordeon (sanfona)|Gaita de boca|Bandoneon (acordeon de tango)',
  ],
  [
    'Violão e guitarra',
    'guitar',
    'Violão de nylon|Violão de aço|Guitarra jazz|Guitarra limpa|Guitarra abafada|Guitarra overdrive|Guitarra distorcida|Harmônicos de guitarra',
  ],
  [
    'Baixos',
    'bass',
    'Baixo acústico|Baixo elétrico (dedo)|Baixo elétrico (palheta)|Baixo fretless|Baixo slap 1|Baixo slap 2|Baixo sintetizado 1|Baixo sintetizado 2',
  ],
  [
    'Cordas',
    'strings',
    'Violino|Viola de arco|Violoncelo|Contrabaixo|Cordas em trêmolo|Cordas em pizzicato|Harpa|Tímpano',
  ],
  [
    'Orquestra e coral',
    'strings',
    'Naipe de cordas 1|Naipe de cordas 2|Cordas sintetizadas 1|Cordas sintetizadas 2|Coral "ah"|Vozes "uh"|Voz sintetizada|Ataque de orquestra',
  ],
  [
    'Metais',
    'organ',
    'Trompete|Trombone|Tuba|Trompete com surdina|Trompa|Naipe de metais|Metais sintetizados 1|Metais sintetizados 2',
  ],
  [
    'Saxofones e palhetas',
    'organ',
    'Sax soprano|Sax alto|Sax tenor|Sax barítono|Oboé|Corne inglês|Fagote|Clarinete',
  ],
  [
    'Flautas',
    'flute',
    'Flautim (piccolo)|Flauta transversal|Flauta doce|Flauta de pã|Garrafa soprada|Shakuhachi|Assobio|Ocarina',
  ],
  [
    'Sintetizadores (solo)',
    'organ',
    'Solo quadrado|Solo dente de serra|Solo calliope|Solo chiff|Solo charang|Solo voz|Solo em quintas|Solo com baixo',
  ],
  [
    'Sintetizadores (base)',
    'strings',
    'Pad new age|Pad quente|Pad polysynth|Pad coral|Pad de arco|Pad metálico|Pad halo|Pad sweep',
  ],
  [
    'Efeitos de sintetizador',
    'strings',
    'Chuva|Trilha sonora|Cristal|Atmosfera|Brilho|Goblins|Ecos|Ficção científica',
  ],
  [
    'Instrumentos do mundo',
    'guitar',
    'Sitar|Banjo|Shamisen|Koto|Kalimba|Gaita de fole|Rabeca|Shanai',
  ],
  [
    'Percussão afinada',
    'piano',
    'Sineta|Agogô|Tambor de aço|Bloco de madeira|Taiko|Tom melódico|Bateria sintetizada|Prato reverso',
  ],
  [
    'Efeitos sonoros',
    'piano',
    'Trastejo de violão|Respiração|Mar|Pássaro|Telefone|Helicóptero|Aplausos|Tiro',
  ],
];

const GM_NAMES = FAMILIES.flatMap(([, , programs]) => programs.split('|'));

const programOf = (key: string) => Number(key.split(':')[2]);
const isMainBank = (key: string) => key.startsWith('0:0:');

/**
 * Pacotes completos seguem a ordem do General MIDI; num arquivo de poucos sons o número do programa
 * não diz nada sobre o instrumento.
 */
export function isGeneralMidi(font: SoundFont): boolean {
  return font.presets.filter((p) => isMainBank(p.key)).length >= 100;
}

export interface SoundOption {
  key: string;
  /** Nome em português, quando dá para saber; senão, o do arquivo. */
  label: string;
  /** Nome no arquivo, quando diferente do mostrado. */
  detail?: string;
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** O texto contém todas as palavras da busca (sem ligar para acento e maiúscula)? */
export function matches(query: string, ...texts: string[]): boolean {
  const all = plain(texts.join(' '));
  return plain(query)
    .split(/\s+/)
    .every((w) => all.includes(w));
}

export function groupSounds(
  font: SoundFont,
  query = '',
): { title: string; sounds: SoundOption[] }[] {
  const gm = isGeneralMidi(font);
  const groups = new Map<string, SoundOption[]>();
  const sorted = gm
    ? [...font.presets].sort(
        (a, b) =>
          programOf(a.key) - programOf(b.key) ||
          a.key.localeCompare(b.key, undefined, { numeric: true }),
      )
    : font.presets;
  for (const p of sorted) {
    const program = programOf(p.key);
    const title = gm ? FAMILIES[program >> 3]![0] : 'Sons do arquivo';
    const gmName = gm ? GM_NAMES[program]! : '';
    if (!matches(query, p.name, gmName, gm ? title : '')) continue;
    // variações (outros bancos) ficam com o nome do arquivo: é o que as diferencia
    const option: SoundOption =
      gm && isMainBank(p.key)
        ? { key: p.key, label: gmName, detail: p.name }
        : { key: p.key, label: p.name, ...(gm ? { detail: `variação de ${gmName}` } : {}) };
    const list = groups.get(title);
    if (list) list.push(option);
    else groups.set(title, [option]);
  }
  return [...groups].map(([title, sounds]) => ({ title, sounds }));
}

/** Escolha de um som do arquivo: a referência e o som do app que serve de reserva. */
export function chooseSound(
  font: SoundFont,
  option: SoundOption,
  current: ScoreInstrument,
): { instrument: ScoreInstrument; sound: ScoreSound } {
  return {
    instrument: isGeneralMidi(font) ? FAMILIES[programOf(option.key) >> 3]![1] : current,
    sound: { file: font.id, fileName: font.name, preset: option.key, name: option.label },
  };
}

export const soundName = (p: Pick<ScorePart, 'instrument' | 'sound'>) =>
  p.sound?.name ?? INSTRUMENT_NAME[p.instrument];
