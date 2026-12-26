/**
 * Diz se um endereço é a produção, onde o teste de carga nunca deve rodar.
 *
 * A produção é cifra-sync-blush.vercel.app, mas os outros endereços do projeto na Vercel também
 * podem apontar para ela; por isso só a homologação (branch develop) passa.
 */
export function isProduction(url: string): boolean {
  const { hostname } = new URL(url);
  return /^cifra-?sync.*\.vercel\.app$/.test(hostname) && !hostname.includes('-git-develop-');
}
