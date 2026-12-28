# 0027 — Partitura para outro instrumento e em PDF

- **Data:** 2026-12-28
- **Etapa SDD:** SPEC → implementação
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> como vc faz pra converter assim? me ensina e se for algo mais complexo do que transpose comum depois implemente no app, além disso gostaria de uma funcionalidade de gerar pdf a partir das partituras

Veio depois de converter à mão uma partitura de acordeon para sax tenor em Si♭.

## Resultado

- A partitura pode ser lida por instrumentos transpositores, na tela e no PDF, sem mudar o som nem a música salva.
- O PDF usa o mesmo desenho da tela, em 300 pontos por polegada, sem biblioteca nova. As páginas são imagens: o texto delas não pode ser selecionado.
