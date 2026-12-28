# TASKS — Partituras tocáveis

Implementa o [PLAN](PLAN.md). Branch: `feature/partituras`.

- [x] **P1** — Formato: leitura, validação, escrita, linha do tempo e transposição no `core`, com testes.
- [x] **P2** — Coluna `score`, migration `0003`, conflito e corte de lotes por tamanho, com testes.
- [x] **P3** — Playback local no IndexedDB.
- [x] **P4** — Desenho da partitura (VexFlow) com cursor e seleção.
- [x] **P5** — Motor de som e tela de tocar.
- [x] **P6** — Sincronizar com o playback.
- [x] **P7** — Editor.
- [x] **P8** — Template para IA, importação e exportação.
- [x] **P9** — Entradas na música, na biblioteca e no palco; testes e2e.
- [ ] **P10** 👤 — Converter um PDF real com o template e conferir de ouvido.
- [ ] **P11** 👤 — Testar som e sincronia no Android e no desktop, com fone Bluetooth também.
- [x] **P12** — Música é cifra ou partitura; partitura dentro do palco no repertório ([prompt 0015](../../prompts/0015-partitura-no-repertorio.md)).
- [x] **P13** — Sons de arquivos SoundFont ([prompt 0019](../../prompts/0019-sons-soundfont.md), [ADR 0010](../../adr/0010-sons-de-soundfont.md)).
- [x] **P15** — Sincronia pelo BPM e BPM inteiro ao marcar compassos ([prompt 0020](../../prompts/0020-sincronia-por-bpm.md)).
- [x] **P16** — Sincronia do playback compartilhada pelo grupo ([prompt 0022](../../prompts/0022-sincronia-do-grupo.md), [ADR 0012](../../adr/0012-sincronia-do-playback-por-grupo.md)).
- [ ] **P14** 👤 — Testar com um SoundFont real, de ouvido, no navegador, no Android e no desktop.
- [x] **P17** — Acompanhamento por ritmos, com mixes e marcações ([prompt 0023](../../prompts/0023-ritmos.md), [ADR 0013](../../adr/0013-acompanhamento-por-ritmos.md)).
- [x] **P19** — Troca de ritmo no meio da música, com mix e ajuste fino de cada um ([ADR 0013](../../adr/0013-acompanhamento-por-ritmos.md)).
- [ ] **P18** 👤 — Ouvir os ritmos reais em algumas músicas e comparar com o JJazzLab.
- [x] **P20** — Partitura escrita para outro instrumento e em PDF ([prompt 0027](../../prompts/0027-instrumento-e-pdf.md)).
- [ ] **P21** 👤 — Gerar um PDF no Android e no desktop, e imprimir.
