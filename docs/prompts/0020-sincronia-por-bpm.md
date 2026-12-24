# 0020 — Sincronia por BPM

- **Data:** 2026-12-23
- **Etapa SDD:** SPEC (ajuste) e implementação
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> Além disso gostaria de mais uma feature para implementar, já faça logo, que é na parte de sincronizar as músicas, ter a opção de sincronizar assim, mas também ter de adicionar bpm e só colocar onde começa sabe? pq eu to fazendo os playbacks ent eu sei exatamente os bpms, além disso quando sincroniza as músicas deixar bpm redondo sempre, pq eles ficam tipo 80,3, daí como eu fiz em 80 quando chega no final da música dessincroniza

## Resultado

- Sincronia informando o BPM da gravação e onde o compasso 1 começa.
- Marcar compassos passa a gerar um BPM inteiro e constante. Seguir cada marca virou opção, para gravações de andamento variável.
- Sincronias antigas podem ser fixadas num BPM inteiro com um toque.
