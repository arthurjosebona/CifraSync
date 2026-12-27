/** Limites do produto — protegem a cota gratuita do banco (PLAN, "Custo zero"). */
export const LIMITS = {
  groupsOwnedPerUser: 10,
  membersPerGroup: 30,
  usernameSearchMinChars: 3,
  usernameSearchMaxResults: 10,
  pullPageSize: 500,
  pushBatchSize: 200,
  /** Tamanho aproximado de um envio ou de uma página do pull (a Vercel aceita até 4,5 MB). */
  syncMaxChars: 2_000_000,
  scoreMaxChars: 300_000,
  /** Uma sessão longa de treino de canto fica perto de 100 mil. */
  trainingMaxChars: 500_000,
} as const;

/** Intervalos de sincronização em milissegundos (ADR 0005). */
export const SYNC_INTERVALS = {
  foreground: 60_000,
  groupScreen: 15_000,
  afterEditDebounce: 2_000,
} as const;
