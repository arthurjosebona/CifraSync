# Checklist do dia do evento (missa, show, ensaio)

O que os testes automáticos não conseguem verificar: os **seus** aparelhos, a **sua** rede e o
**seu** pedal. Imprima ou deixe aberto no celular.

## Na véspera (em casa, com internet)

- [ ] Todos os músicos **atualizaram o app** (web: aceitar o aviso de nova versão; Android:
      Obtainium; desktop: atualização automática) e abriram uma vez depois de atualizar.
- [ ] Todos **entraram na conta** em casa — não deixe o login para a igreja (o servidor limita
      30 logins por minuto por rede; toda a equipe no mesmo Wi-Fi conta como uma só).
- [ ] O repertório está completo: todas as músicas, na ordem, com os momentos da missa
      (Entrada, Ato penitencial, Glória, Salmo, Aclamação, Ofertório, Santo, Cordeiro,
      Comunhão, Final) e o tom de cada uma conferido.
- [ ] Repertório **compartilhado no grupo** e cada músico vê a mesma lista (abra a tela do
      grupo e espere o indicador de sincronização ficar verde).
- [ ] Em cada aparelho: **ligar o modo avião e abrir o app do zero** (fechar e abrir de novo).
      Abrir o repertório e tocar a primeira e a última música. Se algo não abrir offline,
      abra com internet de novo e repita.
- [ ] Testar o **pedal** em cada aparelho que vai usá-lo: avançar e voltar páginas, e passar
      da última página de uma música para a próxima.
- [ ] Conferir **tamanho da fonte e tema** no ambiente: se a igreja for clara, teste o tema
      claro; se houver pouca luz, o escuro.
- [ ] Aparelhos **carregados** e carregador/cabo levado. Desligar a economia de bateria (ela
      pode apagar a tela mesmo com o palco aberto).
- [ ] Rodar `pnpm test:tudo` se houve mudança no código desde o último uso.

## No local, antes de começar

- [ ] Abrir o repertório no **modo palco** em todos os aparelhos e deixar na primeira música.
- [ ] Conferir que a **tela não apaga** depois de 2 minutos parado no palco.
- [ ] Brilho da tela no máximo; notificações silenciadas (modo "Não perturbe").
- [ ] Se houver mudança de última hora: o líder altera, e cada músico confere no próprio
      aparelho. Sem internet, cada um altera no próprio aparelho — sincroniza depois.

## Se algo der errado durante a celebração

| Problema | O que fazer |
|---|---|
| Tela travou ou ficou em branco | Esc / voltar, abrir o repertório de novo — tudo está salvo no aparelho |
| Pedal parou de responder | Toque na tela para dar foco à página; reconecte o Bluetooth do pedal |
| Página pulou duas vezes | Toque na metade esquerda da tela (ou pedal de voltar) |
| Tom errado | Segure o dedo na tela por 3 s → menu do tom → "Só agora" (não altera a música salva) |
| Música não aparece no repertório de um músico | Use o aparelho de outro músico ou o do líder; depois da missa, sincronize com internet |
| Indicador de sync vermelho | Ignore durante a celebração: o palco não depende da internet |

## Depois

- [ ] Com internet, abrir o app em todos os aparelhos para sincronizar as anotações feitas.
- [ ] Anotar qualquer falha (aparelho, sistema, o que aconteceu) e abrir uma issue no
      repositório — vira um teste de regressão.
