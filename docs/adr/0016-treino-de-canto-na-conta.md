# 0016 — Treino de canto sincronizado com a conta

**Status:** Aceita
**Data:** 2026-12-27

## Contexto

O treino do dia sai do histórico. Com o histórico preso a um aparelho, celular e computador montariam treinos diferentes. A checagem diária guarda dados de saúde.

## Decisão

- **Uma tabela, `trainings`**, com quatro tipos de registro: perfil, sessão, medida ou teste e dia de escuta. O conteúdo é JSON. O perfil usa o id da conta, para dois aparelhos não criarem dois.
- **Só a própria pessoa recebe.** O treino vai no escopo "me" do pull, nunca no de um grupo, e a recusa de uma gravação não devolve o registro alheio.
- **Conflito se resolve no aparelho.** O servidor devolve a versão dele sem gravar. O aparelho junta as duas e reenvia: tentativas se somam, dor registrada só some se a pessoa desfizer o toque, e o perfil é juntado campo a campo.
- **O treino de escuta guarda acontecimentos, não o nível.** Cada resposta entra no registro do dia, e o nível sai do histórico. Dois aparelhos se somam sem conflito.
- **O perfil guarda também** o instrumento, o que a pessoa marcou em "Está difícil?" (só o problema e o dia, por 30 dias) e as dicas que não ajudaram. A frase mostrada fica na tentativa, para a próxima não repetir. A melodia surpresa entra como tentativa que não conta para firmar exercício.
- **Apagar esvazia o conteúdo** no servidor; fica só a marca de exclusão. A cópia de idempotência também não guarda o conteúdo.
- **O tom de casa vai para o grupo só se a pessoa escolher aquele grupo** em Dupla (`group_members.home_tone`). Só ela muda o próprio tom.
- **As gravações continuam só no aparelho** (ADR 0015).
- **Lembrete diário** com notificação agendada no Android. No navegador, só com o app aberto: não há servidor de push.

## Consequências

- A migração `0008` precisa ser aplicada antes de publicar esta versão.
- Quem treinava só no aparelho tem o histórico enviado para a conta na primeira abertura.
- O ajuste do lembrete é de cada aparelho.
