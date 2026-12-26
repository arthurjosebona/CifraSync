# SPEC — Canto

**Origem:** [prompt 0025](../../prompts/0025-canto.md) · **Decisões:** [ADR 0015](../../adr/0015-canto-e-gravacoes-de-voz.md)

## Objetivo

Dois cantores iniciantes treinam afinação e duas vozes, cada um na sua casa, com as partituras que já existem no app. Área separada do editor: nada aqui altera a partitura.

## Preparar

1. Entrada pelo menu **Canto** ou pelo botão **Cantar** da partitura.
2. Trecho do compasso X ao Y, em laço se quiser, com BPM e tom próprios. O trecho toca direto, sem as repetições escritas.
3. A linha cantada é uma parte e uma voz da pauta. Voz com acordes vira duas linhas: **nota de cima** e **nota de baixo**. A que sobra é a "outra voz" (dá para trocar). Onde só há uma nota escrita, as duas linhas cantam em uníssono.
4. As oitavas inteiras mudam só as vozes; o acompanhamento continua na altura normal.
5. Com a nota mais grave e a mais aguda de quem canta, o app sugere o tom: primeiro só outra oitava, depois a menor mudança de tom.

## Modo 1 — acertar a nota

6. O app toca a nota e escuta. Mostra a nota pedida, a cantada, o desvio em cents e **suba**, **desça** ou **afinado**; nota certa em outra altura aparece como **outra oitava**.
7. Avança quando a nota fica afinada pelo tempo escolhido (padrão 2 s). Falhas de até 0,3 s não zeram o tempo.
8. Vale para notas soltas (sorteadas dentro da voz de quem canta) ou para as notas do trecho, uma a uma.
9. O microfone é ignorado enquanto a nota de exemplo soa.

## Modo 2 — cantar o trecho

10. Contagem, cursor e volumes separados: minha linha, outra voz, acompanhamento (outras partes e ritmo) e metrônomo.
11. A linha cantada aparece ao vivo sobre as notas; com **Sem ver**, só no fim.
12. Resultado por nota: afinada, baixa, alta, outra nota, outra oitava, não cantada ou foi para a outra voz. No fim, porcentagem, tendência e **repetir só os compassos com erro**. Entre compassos separados, o anterior toca para preparar a entrada e não é avaliado.

## Avaliação

- Altura medida, sem a afinação do instrumento e sem arredondar. Tolerância de ±50 cents, ou ±30.
- Mediana da nota, sem os primeiros 150 ms (até 30% dela) e os últimos 80 ms (até 15%).
- Até 100 cents de desvio é baixa ou alta; acima disso, outra nota.
- Menos de 25% da nota com voz: não cantada.
- Atrasos descontados: o da saída e o da entrada, informados pelo aparelho, mais o atraso extra do fone, escolhido à mão.

## Gravações

13. Cada tentativa guarda a voz (WAV mono) e o resultado. Ouve-se sozinha ou com as outras linhas e a guia, no tempo certo e com volumes separados. Tentativa sem voz não é guardada.
14. **Exportar** gera um `.wav` comum com os dados do trecho dentro. **Importar** o do parceiro ajusta trecho, tom e BPM e o toca como guia. Uma gravação própria também pode ser a guia.
15. A guia é recusada se a música ou a partitura forem outras, e não toca em outro tom ou BPM.
16. Ficam só no aparelho; a tela mostra o espaço usado e permite apagar. Sair da conta apaga as gravações, com aviso.
17. Histórico por trecho e linha: data, tom, BPM e porcentagem.

## Fora do escopo

Mais de uma pessoa por microfone, nota geral de "qualidade da voz" e qualquer mudança na escuta do instrumento, na gravação que escreve na pauta ou no formato da partitura.

## Tarefas

Branch: `feature/canto`.

- [x] **C1** — Linhas, trecho, tom sugerido e avaliação, com testes.
- [x] **C2** — Gravação da voz, armazenamento local, exportar e importar, com testes.
- [x] **C3** — Telas Preparar, Nota, Cantar e Gravações; teste e2e com microfone simulado.
- [ ] **C4** 👤 — Testar com voz real no celular e no computador, com fone com fio e Bluetooth.
- [ ] **C5** 👤 — Trocar uma gravação de verdade com o parceiro.
