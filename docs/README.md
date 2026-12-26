# Documentação do CifraSync

```
docs/
├─ contexto/        # O que o produto é e como deve se comportar (fonte para as SPECs)
├─ specs/           # Uma pasta por feature: SPEC.md → PLAN.md → TASKS.md
├─ prompts/         # Prompts enviados à IA, versionados em ordem
├─ adr/             # Decisões de arquitetura (Architecture Decision Records)
├─ processo/        # Como trabalhamos: fluxo SDD, templates e versionamento
└─ testes/          # Rotina de testes e checklist para o dia do evento
```

## `contexto/`

| Arquivo | Conteúdo |
|---|---|
| [visao-do-produto.md](contexto/visao-do-produto.md) | Visão, público, conceitos do domínio e princípios |
| [requisitos.md](contexto/requisitos.md) | Requisitos funcionais (`RF-xx`) e não funcionais (`RNF-xx`) com prioridade P0/P1/P2 e o que está fora do escopo |
| [dominio-musical.md](contexto/dominio-musical.md) | Formato da cifra, formatação automática, leitura de acordes, transposição, capotraste, diagramas |
| [sincronizacao-offline.md](contexto/sincronizacao-offline.md) | Dados, protocolo de sync, grupos e permissões |
| [modo-palco.md](contexto/modo-palco.md) | Teleprompter: layout, paginação, rolagem automática/híbrida, personalização |

> [!NOTE]
> Os documentos de contexto descrevem **comportamento**. Onde citam tecnologias (bibliotecas, banco, protocolos), são **notas preliminares**: a escolha só vale depois de aprovada no `PLAN.md` da feature correspondente.

## `specs/`

Uma pasta numerada por feature, seguindo os templates de [`processo/sdd/templates/`](processo/sdd/templates/):

| Pasta | Feature | Etapa |
|---|---|---|
| [01-mvp](specs/01-mvp/SPEC.md) | Produto inicial (MVP multiplataforma) | Implementado · [PLAN](specs/01-mvp/PLAN.md) · [TASKS](specs/01-mvp/TASKS.md) · [verificação](specs/01-mvp/VERIFICACAO.md) · [ajustes até a v1.0](specs/01-mvp/AJUSTES.md) |
| [02-contas-e-administracao](specs/02-contas-e-administracao/SPEC.md) | Cadastro sem e-mail, troca de senha e administração | Implementado · [PLAN](specs/02-contas-e-administracao/PLAN.md) · [TASKS](specs/02-contas-e-administracao/TASKS.md) |
| [03-partituras](specs/03-partituras/SPEC.md) | Partituras tocáveis com playback, editor e conversão por IA | Implementado · [PLAN](specs/03-partituras/PLAN.md) · [TASKS](specs/03-partituras/TASKS.md) |
| [04-importacao-em-massa](specs/04-importacao-em-massa/SPEC.md) | Importação de várias músicas e repertórios de uma vez | Implementado |
| [05-canto](specs/05-canto/SPEC.md) | Treino de afinação e duas vozes, com gravação | Implementado, falta testar com voz real |

## `testes/`

| Arquivo | Conteúdo |
|---|---|
| [README.md](testes/README.md) | Como rodar a rotina completa (`pnpm test:tudo`), o que cada tipo de teste cobre, bugs encontrados e riscos conhecidos |
| [checklist-dia-do-evento.md](testes/checklist-dia-do-evento.md) | Checklist manual para a véspera e o dia de uso (missa, show) |

## `prompts/`

Ver [prompts/README.md](prompts/README.md).

## `adr/`

Ver [adr/README.md](adr/README.md).

## `processo/`

- [sdd/SKILL.md](processo/sdd/SKILL.md) — o fluxo SDD (IDEA → SPEC → PLAN → TASKS → implementação)
- [sdd/templates/](processo/sdd/templates/) — modelos de SPEC, PLAN, TASKS, TESTS e ROLLBACK
- [versionamento.md](processo/versionamento.md) — Conventional Commits, branches, releases e autoria com IA
