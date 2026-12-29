# 0014 — Edição das músicas pelo grupo

**Status:** Aceita
**Data:** 2026-12-25
**Origem:** docs/prompts/0024-edicao-em-grupo-e-cifras.md

## Contexto

Num grupo, o repertório era compartilhado, mas cada música só podia ser mudada pelo dono. Quem quisesse corrigir uma cifra ou trocar o som de uma parte precisava copiar a música, e o grupo passava a ter várias versões da mesma.

## Decisão

- **A permissão é do repertório compartilhado, não do papel da pessoa.** `group_setlists.open_edit` ("Todos editam") é ligado e desligado só por quem compartilhou. Os grupos que já existem continuam como estavam. "Novo repertório do grupo" já nasce aberto.
- **Aberto, todo membro ativo muda o repertório e as músicas dele**: cifra, partitura, sons, ritmo, tom e BPM. É a mesma música, não uma cópia, e o dono não muda.
- **Não importa quem pôs a música no repertório**, desde que o dono dela seja membro ativo do grupo (revisto em 2026-12-29, na 1.3.2). Se o dono sai do grupo, só ele volta a editá-la.
  - Antes, só valia a música posta pelo próprio dono (`setlist_items.added_by`). Na prática, quem organizava os repertórios punha as músicas dos colegas, e elas ficavam fechadas mesmo com "Todos editam" ligado.
  - Risco aceito: quem pode abrir um repertório no grupo pode pôr nele a música de um colega e passar a editá-la. Só alcança músicas que a pessoa já recebe e donos que estão no mesmo grupo.
  - `added_by` continua carimbado pelo servidor, só como registro. A migration 0009 preencheu parte dos itens antigos.
- **Excluir continua só do dono.**
- **Edições ao mesmo tempo se juntam no aparelho, antes do envio** (`mergeSongs`, `mergeScores`): campo a campo e, na partitura, compasso a compasso e parte a parte. A fila guarda a versão de onde a edição partiu (`base`).
- **Se os dois mudaram o mesmo ponto**, o editor pergunta antes de salvar por cima. Se a disputa só aparece na sincronização, vale a que chegou primeiro ao servidor, e a outra vira cópia na biblioteca de quem a escreveu. Nada se perde.
- **Com a música tocando, a mudança de um colega espera a pausa.**

## Consequências

- Não é edição ao vivo com cursores: com a tela aberta, as mudanças dos outros chegam a cada 15 s.
- Compasso inserido no meio enquanto outro edita conta como conflito, porque o número do compasso deixa de dizer qual é qual.
- Versões antigas do app continuam funcionando, mas não mostram a permissão nova.
- A migration 0007 só acrescenta duas colunas.

## Alternativas consideradas

- **Todo editor do grupo edita as músicas:** mudaria em silêncio a permissão dos grupos existentes.
- **Uma cópia da música que pertence ao grupo:** duplicaria a biblioteca e deixaria a versão pessoal desatualizada.
- **CRDT para edição ao vivo:** muito mais complexo e com servidor sempre ligado, fora do custo zero do projeto.
