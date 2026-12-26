# 0024 — Edição em grupo, cifras no compasso, BPM e importação

- **Data:** 2026-12-25
- **Etapa SDD:** SPEC (ajuste) → implementação → versão 0.16.0
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md) e [01-mvp](../specs/01-mvp/SPEC.md)

## Prompt (resumo)

> Melhorar a adição de cifras na partitura: dois cliques no compasso abrem o campo da cifra, que fica no começo; para o meio, um espaço entre a outra cifra e a nova. Delete remove só a cifra, não a nota abaixo. Copiar e colar com as cifras junto, copiando o compasso todo; clicando de novo, só a nota. Atalhos para quem já conhece editores.
>
> Repertório totalmente compartilhado no grupo: todos editam as mesmas músicas, a cifra, a partitura, o som, o ritmo.
>
> Digitar o BPM e segurar + e − para mudar rápido.
>
> Importar várias músicas de uma vez: 150 JSONs, Ctrl+A na janela, e entra tudo automaticamente.

## Resultado

- Editor de partitura: seleção por compasso, cifras digitadas na pauta, cópia de compassos com as cifras, duplicar, lista de atalhos (tecla `?`).
- "Todos editam" nos repertórios de grupo, com junção das edições simultâneas ([ADR 0014](../adr/0014-edicao-em-grupo.md)).
- BPM digitável e com botões de segurar na partitura, no treino e na gravação.
- "Abrir arquivos" em Nova música e no editor aceita vários; também dá para arrastá-los para Importar. Vários arquivos só de músicas entram sem conferência, e os avisos aparecem depois.
