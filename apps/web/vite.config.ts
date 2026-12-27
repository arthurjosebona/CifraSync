import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

import pkg from './package.json' with { type: 'json' };

export default defineConfig(({ mode }) => ({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    tailwindcss(),
    // testar no celular pela rede local: o microfone só abre em https
    mode === 'celular' && basicSsl(),
    VitePWA({
      // nos apps nativos (Tauri/Capacitor) os arquivos já estão no aparelho: sem service worker
      disable: mode === 'native' || mode === 'celular',
      // o app pergunta antes de recarregar com a versão nova (nunca no meio do palco)
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'CifraSync',
        short_name: 'CifraSync',
        description: 'Cifras, repertórios e teleprompter de palco — offline e sincronizado.',
        lang: 'pt-BR',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#111111',
        theme_color: '#111111',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,json}'],
        navigateFallback: '/index.html',
        // a API nunca é servida do cache: o sync cuida dos dados offline
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    // pacotes do monorepo são consumidos pelo código-fonte (condição "source")
    conditions: ['source', 'module', 'browser', 'development|production'],
  },
  ssr: {
    // testes do servidor (Vitest em Node) também usam o código-fonte dos pacotes
    resolve: { conditions: ['source', 'module', 'node', 'development|production'] },
  },
  server: {
    // API local (pnpm dev:api) na porta 8787, ou outra indicada em CIFRASYNC_API
    proxy: {
      '/api': { target: process.env.CIFRASYNC_API ?? 'http://localhost:8787', changeOrigin: true },
    },
  },
  preview: mode === 'celular' ? { host: true, port: 5191, strictPort: true } : {},
  worker: { format: 'es' },
  build: {
    // não mistura com o build publicado
    outDir: mode === 'celular' ? 'node_modules/.celular' : 'dist',
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    // os testes e2e (Playwright) ficam em e2e/ e não rodam no Vitest
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    // testes do servidor criam banco (PGlite) e fazem hash de senha: mais tempo que o padrão
    testTimeout: 30_000,
  },
}));
