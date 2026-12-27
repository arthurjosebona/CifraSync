# 0017 — O app do Android atualiza as próprias telas

**Status:** Aceita
**Data:** 2026-12-27

## Contexto

Cada versão exigia baixar um APK e, sem chave de assinatura fixa, desinstalar o app, o que apaga gravações, playbacks e sons guardados só no aparelho. Quase toda versão muda só as telas (a SPA), não a parte nativa.

## Decisão

- **As telas chegam sem APK.** O app baixa o pacote da release do GitHub, confere o SHA-256 e passa a usá-lo ao reabrir, com `@capawesome/capacitor-live-update` (MIT, sem o serviço pago). A origem continua `https://localhost`, então o banco local e as preferências não mudam.
- **Só para a mesma parte nativa.** O nome do pacote leva um código calculado do projeto Android, da configuração e das versões dos plugins; o APK leva o mesmo código no nome da versão. Se forem diferentes, o app oferece o APK. Ninguém precisa decidir isso a cada versão.
- **Telas que não abrem são desfeitas.** Sem a confirmação em 15 s, voltam as do APK, e aquela versão não é baixada de novo.
- **Chave de assinatura fixa**, criada uma vez por `pnpm chave:android`, para o APK instalar por cima.
- **Teste num emulador** (`android-atualizacao.yml`) que atualiza das três formas e confere os dados.

## Consequências

- Quem tem um APK antigo, sem a chave, desinstala uma última vez.
- Perder a chave volta a obrigar a desinstalar: ela precisa de cópia fora do computador.
- O pacote não tem assinatura própria: quem controla as releases do repositório controla o app, como já era com o APK.
- Num APK novo, o Play Protect ainda pode pedir confirmação.
