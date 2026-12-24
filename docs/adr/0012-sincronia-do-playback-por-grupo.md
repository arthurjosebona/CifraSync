# 0012 — Sincronia do playback compartilhada pelo grupo

**Status:** Aceita
**Data:** 2026-12-24
**Origem:** docs/prompts/0022-sincronia-do-grupo.md

## Contexto

Os pontos de sincronia ficavam dentro da partitura, que só o dono da música edita. Quando outro membro sincronizava, o trabalho ficava preso no aparelho dele e os colegas tinham de repetir.

## Decisão

- **Tabela própria, `song_syncs`:** uma linha por música, com o mesmo id dela. Guarda os pontos, o BPM, quem fez, e o nome e a impressão digital (SHA-256) do áudio. O áudio continua só no aparelho.
- **Qualquer membro ativo grava**, de qualquer papel, desde que a música esteja num repertório do grupo. O resto da música continua só do dono. Quem grava aparece como autor, e o servidor confere.
- **Vale a última gravada.** Não há cópia de conflito: refazer uma sincronia é rápido.
- **O ajuste pessoal continua possível**, guardado só no aparelho. Ele tem prioridade até a pessoa voltar para a do grupo.
- **Com a música tocando, a mudança de um colega espera a pausa.**
- **O dono também grava dentro da partitura**, como antes, para as versões antigas do app e o backup.

## Consequências

- O app compara a impressão digital do áudio e avisa quando o arquivo é outro.
- Um app antigo não vê a sincronia feita por outro membro até ser atualizado.
- Ao atualizar, o aparelho baixa os dados de novo uma vez, porque a versão anterior ignorava as linhas dessa tabela.
- A migration só cria uma tabela, então pode ser aplicada antes de o site novo entrar no ar.

## Alternativas consideradas

- **Deixar qualquer membro editar a música:** abriria a letra e a partitura junto com a sincronia.
- **Uma sincronia por pessoa, com escolha:** mais uma decisão em cada música, e o grupo quer uma só.
