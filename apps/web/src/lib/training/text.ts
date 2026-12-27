/** Textos curtos do treino. */
export const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const BLOCK_NAMES: Record<string, string> = {
  checagem: 'Checagem',
  aquecimento: 'Aquecimento',
  tecnica: 'Técnica',
  frio: 'A frio',
  novo: 'Novo',
  pausa: 'Pausa',
  misturar: 'Misturar',
  contra: 'Contra a outra voz',
  fechar: 'Fechar',
  medida: 'Medida',
  teste: 'Teste',
  extra: 'Extra',
};
