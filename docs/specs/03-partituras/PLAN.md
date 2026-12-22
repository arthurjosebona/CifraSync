# PLAN — Partituras tocáveis

Implementa a [SPEC](SPEC.md). Decisões em [ADR 0009](../../adr/0009-partitura-json-e-vexflow.md).

## Dados

- Coluna `score text` (nula) em `songs`, migration `0003`. O texto é o JSON da partitura, até 300 mil caracteres. No Zod o campo tem padrão `null`, para aceitar envios de apps antigos.
- `push`: partitura diferente também conta como conflito de conteúdo.
- `push` e `pull` cortam os lotes por tamanho (~2 MB), por causa do limite de 4,5 MB da Vercel.
- Tabela local `playbacks` (Dexie v2): o áudio em Blob, fora da fila de sincronização. Sai junto com a música e ao sair da conta.

## Código

| Onde | O quê |
|---|---|
| `packages/core/src/score.ts` | tipos, leitura tolerante, validação e escrita do JSON |
| `packages/core/src/score-timeline.ts` | repetições, linha do tempo, conversão posição ↔ segundos (BPM ou pontos de sincronia) |
| `packages/core/src/score-transpose.ts` | transposição com a grafia do tom de destino |
| `apps/web/src/lib/score-player.ts` | sintetizador (Web Audio), metrônomo e playback num relógio só |
| `apps/web/src/lib/score-edit.ts` | operações do editor, como funções puras |
| `apps/web/src/components/score/` | desenho com VexFlow, cursor, destaque e clique |
| `apps/web/src/routes/Partitura.tsx` | `/partitura/:id` — tocar e sincronizar |
| `apps/web/src/routes/PartituraEditor.tsx` | `/partitura/:id/editar` |

## Relógio

A posição é medida em segundos de mídia. Sem playback, são os segundos da partitura no BPM. Com playback, são os do áudio: a cada 25 ms o relógio do Web Audio é corrigido aos poucos pela posição do áudio (ou de uma vez, se a diferença passar de 100 ms). Notas e cliques são agendados com antecedência e o cursor desconta a latência da saída de som.

## Ordem de publicação

A migration precisa rodar **antes** de publicar os apps: um app novo contra um servidor antigo perderia a partitura ao sincronizar, porque o servidor devolve a música sem o campo.
