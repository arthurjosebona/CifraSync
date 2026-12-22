# 0013 — Partituras tocáveis

- **Data:** 2026-12-22
- **Etapa SDD:** SPEC, PLAN, TASKS e implementação
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> De um pull para ver se está tudo atualizado e adicione suporte para partitura, num formato de json armazena ou algo assim, para conseguir armazenar e reproduzir ela, deve ter suporte para compasso e etc, daí eu adiciono um bpm em cada música e deve tocar nesse bpm, além disso, deve ter suporte para playback, que deve ser possível sincronizar de alguma forma para eu conseguir tocar junto com o playback seguindo a partitura. Deve existir tb no site e/ou no app para conseguir criar essas partituras tocáveis no app, além disso crie um modelo genérico para mim, um template para eu usar com IA para converter meus pdfs de partitura em tocável

## Resultado

- [SPEC](../specs/03-partituras/SPEC.md), [PLAN](../specs/03-partituras/PLAN.md), [TASKS](../specs/03-partituras/TASKS.md) e [ADR 0009](../adr/0009-partitura-json-e-vexflow.md).
- [Template para converter PDF com IA](../../apps/web/src/content/partitura-template-ia.md).
- Implementação das tarefas P1–P9 na branch `feature/partituras`.
