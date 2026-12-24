# 0013 — Acompanhamento por arquivos de ritmo

**Status:** Proposta
**Data:** 2026-12-24
**Origem:** docs/prompts/0023-ritmos.md

## Contexto

Os playbacks eram feitos no JJazzLab e trazidos como áudio: mudar o BPM, o mix ou uma pausa exigia exportar tudo de novo. A partitura já tem as cifras, os compassos e o BPM.

## Decisão

- **Lemos os arquivos de ritmo de teclado Yamaha** (SFF1 e SFF2: .sty, .prs, .sst…), os mesmos do JJazzLab, com um leitor próprio em `packages/core/src/style.ts`. O JJazzLab (LGPL) serviu só de referência do comportamento; nenhum código foi copiado.
- **As notas são geradas em ticks da partitura** (`backing.ts`). Por isso BPM, velocidade, repetições e transposição valem para o acompanhamento sem ajuste.
- **Os arquivos ficam só no aparelho**, como os SoundFonts (ADR 0010). A música guarda o nome e a impressão digital; vale o mesmo arquivo ou, sem ele, um de mesmo nome.
- **`song_rhythms`:** ritmo, mix, trecho principal e virada automática de cada música. A linha do grupo tem o mesmo id da música, e qualquer membro ativo a muda; a individual é de cada pessoa, e `active` diz qual vale.
- **`rhythm_mixes`:** mixes prontos por ritmo, pessoais ou de um grupo. A música aponta para o mix e guarda uma cópia, usada se ele for excluído.
- **As marcações (virada, pausa, ataque, manter, final) ficam na partitura**, em `measures[].rhythm`: acompanham o compasso quando ele é movido ou copiado. Só o dono da música as muda.
- **Troca de ritmo no meio da música:** a partitura marca só o número ("style2") no compasso, e `song_rhythms.extras` diz qual arquivo, mix e trecho é cada número. O 1 é o principal. Assim a troca acompanha o compasso, e o ritmo individual pode usar outro arquivo no mesmo lugar. Como a fórmula de compasso, a troca vale pela posição na folha, inclusive nas repetições. Sem o arquivo no aparelho, o trecho fica em silêncio: tocar uma marcha em cima de uma valsa seria pior.
- **Com o áudio da música ligado, o ritmo não toca.** A escolha entre os dois fica guardada por música, no aparelho.
- **Ajuste fino do ritmo (em ms), por música e ritmo, com um padrão para os que ainda não têm o seu.** Fica no aparelho: o atraso percebido depende da saída de som e dos SoundFonts de cada um.

## Consequências

- Sem SoundFont, o acompanhamento toca com sons simples do app.
- O servidor precisa ser atualizado antes dos apps: um servidor antigo recusa as tabelas novas.
- A migration só cria tabelas.

## Alternativas consideradas

- **Enviar os arquivos de ritmo para a nuvem:** mais prático para os colegas, mas são arquivos de terceiros, e o app não guarda nem distribui esse material.
- **Marcações junto do ritmo do grupo:** qualquer membro poderia mudá-las, mas elas se perderiam ao inserir ou apagar compassos.
