---
name: app-multiplataforma
description: >
  Cria e mantém aplicativos no padrão do CifraSync: uma SPA React única para Web (PWA na Vercel),
  Android (APK via Capacitor) e Desktop Windows/Linux (Tauri), API Hono em Vercel Functions com
  Postgres na Neon, monorepo pnpm + Turborepo, git flow, Conventional Commits, geração de versão
  com commit-and-tag-version e GitHub Actions que publicam instaladores numa GitHub Release.
  Use quando o usuário pedir "novo app", "criar aplicativo web + android + desktop", "gerar APK",
  "preparar para a Vercel", "gerar versão/release", "configurar CI/CD", "app offline", ou citar
  "padrão do CifraSync". Também para adicionar uma dessas peças a um projeto que já existe.
---

# App multiplataforma (padrão CifraSync)

Uma interface só, três destinos, custo zero de hospedagem:

```
            ┌──────────── apps/web (React + Vite) ────────────┐
            │  SPA + PWA            API Hono (server/, api/)   │
            └──────┬───────────────────┬──────────────┬───────┘
     build normal  │      build:native │              │ Vercel Functions
                   ▼                   ▼              ▼
             Vercel (web)   apps/desktop (Tauri)   Neon Postgres
                            apps/android (Capacitor)
```

| Camada | Escolha | Motivo |
|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | pacotes compartilhados entre UI e API |
| UI | React + Vite + Tailwind, `vite-plugin-pwa` | mesma SPA em todos os destinos; offline na web |
| API | Hono em **Vercel Functions** (`api/index.ts`) | roda igual em Node local e na Vercel |
| Banco | Neon (produção), **PGlite** (dev e testes, sem instalar nada), Drizzle ORM | |
| Auth | Better Auth (cookie na web, **Bearer** nos apps) | |
| Validação | Zod em `packages/shared` (mesmo schema no cliente e no servidor) | |
| Desktop | Tauri 2 (NSIS/MSI no Windows, AppImage/DEB no Linux) + updater | instalador pequeno, atualização automática |
| Android | Capacitor (APK assinado na release) | |
| Versão | Conventional Commits + `commit-and-tag-version` + git flow | uma versão para web, desktop e Android |
| Testes | Vitest (unit/integração com PGlite), Playwright (e2e), script de carga | |

Requisitos na máquina: **Node 24+** (`.nvmrc` com `24`), pnpm via `corepack enable`, Rust (só para
rodar o desktop localmente), JDK 21 + Android SDK (só para gerar APK localmente). O CI faz os builds
nativos; localmente basta Node.

## Como usar esta skill

1. **Descubra o ponto de partida.** Projeto vazio → siga "Criar do zero". Projeto existente → leia
   `package.json`, workflows e `apps/` e aplique só a seção pedida (Vercel, APK, versão, CI...).
2. **Pergunte só o que não dá para deduzir:** nome do app, `appId` reverso (ex.: `com.exemplo.app`),
   dono/repositório no GitHub, se terá login e banco, e se precisa funcionar offline.
3. **Use placeholders e troque todos:** `{{app}}` (nome exibido), `{{slug}}` (minúsculas, sem
   espaço, usado nos pacotes `@{{slug}}/web`), `{{appId}}`, `{{owner}}/{{repo}}`.
4. **Nunca invente segredos.** Liste-os para o usuário cadastrar (seção "Segredos").
5. Termine rodando `pnpm lint && pnpm typecheck && pnpm test && pnpm build` e diga o que não foi
   verificado (APK/desktop só são construídos no CI).

---

## 1. Criar do zero

### Estrutura

```
.github/workflows/  ci.yml · release-build.yml · migrate.yml
.husky/             pre-commit · commit-msg
apps/web/           SPA + API      (src/, server/, api/, drizzle/, e2e/, load/)
apps/desktop/       Tauri          (src-tauri/)
apps/android/       Capacitor      (android/ gerado por `cap add android`)
packages/shared/    schemas Zod, limites, tipos comuns
packages/core/      regras de negócio puras (sem DOM, sem rede) — opcional
docs/               adr/ · processo/ · specs/ · testes/
scripts/            version-updaters/cargo.cjs · testar-tudo.mjs
```

### Arquivos da raiz

`package.json`
```json
{
  "name": "{{slug}}",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@<versão atual>",
  "engines": { "node": ">=24" },
  "scripts": {
    "build": "turbo run build",
    "typecheck": "turbo run typecheck",
    "lint": "turbo run lint",
    "test": "turbo run test",
    "test:e2e": "pnpm --filter @{{slug}}/web e2e",
    "test:tudo": "node scripts/testar-tudo.mjs",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "prepare": "husky",
    "release": "commit-and-tag-version"
  }
}
```
Dev deps da raiz: `turbo typescript vitest tsup prettier eslint @eslint/js typescript-eslint
eslint-config-prettier globals husky lint-staged @commitlint/cli @commitlint/config-conventional
commit-and-tag-version @types/node`.

`pnpm-workspace.yaml`
```yaml
packages:
  - apps/*
  - packages/*
minimumReleaseAge: 1440 # só instala versões com 1 dia de publicadas (proteção contra pacote malicioso)
```

`turbo.json`
```json
{
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "typecheck": { "dependsOn": ["^build"] },
    "lint": {},
    "test": { "dependsOn": ["^build"] }
  }
}
```

`tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`,
`moduleResolution: "Bundler"`, `module: "ESNext"`, `target: "ES2022"`.

### Pacotes internos consumidos pelo código-fonte

Cada `packages/*/package.json` exporta com a condição `source`, assim Vite, Vitest e `tsc` usam o
`.ts` direto (sem rebuild em dev) e o `dist/` fica para quem precisar:

```json
"exports": { ".": { "source": "./src/index.ts", "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
"scripts": { "build": "tsup src/index.ts --format esm --dts --clean --target es2022" }
```
- `apps/web/tsconfig.json`: `"customConditions": ["source"]`.
- `vite.config.ts`: `resolve.conditions: ['source','module','browser','development|production']` e
  `ssr.resolve.conditions: ['source','module','node','development|production']` (testes de servidor).
- Scripts Node com `tsx`: `tsx --conditions=source arquivo.ts`.

### Qualidade nos commits

- `.husky/pre-commit`: `pnpm exec lint-staged`
- `.husky/commit-msg`: `pnpm exec commitlint --edit "$1"`
- `.lintstagedrc.json`: `{"*.{ts,tsx,js,mjs,cjs}": ["eslint --fix","prettier --write"], "*.{json,yml,yaml,css,html}": ["prettier --write"]}`
- `commitlint.config.js`: `extends: ['@commitlint/config-conventional']`, `scope-enum` como **aviso**
  (nível 1) com os escopos do projeto (`web`, `api`, `db`, `desktop`, `android`, `ci`, `deps`, `release`...).

---

## 2. Web + API prontas para a Vercel

### Uma função só para toda a API

`apps/web/api/index.ts` — a Vercel transforma em uma Function; o rewrite manda todo `/api/*` para ela:
```ts
import { getApp } from '../server/instance.js';

async function handler(req: Request): Promise<Response> {
  return (await getApp()).fetch(req);
}
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
export const OPTIONS = handler;
```

`apps/web/server/instance.ts` guarda **uma instância por processo** (`let app: Promise<...> | null`),
criada na primeira chamada: conecta no banco, monta o auth e chama `createApp(...)`. Em PGlite,
aplica as migrations sozinho; em produção quem migra é o workflow.

`apps/web/server/app.ts` — `new Hono().basePath('/api')` com, nesta ordem:
1. `secureHeaders()` e `cors({ origin: (o) => origins.includes(o) ? o : null, credentials: true, exposeHeaders: ['set-auth-token'] })`
   — origens = as da web **mais** as nativas: `tauri://localhost`, `http://tauri.localhost`,
   `https://tauri.localhost`, `https://localhost`, `capacitor://localhost`, `http://localhost`.
2. `GET /health` público.
3. `/auth/*` com limite de requisições e repassado a `auth.handler(c.req.raw)`.
4. Middleware de sessão: `auth.api.getSession({ headers })` → 401 se não houver.
5. Rotas de dados com `bodyLimit` e validação Zod.
6. `onError`: **devolva `err.getResponse()` quando for `HTTPException`** (senão um 413 do
   `bodyLimit` vira 500) e só registre/retorne 500 para o resto.

`apps/web/server/dev.ts` sobe a mesma app com `@hono/node-server` na porta 8787; o Vite faz proxy
de `/api` para ela (`server.proxy`). Scripts: `"dev": "vite"`, `"dev:api": "tsx watch server/dev.ts"`.

### Banco escolhido pela `DATABASE_URL`

`server/db/client.ts`:
- vazia ou `pglite:<pasta|memory>` → `@electric-sql/pglite` + `drizzle-orm/pglite` (dev e testes);
- host `*.neon.tech` → `@neondatabase/serverless` (Pool + `ws`) + `drizzle-orm/neon-serverless`;
- outro → `pg` + `drizzle-orm/node-postgres`.

Migrations com `drizzle-kit generate` (pasta `apps/web/drizzle/`, versionada) e um
`server/db/migrate.ts` que aplica com o migrator do driver certo. `.data/` no `.gitignore`.

### Auth (Better Auth)

`createAuth(db, { secret, baseURL, extraOrigins })` com `basePath: '/api/auth'`,
`emailAndPassword`, plugins `bearer()` (apps nativos guardam o token do header `set-auth-token`) e,
se quiser login por nome de usuário, `username()`. Sessão longa (ex.: 60 dias) para app offline.
`trustedOrigins` = origens nativas + web. No cliente, `createAuthClient` com `credentials: 'include'`
na web e `auth: { type: 'Bearer', token }` nos apps.

### `apps/web/vercel.json`

```json
{
  "framework": "vite",
  "installCommand": "cd ../.. && pnpm install --frozen-lockfile",
  "buildCommand": "cd ../.. && pnpm turbo run build --filter=@{{slug}}/web...",
  "outputDirectory": "dist",
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api" },
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ],
  "headers": [
    { "source": "/(.*)", "headers": [
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "X-Frame-Options", "value": "DENY" },
      { "key": "Strict-Transport-Security", "value": "max-age=31536000; includeSubDomains" } ] },
    { "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/sw.js", "headers": [{ "key": "Cache-Control", "value": "no-cache" }] }
  ]
}
```

Na Vercel: **Root Directory = `apps/web`**, adicionar a integração **Neon** (preenche `DATABASE_URL`
e `DATABASE_URL_UNPOOLED`), cadastrar `BETTER_AUTH_SECRET` (`openssl rand -base64 32`) e, se
precisar, `BETTER_AUTH_URL`. `main` = produção; `develop` = preview de homologação.
Sem `BETTER_AUTH_URL`, derive de `VERCEL_PROJECT_PRODUCTION_URL`/`VERCEL_URL`.

`apps/web/.env.example` documenta todas as variáveis (nunca commitar `.env`).

### PWA e modo nativo no mesmo `vite.config.ts`

```ts
VitePWA({
  disable: mode === 'native',          // Tauri/Capacitor já têm os arquivos: sem service worker
  registerType: 'prompt',              // pergunta antes de recarregar (nunca no meio do uso)
  manifest: { name: '{{app}}', short_name: '{{app}}', lang: 'pt-BR', display: 'standalone', start_url: '/', icons: [...] },
  workbox: {
    globPatterns: ['**/*.{js,css,html,svg,woff2,json}'],
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [/^\/api\//], // a API nunca vem do cache
    cleanupOutdatedCaches: true,
  },
})
```
Script `"build:native": "vite build --mode native"`. `define: { __APP_VERSION__: JSON.stringify(pkg.version) }`
para mostrar a versão na tela "Sobre". Com `registerType: 'prompt'` o SW só controla a página a
partir do **próximo** carregamento — mostre "Pronto para usar sem internet" (`useRegisterSW`).

### Camada de plataforma (a UI nunca chama API nativa direto)

`src/platform/types.ts` define a interface (`keepAwake`, `setFullscreen`, `tokenStore`, `saveFile`,
`openFile`, `checkForUpdate`...). `src/platform/index.ts` detecta em tempo de execução:
```ts
if (window.__TAURI_INTERNALS__) return 'desktop';
if (window.Capacitor?.isNativePlatform?.()) return 'android';
return 'web';
```
e carrega `./desktop` ou `./android` com `import()` dinâmico (o bundle web não leva código nativo).
`src/lib/api.ts`: na web a API é a mesma origem (`''`) com cookie; nos apps é
`import.meta.env.VITE_API_URL` com Bearer. Trate `401` como `AuthError`.

---

## 3. Android (APK)

```bash
pnpm --filter @{{slug}}/android add @capacitor/core @capacitor/android
pnpm --filter @{{slug}}/android add -D @capacitor/cli
pnpm --filter @{{slug}}/web build:native
cd apps/android && pnpm exec cap add android   # gera apps/android/android (versionado)
```

`apps/android/capacitor.config.ts`:
```ts
const config: CapacitorConfig = {
  appId: '{{appId}}',
  appName: '{{app}}',
  webDir: '../web/dist',
  server: { androidScheme: 'https' },   // origem https://localhost: segura e liberada no CORS
  android: { allowMixedContent: false },
};
```
Scripts: `"sync": "cap sync android"`, `"open": "cap open android"`.

`android/app/build.gradle` — versão vinda do CI e assinatura por variáveis de ambiente:
```gradle
defaultConfig {
    versionCode ((project.findProperty("appVersionCode") ?: "1") as Integer)
    versionName (project.findProperty("appVersionName") ?: "0.0.0-dev")
}
signingConfigs { release {
    def ks = System.getenv("ANDROID_KEYSTORE_PATH")
    if (ks) { storeFile file(ks); storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
              keyAlias System.getenv("ANDROID_KEY_ALIAS"); keyPassword System.getenv("ANDROID_KEY_PASSWORD") }
} }
buildTypes { release { if (System.getenv("ANDROID_KEYSTORE_PATH")) signingConfig signingConfigs.release } }
```
`versionCode = major*10000 + minor*100 + patch` (sempre cresce entre versões).

Keystore (uma vez, guardar fora do repo — perder a keystore impede atualizar o app instalado):
```bash
keytool -genkey -v -keystore {{slug}}.jks -alias {{slug}} -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 {{slug}}.jks   # vira o secret ANDROID_KEYSTORE_BASE64
```
Sem keystore o CI gera APK **debug** (serve para testar, não para distribuir).
Atualização automática sem Play Store: indicar o **Obtainium** apontando para o repositório.
APK local: `pnpm --filter @{{slug}}/android sync && cd apps/android/android && ./gradlew assembleDebug`.

## 4. Desktop (Tauri)

```bash
pnpm --filter @{{slug}}/desktop add -D @tauri-apps/cli
cd apps/desktop && pnpm tauri init   # frontendDist ../../web/dist, devUrl http://localhost:5173
```
`tauri.conf.json` essenciais:
```json
{
  "productName": "{{app}}", "version": "0.1.0", "identifier": "{{appId}}",
  "build": {
    "frontendDist": "../../web/dist", "devUrl": "http://localhost:5173",
    "beforeDevCommand": "pnpm --filter @{{slug}}/web dev",
    "beforeBuildCommand": "pnpm --filter @{{slug}}/web... build:native"
  },
  "bundle": {
    "targets": ["nsis", "msi", "appimage", "deb"], "createUpdaterArtifacts": true,
    "windows": { "nsis": { "installMode": "currentUser", "languages": ["PortugueseBR", "English"] } }
  },
  "plugins": { "updater": {
    "pubkey": "<chave pública>",
    "endpoints": ["https://github.com/{{owner}}/{{repo}}/releases/latest/download/latest.json"]
  } }
}
```
Chaves do updater: `pnpm tauri signer generate -w ~/.tauri/{{slug}}.key` → pública no
`tauri.conf.json`, privada e senha nos secrets `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)`.
Ícones: `pnpm tauri icon ../web/public/icon-1024.png`. Recursos que o WebView não tem (ex.: manter a
tela ligada) viram `#[tauri::command]` em `src-tauri/src/lib.rs`, chamados pela camada de plataforma.
Avise o usuário: sem certificado pago o Windows mostra o SmartScreen ("Mais informações → Executar").

---

## 5. Geração de versão

Uma versão só para tudo. `.versionrc.json`:
```json
{
  "tagPrefix": "v",
  "releaseCommitMessageFormat": "chore(release): {{currentTag}}",
  "types": [
    { "type": "feat", "section": "Funcionalidades" },
    { "type": "fix", "section": "Correções" },
    { "type": "perf", "section": "Desempenho" },
    { "type": "refactor", "hidden": true }, { "type": "docs", "hidden": true },
    { "type": "test", "hidden": true }, { "type": "build", "hidden": true },
    { "type": "ci", "hidden": true }, { "type": "chore", "hidden": true }, { "type": "style", "hidden": true }
  ],
  "packageFiles": [{ "filename": "package.json", "type": "json" }],
  "bumpFiles": [
    { "filename": "package.json", "type": "json" },
    { "filename": "apps/web/package.json", "type": "json" },
    { "filename": "apps/android/package.json", "type": "json" },
    { "filename": "apps/desktop/package.json", "type": "json" },
    { "filename": "apps/desktop/src-tauri/tauri.conf.json", "type": "json" },
    { "filename": "apps/desktop/src-tauri/Cargo.toml", "updater": "scripts/version-updaters/cargo.cjs" },
    { "filename": "packages/shared/package.json", "type": "json" }
  ]
}
```
`scripts/version-updaters/cargo.cjs`:
```js
const RE = /^version\s*=\s*"([^"]+)"/m;
module.exports.readVersion = (c) => c.match(RE)?.[1];
module.exports.writeVersion = (c, v) => c.replace(RE, `version = "${v}"`);
```
(O Android não tem arquivo de versão: o CI lê o `package.json` na hora do build.)

### Git flow

| Branch | Sai de | Volta para | Merge |
|---|---|---|---|
| `main` | — | — | só versões publicadas, com tag `vX.Y.Z`; produção |
| `develop` | `main` | — | integração; preview |
| `feature/<nome>` | `develop` | `develop` | PR com **squash** (título do PR em Conventional Commits) |
| `release/X.Y.Z` | `develop` | `main` e `develop` | **merge commit** |
| `hotfix/X.Y.Z` | `main` | `main` e `develop` | **merge commit** |

Proteja `main` e `develop` (só PR com CI verde).

### Publicar uma versão

1. Na `develop`: `pnpm release --dry-run` para ver o próximo número.
   (Antes da 1.0.0, `feat` vira PATCH; para subir MINOR use `--release-as minor`.)
2. `git switch -c release/X.Y.Z` e `pnpm release --skip.tag` → atualiza versões e `CHANGELOG.md`,
   cria o commit `chore(release): X.Y.Z`.
3. PR `release/X.Y.Z` → `main` (merge commit). **Quem publica é o usuário**: peça a aprovação.
4. Tag no commit de merge da `main`: `git tag vX.Y.Z && git push origin vX.Y.Z` → o workflow de
   release cria a GitHub Release com as notas do CHANGELOG e anexa `.exe`, `.msi`, `.AppImage`,
   `.deb`, `latest.json` (updater) e `.apk`. A Vercel publica a web pela `main`.
5. Back-merge `main` → `develop` (PR `chore/backmerge-vX.Y.Z`) antes da próxima release.

Hotfix: igual, partindo da `main` em `hotfix/X.Y.Z`.

---

## 6. GitHub Actions

Padrões comuns: `actions/checkout`, `pnpm/action-setup`, `actions/setup-node` com
`node-version-file: .nvmrc` e `cache: pnpm`, `pnpm install --frozen-lockfile`,
`permissions: contents: read` (release: `contents: write`).

**`ci.yml`** (push em `main`, `develop`, `feature/**`, `release/**`, `hotfix/**`; PR para `main`/`develop`):
- `ci`: `format:check` → `lint` → `typecheck` → `test` → `build`
- `pr-title`: `echo "$PR_TITLE" | pnpm exec commitlint` (título vai por `env`, nunca interpolado no script)
- `e2e` (needs ci): `playwright install --with-deps chromium webkit` → `pnpm test:e2e`; sobe `test-results/` se falhar
- `desktop` (needs ci, `ubuntu-22.04`): deps `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf`,
  Rust stable + `Swatinem/rust-cache`, `build:native`, `cargo check`
- `android` (needs ci): JDK 21 temurin, `build:native`, `cap sync android`, `./gradlew assembleDebug`

**`release-build.yml`** (push de tag `v*` e `workflow_dispatch` para build de teste sem publicar):
- `release`: extrai a seção da versão do `CHANGELOG.md` com `awk` e roda
  `gh release create "$GITHUB_REF_NAME" --notes-file notas.md --verify-tag` (se ainda não existir)
- `desktop` (matriz `windows-latest`, `ubuntu-22.04`): `tauri-apps/tauri-action@v0` com
  `projectPath: apps/desktop`, `tauriScript: pnpm tauri`, `includeUpdaterJson: true`, env
  `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` e `VITE_API_URL: ${{ vars.VITE_API_URL }}`; sem a chave,
  passe `--config {"bundle":{"createUpdaterArtifacts":false}}`. Fora de tag, `upload-artifact`.
- `android`: build:native com `VITE_API_URL`, `cap sync`, calcula `versionName`/`versionCode` do
  `package.json`, decodifica `ANDROID_KEYSTORE_BASE64` em `$RUNNER_TEMP`, `assembleRelease`
  (ou `assembleDebug` sem keystore, com `::warning::`), `gh release upload ... --clobber`.
- Use `if: always() && (needs.release.result == 'success' || needs.release.result == 'skipped')`
  para os builds rodarem também no `workflow_dispatch`.

**`migrate.yml`** (push na `main` alterando `apps/web/drizzle/**`, ou manual): `environment: production`,
`concurrency: migrate` sem cancelar, falha com mensagem clara se faltar o secret, roda
`pnpm --filter @{{slug}}/web db:migrate` com `DATABASE_URL: ${{ secrets.DATABASE_URL_UNPOOLED }}`.

### Segredos e variáveis (o usuário cadastra; nunca no código)

| Onde | Nome | Para quê |
|---|---|---|
| Vercel | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | integração Neon |
| Vercel | `BETTER_AUTH_SECRET` (`BETTER_AUTH_URL` opcional) | sessões |
| GitHub secret | `DATABASE_URL_UNPOOLED` (environment `production`) | migrations |
| GitHub secret | `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | updater do desktop |
| GitHub secret | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | APK assinado |
| GitHub variable | `VITE_API_URL` (ex.: `https://{{slug}}.vercel.app`) | API usada pelos apps nativos |

---

## 7. Testes

| Tipo | Ferramenta | Padrão |
|---|---|---|
| Unitário / propriedades | Vitest | regras puras em `packages/*`; fuzz com gerador de semente fixa (`FUZZ_SEED`) |
| Integração da API | Vitest + `createTestApi()` | PGlite em memória + auth real chamados por `app.fetch` (sem porta) |
| Segurança | Vitest | CORS, 401 sem sessão, token adulterado, limites (400/413), isolamento entre usuários |
| E2E | Playwright | `webServer: 'pnpm build && pnpm preview --port 4173'` com **timeout 300 s**; projetos Chromium e WebKit (WebKit ≈ motor do Tauri no Linux) |
| Offline | Playwright (só Chromium) | esperar o aviso "Pronto para usar sem internet", `context.setOffline(true)`, recarregar |
| Carga | `tsx --conditions=source load/carga.ts` | sobe `@hono/node-server` em porta aleatória, N usuários × M aparelhos, mede p50/p95/p99, sai com código 1 se falhar; recusa URL de produção |

`scripts/testar-tudo.mjs` roda formatação → lint → tipos → testes → build → e2e → carga em
sequência e mostra um resumo (`pnpm test:tudo`, `--rapido` pula e2e e carga).
Vitest em `apps/web`: `exclude: ['e2e/**']` e `testTimeout: 30_000` (hash de senha e PGlite).

---

## 8. Armadilhas já conhecidas

- **Node e pnpm**: o projeto pede Node 24; use `corepack enable` (o Turborepo precisa achar o
  binário `pnpm` no PATH, `corepack pnpm` sozinho não basta).
- **`onError` do Hono** engole `HTTPException` e devolve 500 se você não tratar (ver seção 2).
- **Limite de requisições por IP** em `/auth/*`: aparelhos no mesmo Wi-Fi dividem a cota. Não
  limite as rotas de sincronização/uso normal desse jeito.
- **Service worker com `registerType: 'prompt'`** não assume a página no primeiro acesso; testes
  não devem esperar `controllerchange`.
- **Build de produção com PWA** pode passar de 2 min: `webServer.timeout` do Playwright ≥ 300 s.
- **Testes e2e**: depois de salvar, espere a próxima tela renderizar antes de `page.goto` (no WebKit
  o import da rota interrompido aparece como "Importing a module script failed").
- **Esc no Safari** com tela cheia DOM: o primeiro Esc só sai da tela cheia.
- **Posições em texto**: conte colunas sempre na mesma unidade (UTF-16 `str.length`) na leitura e
  na escrita — emoji tem tamanho 2.
- **APK**: perder a keystore = não conseguir atualizar o app instalado. `versionCode` precisa crescer.
- **Capacitor**: `androidScheme: 'https'` e incluir `https://localhost` no CORS e no `trustedOrigins`.
- **Tauri**: incluir `tauri://localhost`, `http://tauri.localhost` e `https://tauri.localhost` nas origens.
- **Offline-first** (se o app precisar): a UI lê/grava só no IndexedDB (Dexie); cada escrita grava o
  registro **e** a mutação na fila na mesma transação; sincronização push → pull com id de mutação
  (idempotência), `version` por registro e cursor `seq` por escopo. Teste queda de rede, resposta
  perdida e resposta incompleta do servidor.
- **Segredos**: nunca commitar `.env`, `.jks`, `.key`; `.env.example` com tudo documentado.

## 9. Documentação que acompanha o projeto

- `README.md`: funcionalidades, tabela de instalação por plataforma (link para `releases/latest`),
  comandos de desenvolvimento, arquitetura.
- `CONTRIBUTING.md` e `docs/processo/versionamento.md`: Conventional Commits, git flow, como publicar.
- `docs/adr/NNNN-*.md`: uma decisão por arquivo (SPA única, Tauri, Capacitor, Hono + Neon, auth, git flow).
- `docs/testes/`: como rodar a rotina e checklist manual do dia de uso.
- Se o projeto usa IA: `Co-Authored-By` nos commits e os prompts em `docs/prompts/`.

## Checklist final para entregar

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` passam localmente
- [ ] `apps/web/vercel.json`, `api/index.ts` e `.env.example` presentes; Root Directory explicado
- [ ] Workflows `ci`, `release-build` e `migrate` criados; lista de secrets entregue ao usuário
- [ ] Versão igual em todos os `package.json`, `tauri.conf.json` e `Cargo.toml`
- [ ] `appId` igual no Capacitor e no Tauri; ícones gerados
- [ ] Origens nativas no CORS e no auth; `VITE_API_URL` configurada para os apps
- [ ] Dizer claramente o que não foi verificado (APK e instaladores só saem no CI)
