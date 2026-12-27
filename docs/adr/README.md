# Decisões de arquitetura (ADR)

Cada decisão técnica relevante vira um arquivo `NNNN-titulo-curto.md`, criado quando o `PLAN.md` que a introduz é aprovado.

Modelo:

```markdown
# NNNN — Título

**Status:** Proposta | Aceita | Substituída por NNNN
**Data:** AAAA-MM-DD
**Origem:** docs/specs/NN-feature/PLAN.md

## Contexto
## Decisão
## Consequências
## Alternativas consideradas
```

## Índice

| ADR | Decisão | Status |
|---|---|---|
| [0001](0001-spa-unica-multiplataforma.md) | Uma SPA React para todas as plataformas | Aceita |
| [0002](0002-tauri-no-desktop.md) | Tauri 2 no desktop (Windows e Linux) | Aceita |
| [0003](0003-capacitor-no-android.md) | Capacitor no Android | Aceita |
| [0004](0004-api-hono-e-neon-na-vercel.md) | API Hono em Vercel Functions com Neon Postgres | Aceita |
| [0005](0005-offline-first-e-sync-proprio.md) | Offline-first com IndexedDB e sync próprio | Aceita |
| [0006](0006-autenticacao-better-auth.md) | Autenticação com Better Auth | Aceita |
| [0007](0007-versionamento-git-flow.md) | Git flow desde o início e commit-and-tag-version | Aceita |
| [0008](0008-decisoes-em-aberto-da-spec.md) | Decisões dos pontos em aberto da SPEC do MVP | Aceita |
| [0009](0009-partitura-json-e-vexflow.md) | Partitura em JSON próprio, desenhada com VexFlow | Proposta |
| [0010](0010-sons-de-soundfont.md) | Sons de arquivos SoundFont, guardados só no aparelho | Proposta |
| [0011](0011-publicacoes-so-de-main-e-develop.md) | Publicações na Vercel só de `main` e `develop` | Aceita |
| [0012](0012-sincronia-do-playback-por-grupo.md) | Sincronia do playback compartilhada pelo grupo | Aceita |
| [0013](0013-acompanhamento-por-ritmos.md) | Acompanhamento por arquivos de ritmo | Proposta |
| [0014](0014-edicao-em-grupo.md) | Edição das músicas pelo grupo, por repertório aberto | Aceita |
| [0015](0015-canto-e-gravacoes-de-voz.md) | Canto: avaliação da voz e gravações | Proposta |
| [0016](0016-treino-de-canto-na-conta.md) | Treino de canto sincronizado com a conta | Aceita |
| [0017](0017-atualizacao-do-app-android.md) | O app do Android atualiza as próprias telas | Aceita |
