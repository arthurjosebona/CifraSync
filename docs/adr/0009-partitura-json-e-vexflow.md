# 0009 — Partitura em JSON próprio, desenhada com VexFlow

**Status:** Proposta
**Data:** 2026-12-22
**Origem:** docs/specs/03-partituras/PLAN.md

## Contexto

O app precisa guardar, desenhar, tocar e editar partituras offline nas três plataformas, com banco gratuito, e receber partituras convertidas de PDF por IA.

## Decisão

- **Formato próprio em JSON**, organizado por compasso, com as notas em texto compacto (`G4/4 A4/8`). A altura é sempre a que soa, sem depender da armadura.
- **VexFlow 5** para o desenho, só com a fonte Bravura embutida, carregado apenas nas telas de partitura.
- **Som sintetizado** com Web Audio, sem samples.
- **Playback só no aparelho**, com os pontos de sincronia dentro da partitura.

## Consequências

- Compasso a compasso, dá para conferir a conta das durações e apontar onde a IA errou.
- Uma partitura comum ocupa poucos KB e segue o sync que já existe.
- O timbre é simples: serve de guia, não de instrumento realista.
- Em cada aparelho é preciso escolher o áudio de novo.

## Alternativas consideradas

- **MusicXML:** padrão de mercado, mas muito verboso: ocupa mais banco e é mais fácil a IA errar. Pode entrar depois como importação.
- **ABC notation (abcjs):** desenha e toca, mas a edição visual e a validação por compasso ficariam presas ao texto ABC.
- **Áudio na nuvem:** arquivos de vários MB por música não cabem no plano gratuito.
