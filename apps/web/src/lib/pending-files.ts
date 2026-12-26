/** Arquivos escolhidos noutra tela, a caminho da importação. */
let waiting: File[] = [];

export const handOverFiles = (files: File[]) => {
  waiting = files;
};
export const takeFiles = (): File[] => {
  const files = waiting;
  waiting = [];
  return files;
};
