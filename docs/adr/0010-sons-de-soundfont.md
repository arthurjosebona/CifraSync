# 0010 — Sons de arquivos SoundFont, guardados só no aparelho

**Status:** Proposta
**Data:** 2026-12-23
**Origem:** docs/prompts/0019-sons-soundfont.md

## Contexto

O som sintetizado do app ([ADR 0009](0009-partitura-json-e-vexflow.md)) serve de guia, mas não lembra um instrumento real. A pessoa quer guitarra, sopros, cordas e acordeon, e trocar de computador sem refazer as escolhas. Pacotes de som têm dezenas de MB e não cabem no banco gratuito.

## Decisão

- **Formato SoundFont** (`.sf2` e `.sf3`), escolhido e adicionado pela pessoa. O app não distribui nenhum.
- **O arquivo fica no IndexedDB do aparelho**, identificado pelo SHA-256 do conteúdo. Ele continua lá depois de sair da conta.
- **Vai para a nuvem só a referência:** cada parte da partitura guarda `sound` (arquivo, nome, preset) e as configurações da conta guardam a lista de arquivos usados.
- **`instrument` continua existindo como reserva:** sem o arquivo, a parte toca com o som do app mais parecido.
- **spessasynth** (Apache 2.0) lê o arquivo e toca num AudioWorklet, carregado só quando alguma parte usa um arquivo.
- **Só os sons usados vão para o player:** o app extrai cada um do arquivo antes de tocar, para poupar memória no celular.

## Consequências

- Em cada aparelho é preciso adicionar o arquivo uma vez; o app avisa qual falta.
- Uma versão antiga do app toca com o som de reserva e, se salvar a partitura, perde a escolha do arquivo.
- O cache offline da web cresce cerca de 1,6 MB, das bibliotecas de som.
- As notas agendadas no worklet não podem ser canceladas. Por isso cada parte tem dois canais que se revezam ao pausar ou mudar de compasso.

## Alternativas consideradas

- **Mais sons sintetizados:** leves, mas ainda artificiais.
- **Embutir um pacote no app:** aumenta todos os downloads e traz a questão da licença das gravações.
- **Arquivo na nuvem:** não cabe no plano gratuito.
