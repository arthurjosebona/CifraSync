# 0025 — Canto

- **Data:** 2026-12-26
- **Etapa SDD:** SPEC e implementação local, sem publicar
- **Feature:** [05-canto](../specs/05-canto/SPEC.md)

## Prompt

> Quero uma área de **Canto** no CifraSync, separada do editor de partitura, para dois cantores iniciantes treinarem afinação e duas vozes, cada um na sua casa. A escuta que já existe acerta nota e oitava com voz: reaproveite `pitch.ts`, `microphone.ts`, `ScorePlayer` e a linha do tempo da partitura. Não mude a escuta de instrumento, a gravação que escreve na pauta nem o formato da partitura.
>
> **Preparar**
> - Entrar pelo menu ou por um botão "Cantar" na partitura.
> - Escolher o trecho (do compasso X ao Y), com repetição em laço, BPM e tom, inclusive oitavas inteiras.
> - Escolher a linha que vou cantar. Muitas partituras têm as duas vozes como acorde na mesma pauta: deixe escolher **nota de cima** ou **nota de baixo**, além de parte e voz. A linha que sobra é a "outra voz".
> - Guardar a nota mais grave e a mais aguda confortáveis de quem canta e sugerir o tom em que o trecho cabe.
>
> **Modo 1: acertar a nota**
> - O app toca a nota, eu canto. Ele mostra a nota pedida, a cantada e o desvio em cents, com indicação grande de **suba**, **desça** ou **afinado**.
> - Nota certa em outra oitava aparece como "outra oitava", não como erro comum.
> - Avança quando a nota fica afinada por um tempo ajustável (padrão: 2 s). Serve para notas soltas ou para as notas do trecho, uma a uma.
>
> **Modo 2: cantar o trecho**
> - Contagem, cursor e volumes separados para a minha linha, a outra voz, o acompanhamento e o metrônomo.
> - Mostrar a linha cantada sobre as notas, ao vivo. Ter a opção **"sem ver"**, que só mostra o resultado no fim.
> - Resultado por nota: afinada, baixa, alta, outra nota, outra oitava, não cantada ou **"foi para a outra voz"**. No fim, a porcentagem de notas afinadas, a tendência (baixo ou alto) e um botão para repetir só os compassos com erro.
>
> **Regras da avaliação**
> - Usar a altura medida, sem a "Afinar com o instrumento" e sem arredondar para a nota mais próxima.
> - Tolerância padrão de ±50 cents, com opção de ±30. Comparar pela mediana da nota, ignorando o ataque, para vibrato, deslize e consoante não virarem erro.
> - Descontar os atrasos de entrada e saída. Avisar para usar fone, porque o som do app não pode entrar no microfone.
>
> **Gravar**
> - Cada tentativa guarda o áudio só da minha voz e o resultado. Dá para ouvir sozinha ou junto com a outra voz e o acompanhamento, com volumes separados e no tempo certo.
> - Exportar a gravação para enviar ao parceiro e **importar a dele como guia**, alinhada ao mesmo trecho, tom e BPM, para eu cantar a segunda voz por cima.
> - Gravações ficam só no aparelho, nunca na sincronização. Mostrar o espaço usado e permitir apagar. Gravar nunca altera a partitura.
> - Histórico simples por trecho e por linha: data, tom, BPM e porcentagem.
>
> **Limites:** uma pessoa por microfone; sem nota geral de "qualidade da voz". Deve funcionar sem internet, no navegador do celular e do computador e no app Android.
>
> quando finalizar essa feature ainda não faça deploy, vou mandar mais pequenas features ou fix para lançar a versão

## Resultado

- Área de Canto no menu e botão "Cantar" na partitura, com as abas Preparar, Nota, Cantar e Gravações.
- Avaliação por nota, gravação da voz e troca de gravações entre parceiros ([ADR 0015](../adr/0015-canto-e-gravacoes-de-voz.md)).
- Só no computador local: a publicação espera os próximos ajustes.
