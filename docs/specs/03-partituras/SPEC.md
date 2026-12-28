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
    - **Pelo BPM:** a pessoa digita o BPM da gravação e onde o compasso 1 começa, em segundos ou tocando na hora certa.
    - **Marcando compassos:** das marcas saem um BPM **inteiro** e constante e o começo que melhor combina com elas, para a partitura não se soltar até o fim. Se o andamento da gravação varia, uma opção faz a partitura seguir cada marca.
    - O BPM da gravação é guardado na sincronia e não muda com o BPM da música.
    - O ajuste fino desloca todos os pontos em milissegundos.
    - A introdução do áudio toca antes do compasso 1, com a contagem de segundos até a entrada.
7. O áudio fica **só no aparelho** (não cabe no banco gratuito). A sincronia vale para **todos os que têm a música**: qualquer membro do grupo pode fazê-la ou refazê-la, seja quem for o dono, e vale a última ([ADR 0012](../../adr/0012-sincronia-do-playback-por-grupo.md)).
    - O painel mostra quem sincronizou e avisa se o áudio do aparelho não é o mesmo arquivo.
    - A pessoa pode ajustar só para si, no próprio aparelho, e depois voltar à do grupo ou levar o ajuste para todos.
    - Com a música tocando, a mudança de um colega espera a pausa.
8. **Editor:** notas pelo teclado do computador ou pelo piano na tela, edição da nota selecionada, compassos, partes, cifras, letra, repetições, desfazer e refazer, ouvir a partir de um compasso.
    - **Figura maior consome as seguintes:** ao inserir ou aumentar uma figura, ela usa o espaço livre do compasso e, se faltar, consome as notas e pausas que vêm depois. Do que foi alcançado só em parte, a sobra vira pausa.
    - O que vem antes nunca é consumido, e a figura não passa do fim do compasso (nem da quiáltera em que está): nesse caso o app avisa e nada muda.
9. **IA:** o app tem as instruções prontas para copiar, usar com o PDF numa IA e colar a resposta de volta. Ao receber o JSON, aponta o que não entendeu e os compassos cuja soma não fecha.
10. Dá para importar (.json) e exportar a partitura. O backup inclui as partituras, mas não os áudios.
11. **No repertório**, a partitura toca dentro do palco: ← e → (e Page Up/Page Down) trocam de música; ↑ e ↓ rolam a partitura e, na ponta, trocam de música. Fora do repertório, ← e → andam pelos compassos.
12. **Treino:** um botão toca só a partitura e o metrônomo, sem o playback, num BPM próprio.
    - Começa em 70% do BPM alvo e sobe ou desce de 1 em 1 ou de 5 em 5, também durante a execução. O alvo é o andamento da gravação, se ela tem dois ou mais compassos marcados, ou o BPM da música.
    - O BPM do treino fica guardado no aparelho, por música, e nunca altera o BPM da música nem a sincronia.
    - Ao chegar no alvo, o app oferece tocar com o playback.
13. **Seleção no editor:** várias notas da mesma voz podem ser selecionadas, copiadas, recortadas, coladas, apagadas e alteradas de uma vez (atalhos abaixo). Colar escreve por cima e, se passar da barra, continua ligado no compasso seguinte. As cifras vão junto; o ritmo (trecho, virada, ataques) vai com os compassos inteiros. A letra não é copiada com as notas soltas.
14. **Gravação:** a pessoa escolhe um BPM só para gravar (começa em 60% do da música), ouve a contagem e toca pelo teclado do computador ou pelo piano da tela, segurando cada tecla pelo tempo da nota.
    - As notas saem com a figura do compasso (segurar um compasso inteiro dá semibreve em 4/4 e mínima pontuada em 6/8) e ligadas quando passam da barra.
    - Só são trocados os compassos do primeiro ao último com nota tocada, na voz escolhida. Desfazer volta tudo de uma vez.
    - A menor figura é escolhida antes (semínima, colcheia ou semicolcheia). Quiálteras não são reconhecidas.
15. **Escuta do instrumento:** a gravação também pode vir de um microfone, cabo ou interface, **uma nota por vez** (acordes não são reconhecidos).
    - A pessoa vê a nota ouvida e quanto ela está fora, escolhe a entrada de som e pode descontar o atraso de um fone Bluetooth.
    - **Afinação do instrumento:** segurando algumas notas, o app guarda o desvio de cada uma e desconta na gravação, mesmo acima de um quarto de tom. Se o nome sair errado, dá para corrigir.
    - O som é analisado no próprio aparelho: não é gravado nem enviado. A afinação fica só no aparelho.
    - No app para Linux, a escuta depende do suporte do WebKitGTK e pode não estar disponível; nesse caso o app avisa.
16. **Sons de arquivo:** a pessoa adiciona um SoundFont (.sf2 ou .sf3) e escolhe um som dele para cada parte, com busca em português e amostra ao tocar.
    - O arquivo fica **só no aparelho**. A escolha vai com a música e a conta lembra quais arquivos usa.
    - Num aparelho sem o arquivo, o app diz qual falta e toca com o som próprio mais parecido.
17. **Escrita para outro instrumento:** a pessoa escolhe para quem a folha é escrita (flauta, clarinete, trompete, trompa e saxofones). É diferente de transpor: a música continua soando no mesmo tom.
    - Notas, armadura e cifras vão para o tom que o instrumento lê, em clave de sol e na oitava que melhor cabe nele.
    - **Notas juntas:** a pessoa escolhe só a melodia (padrão, a nota mais aguda), só a segunda voz, uma pauta para cada músico ou o dueto na mesma pauta. Onde a melodia está sozinha, a segunda voz toca a mesma nota.
    - Cada voz mantém só as próprias ligaduras, e as duas usam a mesma oitava, para as folhas combinarem.
    - Na tela de tocar, a escolha fica guardada no aparelho e não altera a música.
18. **PDF:** gera a partitura em A4 para imprimir, sem internet, no tom escolhido. A pessoa escolhe o instrumento, a oitava, as partes e o que fazer com notas juntas. As marcações do acompanhamento (trecho, virada, ataques) não saem no papel.

### Atalhos do editor

| Atalho | O que faz |
|---|---|
| Shift+clique, Shift+← → | Seleciona do cursor até ali |
| Ctrl+clique | Põe ou tira uma nota da seleção |
| Ctrl+A · Esc | Seleciona a voz inteira · desfaz a seleção |
| Ctrl+C · Ctrl+X · Ctrl+V | Copia · recorta (deixa pausas) · cola |
| Del | Troca por pausa, sem tirar o resto do lugar; numa pausa, apaga |
| Backspace | Apaga e fecha o espaço |
| Ctrl+Z · Ctrl+Y · Ctrl+S | Desfaz · refaz · salva |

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
- Um membro que não é dono sincroniza a música e os outros recebem essa sincronia, sem poder editar o resto dela.
- App antigo que edita a música não apaga a partitura.
- Adicionar o mesmo SoundFont em outro aparelho traz de volta os sons escolhidos, sem escolher de novo.
- Edição simultânea da partitura em dois aparelhos gera cópia de conflito, sem perda.
