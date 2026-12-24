/** Nomes dos sons General MIDI, na ordem dos programas (0 a 127). */
export const GM_NAMES: readonly string[] = [
  ...['Piano de cauda', 'Piano brilhante', 'Piano elétrico de cauda', 'Piano honky-tonk'],
  ...['Piano elétrico 1', 'Piano elétrico 2', 'Cravo', 'Clavinete'],
  ...['Celesta', 'Glockenspiel', 'Caixinha de música', 'Vibrafone'],
  ...['Marimba', 'Xilofone', 'Sinos tubulares', 'Saltério'],
  ...['Órgão Hammond', 'Órgão percussivo', 'Órgão rock', 'Órgão de tubos'],
  ...['Harmônio', 'Acordeon', 'Gaita de boca', 'Bandoneon'],
  ...['Violão de nylon', 'Violão de aço', 'Guitarra jazz', 'Guitarra limpa'],
  ...['Guitarra abafada', 'Guitarra overdrive', 'Guitarra distorcida', 'Harmônicos de guitarra'],
  ...['Baixo acústico', 'Baixo elétrico', 'Baixo com palheta', 'Baixo fretless'],
  ...['Baixo slap 1', 'Baixo slap 2', 'Baixo synth 1', 'Baixo synth 2'],
  ...['Violino', 'Viola de arco', 'Violoncelo', 'Contrabaixo'],
  ...['Cordas em trêmolo', 'Cordas em pizzicato', 'Harpa', 'Tímpano'],
  ...['Cordas', 'Cordas lentas', 'Cordas synth 1', 'Cordas synth 2'],
  ...['Coro "ah"', 'Coro "uh"', 'Voz synth', 'Ataque de orquestra'],
  ...['Trompete', 'Trombone', 'Tuba', 'Trompete com surdina'],
  ...['Trompa', 'Metais', 'Metais synth 1', 'Metais synth 2'],
  ...['Sax soprano', 'Sax alto', 'Sax tenor', 'Sax barítono'],
  ...['Oboé', 'Corne inglês', 'Fagote', 'Clarinete'],
  ...['Flautim', 'Flauta', 'Flauta doce', 'Flauta de pã'],
  ...['Garrafa', 'Shakuhachi', 'Assobio', 'Ocarina'],
  ...['Solo quadrado', 'Solo serra', 'Solo calliope', 'Solo chiff'],
  ...['Solo charang', 'Solo voz', 'Solo em quintas', 'Baixo e solo'],
  ...['Pad new age', 'Pad quente', 'Pad polysynth', 'Pad coro'],
  ...['Pad arco', 'Pad metálico', 'Pad halo', 'Pad sweep'],
  ...['Efeito chuva', 'Efeito trilha', 'Efeito cristal', 'Efeito atmosfera'],
  ...['Efeito brilho', 'Efeito duende', 'Efeito ecos', 'Efeito ficção'],
  ...['Sitar', 'Banjo', 'Shamisen', 'Koto'],
  ...['Kalimba', 'Gaita de fole', 'Rabeca', 'Shanai'],
  ...['Sininho', 'Agogô', 'Tambor de aço', 'Bloco de madeira'],
  ...['Taiko', 'Tom melódico', 'Tambor synth', 'Prato reverso'],
  ...['Ruído de traste', 'Respiração', 'Mar', 'Pássaro'],
  ...['Telefone', 'Helicóptero', 'Aplausos', 'Tiro'],
];

export const GM_KITS: readonly { program: number; name: string }[] = [
  { program: 0, name: 'Bateria padrão' },
  { program: 8, name: 'Bateria sala' },
  { program: 16, name: 'Bateria rock' },
  { program: 24, name: 'Bateria eletrônica' },
  { program: 25, name: 'Bateria analógica' },
  { program: 32, name: 'Bateria jazz' },
  { program: 40, name: 'Vassourinhas' },
  { program: 48, name: 'Percussão de orquestra' },
];

export function voiceName(v: { drum: boolean; program: number }): string {
  if (!v.drum) return GM_NAMES[v.program] ?? 'Som';
  return GM_KITS.find((k) => k.program === v.program)?.name ?? GM_KITS[0]!.name;
}
