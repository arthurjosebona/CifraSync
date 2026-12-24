# 0022 — Sincronia do playback para o grupo

- **Data:** 2026-12-24
- **Etapa SDD:** SPEC (ajuste) e implementação
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> Uma pergunta, como funciona a sincronização dos playbacks atualmente? é individual ou compartilha com os amigos? tipo meu colega sincronizou a música pra ele, eu quero usar a msm sincronização, teria alguma forma de fazer isso pra facilitar e ficar tudo sincronizado sempre?

> Pode fazer isso dps já faz deploy de tudo e gera os baixáveis

## Resultado

- A sincronia de qualquer membro vale para todo o grupo, com o nome de quem fez ([ADR 0012](../adr/0012-sincronia-do-playback-por-grupo.md)).
- Continua possível ajustar só para si e voltar à do grupo.
- O app avisa quando o áudio do aparelho não é o mesmo arquivo usado na sincronia.
