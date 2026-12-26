# 0026 — Figura maior consome as seguintes

- **Data:** 2026-12-26
- **Etapa SDD:** SPEC → implementação
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> Quero uma pequena melhoria na parte de edição das partituras, atualmente quando tem uma figura de pausa por exemplo tenho um dó em colchei e uma pausa de colcheia logo depois, atualmente não consigo alterar a colcheia do dó para semínima, gostaria que fosse possível, que ele "comesse" a próxima nota, o mesmo deve acontecer se tiver uma nota ou alguma coisa, não deve barrar, deve consumir essa nota, não precisa ter espaço sobrando na pauta, pq no caso de perder a nota que não queria, dá ctrl v e faz novamente, isso torna mais profissional para quem sabe fazer partitura, mais rápido, pois não irá limitar e quem sabe não terá esses problemas. mas ainda assim deixe o limite por compasso e não deixe inserir figura maior do que o compasso permite na posição atual, e não consuma a figura ou pausa que vem antes, por exemplo num compasso 2/4 se tiver um dó de semínima e depois eu quiser inserir uma mínima não consuma o dó para ocupar o compasso todo. Depois disso pode fazer deploy e subir os apk e tudo mais.

## Resultado

- Inserir ou aumentar uma figura consome as notas e pausas seguintes do compasso; o que sobra de uma figura alcançada em parte vira pausa.
- Espaço livre no fim do compasso é usado antes, para encurtar e aumentar de volta não perder notas.
- O que vem antes não muda, e o que passaria da barra continua recusado, com aviso.
