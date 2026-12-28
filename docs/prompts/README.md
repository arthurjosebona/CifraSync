# Prompts

Registro dos pedidos feitos à IA, em ordem, para manter a rastreabilidade de como o projeto foi construído.

## Convenção

- Arquivo: `NNNN-titulo-curto.md` (numeração sequencial de 4 dígitos).
- Conteúdo: data, etapa SDD, feature (`docs/specs/NN-...`), o **prompt** como foi enviado e o **resultado** (arquivos criados ou alterados).
- Referências a produtos de terceiros usados apenas como exemplo são trocadas por `[app de referência]`.
- O commit que adiciona o prompt é o mesmo que adiciona o resultado dele, ou o anterior.

## Índice

| # | Data | Etapa | Feature | Resumo |
|---|---|---|---|---|
| [0001](0001-levantamento-e-contexto.md) | 2026-11-20 | IDEA / contexto | 01-mvp | Levantamento do funcionamento desejado e das features |
| [0002](0002-repositorio-e-spec-inicial.md) | 2026-11-20 | SPEC | 01-mvp | Criação do repositório, estrutura de docs e SPEC inicial |
| [0003](0003-aprovacao-spec-e-plan.md) | 2026-11-20 | PLAN | 01-mvp | Aprovação da SPEC e geração do PLAN |
| [0004](0004-aprovacao-plan-git-flow-e-tasks.md) | 2026-11-20 | TASKS | 01-mvp | Aprovação do PLAN, inclusão do git flow e geração do TASKS |
| [0005](0005-git-flow-desde-o-inicio.md) | 2026-11-20 | TASKS (ajuste) | 01-mvp | Git flow aplicado desde o início do projeto |
| [0006](0006-aprovacao-tasks-e-t1.md) | 2026-11-20 | Implementação | 01-mvp | Aprovação do TASKS, push inicial e criação da develop (T1) |
| [0007](0007-execucao-autonoma-fases-0-e-1.md) | 2026-11-20 | Implementação | 01-mvp | Execução das Fases 0 e 1 até as tarefas que dependem do autor |
| [0008](0008-repo-publico-release-e-fase-2.md) | 2026-11-20 | Implementação | 01-mvp | Release 0.1.0, correção do CI e Fase 2 (SPA local) |
| [0009](0009-construir-tudo-antes-de-testar.md) | 2026-11-20 | Implementação | 01-mvp | Construir a aplicação completa e testar depois do deploy |
| [0010](0010-fases-3-a-8.md) | 2026-11-20 | Implementação | 01-mvp | Fases 3 a 8: palco, servidor e sync, grupos, desktop, Android e polimento |
| [0011](0011-primeiro-deploy-e-hotfix.md) | 2026-11-22 | Implementação | 01-mvp | Primeiro deploy, release 0.3.0 e hotfix 0.3.1 das rotas da API |
| [0012](0012-contas-sem-email-e-admin.md) | 2026-11-22 | SPEC → implementação | 02-contas-e-administracao | Cadastro sem e-mail, troca de senha e administração |
| [0013](0013-partituras.md) | 2026-12-22 | SPEC → implementação | 03-partituras | Partituras tocáveis, playback sincronizado, editor e template para IA |
| [0014](0014-importacao-em-massa.md) | 2026-12-22 | SPEC → implementação | 04-importacao-em-massa | Importação de várias músicas e repertórios de uma vez |
| [0015](0015-partitura-no-repertorio.md) | 2026-12-22 | SPEC → implementação | 03-partituras | Música é cifra ou partitura; setas trocam de música no repertório |
| [0016](0016-modo-treino.md) | 2026-12-23 | SPEC → implementação | 03-partituras | Modo treino: partitura e metrônomo em BPM próprio, sem playback |
| [0017](0017-selecao-e-gravacao.md) | 2026-12-23 | SPEC → implementação | 03-partituras | Seleção, copiar e colar no editor; gravação pelo teclado |
| [0018](0018-escuta-do-instrumento.md) | 2026-12-23 | SPEC → implementação | 03-partituras | Gravação ouvindo o instrumento, com afinação própria |
| [0019](0019-sons-soundfont.md) | 2026-12-23 | SPEC → implementação | 03-partituras | Sons de arquivos SoundFont, com o arquivo só no aparelho |
| [0020](0020-sincronia-por-bpm.md) | 2026-12-23 | SPEC → implementação | 03-partituras | Sincronia pelo BPM e BPM inteiro ao marcar compassos |
| [0021](0021-limite-de-branches-do-neon.md) | 2026-12-24 | Manutenção | — | Só `main` e `develop` publicam na Vercel, por causa do limite do Neon |
| [0022](0022-sincronia-do-grupo.md) | 2026-12-24 | SPEC → implementação | 03-partituras | Sincronia do playback compartilhada pelo grupo |
| [0023](0023-ritmos.md) | 2026-12-24 | SPEC → implementação | 03-partituras | Acompanhamento por ritmos, com mixes e marcações por compasso |
| [0024](0024-edicao-em-grupo-e-cifras.md) | 2026-12-25 | SPEC → implementação | 01-mvp, 03-partituras | Edição em grupo, cifras no compasso, BPM digitável e importação de vários arquivos |
| [0025](0025-canto.md) | 2026-12-26 | SPEC → implementação | 05-canto | Treino de afinação e duas vozes, com gravação e troca entre parceiros |
| [0026](0026-figura-consome-as-seguintes.md) | 2026-12-26 | SPEC → implementação | 03-partituras | No editor, a figura maior consome as seguintes em vez de ser recusada |
| [0027](0027-instrumento-e-pdf.md) | 2026-12-28 | SPEC → implementação | 03-partituras | Partitura escrita para outro instrumento e geração de PDF |
