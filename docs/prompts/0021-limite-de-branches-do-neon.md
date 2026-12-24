# 0021 — Limite de branches do Neon

- **Data:** 2026-12-24
- **Etapa SDD:** Manutenção (infraestrutura)
- **Feature:** —

## Prompt

> Resolva isso e documente para nunca mais ocorrer esse problema

O problema: a prévia da Vercel falhou porque o banco chegou ao limite de 10 branches do plano gratuito do Neon.

## Resultado

- Só `main` e `develop` publicam na Vercel, com teste que protege a regra ([ADR 0011](../adr/0011-publicacoes-so-de-main-e-develop.md)).
- Oito branches de banco de PRs já integrados foram apagados no Neon.
- O processo de versionamento explica a regra e o que fazer se o erro aparecer.
