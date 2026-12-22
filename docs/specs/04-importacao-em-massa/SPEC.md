# SPEC — Importação em massa

**Origem:** [prompt 0014](../../prompts/0014-importacao-em-massa.md) · amplia o RF-13

## Objetivo

Trazer uma biblioteca inteira (músicas e repertórios) de uma vez, sem cadastrar música por música.

## Requisitos

1. O botão **Importar** da biblioteca abre uma tela que aceita vários arquivos (`.txt`, `.cho`, `.json`) ou texto colado.
2. Um único texto pode ter várias músicas e repertórios, no formato abaixo.
3. Antes de gravar, a pessoa confere o que vai entrar e os avisos: música do repertório não encontrada, campo não entendido, nome repetido.
4. O que já existe na biblioteca (mesmo título e artista) não é repetido; repertório com nome já existente também não. Importar duas vezes o mesmo arquivo não muda nada.
5. A gravação é tudo ou nada, funciona offline e entra na sincronização normal.
6. Um arquivo com uma música só continua abrindo direto a música.

## Formato

```text
=== Nome da música
Artista: Nome do artista
Tom: G
Estilo: Pop
Capotraste: 2
BPM: 80

G              D
Primeira linha da letra

=== Repertório: Show de sábado
Data: 20/02/2027
1. Nome da música
2. Outra música | Nome do artista | Bm
[Intervalo]
```

- O texto só é tratado como lote se a primeira linha com conteúdo for `=== …`.
- Os campos são opcionais. As marcações da cifra são as mesmas do editor (`{refrao:1}` etc.).
- No repertório, o tom vale só para aquele item. Os nomes são comparados sem diferenciar acentos, maiúsculas e pontuação.

## Tarefas

Branch: `feature/importacao-em-massa`.

- [x] **M1** — Leitor do formato no `core`, com testes.
- [x] **M2** — Plano de importação (repetidas, repertórios, avisos) e gravação numa transação, com testes.
- [x] **M3** — Escolha de vários arquivos na web, no desktop e no Android.
- [x] **M4** — Tela de importação com conferência; testes e2e.
- [ ] **M5** 👤 — Importar uma biblioteca real e conferir no Android e no desktop.
