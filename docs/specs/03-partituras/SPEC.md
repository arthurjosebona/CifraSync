# SPEC — Partituras tocáveis

**Origem:** [prompt 0013](../../prompts/0013-partituras.md)

## Objetivo

Guardar partituras num formato que o app desenha e toca no BPM da música, tocar junto com um playback seguindo a partitura, e criar essas partituras no próprio app ou a partir de um PDF convertido por IA.

## Requisitos

1. Cada música é **cifra ou partitura** (em JSON), nunca as duas. Músicas antigas com as duas continuam abrindo a cifra no palco até a pessoa escolher qual fica. A partitura sincroniza e é compartilhada nos grupos como o resto da música.
2. O formato cobre: várias pautas e duas vozes por pauta, claves, armadura, fórmula de compasso, anacruse, pontos, ligaduras de valor, quiálteras, acordes, pausas, cifras, letra (com estrofes), seções, repetições com casas, D.C., D.S., Coda e Fine, e mudanças de tom, compasso e andamento no meio.
3. A partitura toca no **BPM da música**, que pode ser mudado na hora e salvo. Mudanças de andamento escritas acompanham na mesma proporção. Funciona offline.
4. Durante a execução, um cursor segue a música, as notas acendem e a página rola sozinha. Tocar num compasso leva a execução até ele.
5. Há metrônomo, contagem de entrada, velocidade de estudo (sem mudar o tom), transposição, volumes separados e, com mais de uma pauta, mostrar e silenciar cada uma.
6. **Playback:** a pessoa escolhe um áudio para a música e o alinha marcando o começo dos compassos enquanto ouve.
    - Um ponto alinha o começo e segue o BPM; dois ou mais fazem a partitura acompanhar a gravação, mesmo com andamento variável.
    - O ajuste fino desloca todos os pontos em milissegundos.
    - A introdução do áudio toca antes do compasso 1, com a contagem de segundos até a entrada.
7. O áudio fica **só no aparelho** (não cabe no banco gratuito). Os pontos de sincronia vão com a música. Quem recebe a música de outro membro pode ter a própria sincronia, guardada só no aparelho.
8. **Editor:** notas pelo teclado do computador ou pelo piano na tela, edição da nota selecionada, compassos, partes, cifras, letra, repetições, desfazer e refazer, ouvir a partir de um compasso.
9. **IA:** o app tem as instruções prontas para copiar, usar com o PDF numa IA e colar a resposta de volta. Ao receber o JSON, aponta o que não entendeu e os compassos cuja soma não fecha.
10. Dá para importar (.json) e exportar a partitura. O backup inclui as partituras, mas não os áudios.
11. **No repertório**, a partitura toca dentro do palco: ← e → (e Page Up/Page Down) trocam de música; ↑ e ↓ rolam a partitura e, na ponta, trocam de música. Fora do repertório, ← e → andam pelos compassos.
12. **Sons de arquivo:** a pessoa adiciona um SoundFont (.sf2 ou .sf3) e escolhe um som dele para cada parte, com busca em português e amostra ao tocar.
    - O arquivo fica **só no aparelho**. A escolha vai com a música e a conta lembra quais arquivos usa.
    - Num aparelho sem o arquivo, o app diz qual falta e toca com o som próprio mais parecido.

## Formato

A referência completa, com exemplos, é o próprio [template para IA](../../../apps/web/src/content/partitura-template-ia.md). Um teste garante que os exemplos dele são lidos sem erro nem aviso.

## Fora do escopo

- Ler o PDF dentro do app: a conversão é feita numa IA externa.
- Dinâmica, articulações, ornamentos e percussão.
- Guardar ou sincronizar o arquivo de áudio na nuvem.
- Editar os pontos de sincronia um por um (hoje: desfazer durante a marcação, ajuste fino ou marcar de novo).

## Critérios de aceite

- Uma partitura com repetição toca na ordem certa e na duração que o BPM manda.
- Depois de sincronizar, a partitura entra no compasso 1 junto com o áudio, e isso continua após recarregar.
- App antigo que edita a música não apaga a partitura.
- Adicionar o mesmo SoundFont em outro aparelho traz de volta os sons escolhidos, sem escolher de novo.
- Edição simultânea da partitura em dois aparelhos gera cópia de conflito, sem perda.
