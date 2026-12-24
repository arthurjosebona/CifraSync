# 0011 — Publicações na Vercel só de `main` e `develop`

**Status:** Aceita
**Data:** 2026-12-24
**Origem:** docs/prompts/0021-limite-de-branches-do-neon.md

## Contexto

A integração Neon–Vercel cria um branch do banco para cada branch do Git que gera uma prévia. O plano gratuito do Neon aceita 10 branches, e eles só somem quando a publicação é apagada na Vercel. Cada feature, release e back-merge deixava um para trás. Em 2026-12-23 o limite foi atingido e a prévia de um PR falhou antes de compilar, com a mensagem "Branch limit reached".

A [ADR 0008](0008-decisoes-em-aberto-da-spec.md) previa as prévias num único branch `dev` do Neon, mas a integração não funciona assim.

## Decisão

- **Só `main` e `develop` publicam na Vercel.** A regra fica em `git.deploymentEnabled`, no `apps/web/vercel.json`. As outras branches não geram publicação nem branch de banco.
- **O banco tem dois branches:** `main` (produção) e `preview/develop` (homologação). Esta decisão substitui a linha "Previews da Vercel" da ADR 0008.
- **Um teste unitário protege a regra** (`apps/web/src/lib/vercel-config.test.ts`): o CI falha se outra branch puder publicar.

## Consequências

- O número de branches do banco não cresce mais, e nenhuma limpeza periódica é necessária.
- PRs de feature não têm mais site de prévia. Eles são conferidos pelo CI (build e testes no navegador) e localmente; o site de homologação é o da `develop`, depois do merge.
- Uma branch criada antes desta decisão precisa trazer a `develop` para herdar a regra, porque a Vercel lê o arquivo do próprio commit.

## Alternativas consideradas

- **Apagar os branches à mão a cada release:** depende de alguém lembrar.
- **Apagar pelo GitHub Actions ao fechar o PR:** mantém as prévias, mas exige guardar uma chave do Neon ou da Vercel no repositório, e muitos PRs abertos ainda atingiriam o limite.
- **Plano pago do Neon:** custo mensal para um problema que a configuração resolve.
