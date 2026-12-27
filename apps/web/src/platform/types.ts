/**
 * Recursos nativos usados pela UI, com uma implementação por plataforma (ADR 0001).
 * A UI nunca chama APIs nativas diretamente: sempre por aqui.
 */
export type PlatformKind = 'web' | 'desktop' | 'android';

export interface UpdateInfo {
  version: string;
  notes?: string;
  /** Página ou arquivo para baixar (Android) — o desktop instala sozinho. */
  url?: string;
  install?: () => Promise<void>;
  /** Já baixada: vale ao reabrir o app, mesmo sem `install`. */
  ready?: boolean;
}

export interface TokenStore {
  get(): Promise<string | null>;
  set(token: string | null): Promise<void>;
}

export const REMINDER = { title: 'Treino de canto', body: 'O treino de hoje está pronto.' };

/** Lembretes do treino de canto. */
export interface Reminders {
  /** Aparecem com o app fechado. */
  background: boolean;
  /** Pede permissão à pessoa; false se ela negar. */
  allow(): Promise<boolean>;
  /** Troca todos os agendados por estes. */
  schedule(times: Date[], onOpen: () => void): Promise<void>;
}

export interface Platform {
  kind: PlatformKind;
  /** Mantém a tela ligada (modo palco). */
  keepAwake(on: boolean): Promise<void>;
  setFullscreen(on: boolean): Promise<void>;
  isFullscreen(): boolean;
  lockOrientation?(o: 'portrait' | 'landscape' | 'any'): Promise<void>;
  /** Token de sessão (desktop/Android); na web a sessão usa cookie. */
  tokenStore: TokenStore;
  saveFile(name: string, data: Blob): Promise<void>;
  openFile(accept: string[]): Promise<File | null>;
  /** Vários arquivos de uma vez; lista vazia se a pessoa cancelar. */
  openFiles(accept: string[]): Promise<File[]>;
  checkForUpdate(): Promise<UpdateInfo | null>;
  /** O app abriu bem: confirma as telas recém-atualizadas. */
  ready?(): Promise<void>;
  /** Ausente onde não há como avisar. */
  reminders?: Reminders;
}
