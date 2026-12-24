# 0023 — Acompanhamento por ritmos

- **Data:** 2026-12-24
- **Etapa SDD:** SPEC (ajuste) e implementação local, para teste
- **Feature:** [03-partituras](../specs/03-partituras/SPEC.md)

## Prompt

> Agora te dou mais uma missão, a ideia é implementar os playbacks diretamente no aplicativo, na parte das partituras. Como funcionará: Por padrão já temos a pasta geral onde deixamos os playbacks e agora os sf2, a ideia é adicionar os ritmos também nessa pasta, deverá ocorrer quase que nem no jjazzlab que é onde usamos para criar os playbacks, selecionamos um ritmo para uma música, porém ele irá puxar os acordes automaticamente que estão na música, cifrados na partitura, também deve ter uma parte de mix para o estilo, que esse mix será meio geral, deve ser possível criar presets para cada um dos ritmos, então posso criar o mix "Só bateria" para a guarania, e o mix "Só baixo" para a vaneira, e assim vai. A ideia é que ele se ajuste de acordo com o bpm da música, seja meio em tempo real mesmo, e deve ser sincronizado automaticamente com a partitura, uma vez que os dois estarão no mesmo bpm, além disso deve ser possível adicionar aquelas pausas, manter, ataque com prato, ending e tudo mais que tem no sf2 nos compassos da partitura, assim como funciona no jjazzlab. Todos esses presets e etc devem ser compartilhados, deve ficar salvo também o ritmo em cada uma, e ser possível adicionar um individual ou um de grupo, que nem nos bpm, alterar individualmente, e dps selecionar se utilizará o individual ou de grupo, para poder ter mixes diferentes pra mesma música e etc, mas também conseguir utilizar prontos. Identifique a melhor forma de integrar isso e faça apenas no meu local primeiro e me de instruções de como abrir para testar, após isso eu irei testar e te dou o feedback.

## Resultado

- Leitor de arquivos de ritmo Yamaha e gerador do acompanhamento a partir das cifras ([ADR 0013](../adr/0013-acompanhamento-por-ritmos.md)).
- Painel "Ritmo" na partitura: escolha do ritmo, mix por instrumento, mixes prontos, versão do grupo ou individual.
- Marcações por compasso na partitura e no editor.
- Pasta de ritmos e de sons adicionada de uma vez em Ajustes.
- Só no computador local, à espera do teste de ouvido.
