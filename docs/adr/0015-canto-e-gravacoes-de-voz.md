# 0015 — Canto: avaliação da voz e gravações

**Status:** Proposta
**Data:** 2026-12-26
**Origem:** docs/specs/05-canto/SPEC.md

## Contexto

A escuta do instrumento já mede a altura da voz, mas a transforma em notas inteiras para escrever na pauta. Para treinar canto é preciso o desvio de cada nota, o som gravado e o alinhamento com o que o app toca.

## Decisão

- **O trecho vira uma linha do tempo própria** (`apps/web/src/lib/singing.ts`): os compassos escolhidos, retos, com a fórmula, o tom, a cifra e o ritmo em vigor. O `ScorePlayer` toca essa linha como qualquer partitura; as linhas cantadas entram como partes separadas, para terem volume próprio. O formato da partitura não muda.
- **A avaliação usa a altura crua do YIN** e compara a mediana de cada nota (`singing-eval.ts`). Não passa pelo `NoteTracker` nem pela afinação do instrumento.
- **A voz é gravada pelo mesmo nó de áudio que mede a altura**, em PCM com horário exato, e não pelo `MediaRecorder`, que não informa quando começou e usa formatos diferentes em cada navegador. Guardada em WAV mono a cerca de 24 kHz: por volta de 3 MB por minuto.
- **Os dados do trecho viajam dentro do WAV**, num bloco próprio que os outros programas ignoram. Um arquivo só, que também toca fora do app.
- **Gravações em tabelas locais** (`vocalTakes` e `vocalAudio`), fora da sincronização e da fila de envio. Não somem quando a música é excluída, porque não há como refazê-las; saem ao sair da conta, como os playbacks.

## Consequências

- O alinhamento depende do atraso que o aparelho informa. Fones Bluetooth costumam informar errado: há um ajuste manual.
- Aplicativos de mensagem que convertem áudio apagam o bloco com os dados. O arquivo precisa ir como documento, e o app avisa.
- Sem fone, o som do app entra no microfone e é avaliado como voz.

## Alternativas consideradas

- **Áudio comprimido (Opus ou AAC):** cerca de dez vezes menor, mas nem todo aparelho grava e lê o mesmo formato.
- **Cancelamento de eco do navegador, para dispensar o fone:** deforma a voz e a medida da altura.
