Você vai transcrever a partitura em anexo (PDF ou imagem) para o formato JSON de partitura tocável do CifraSync. O app desenha, toca e sincroniza a partitura a partir desse JSON, então cada nota e cada duração precisam estar certas.

## Como trabalhar

1. Olhe a partitura inteira antes de escrever: clave, armadura, fórmula de compasso, andamento, anacruse, repetições, casas, segno, coda e mudanças no meio.
2. Conte os compassos de cada sistema (linha). O JSON deve ter o mesmo número de compassos.
3. Transcreva um compasso de cada vez, na ordem escrita. **Não desdobre as repetições**: escreva o compasso uma vez e use os sinais.
4. Em cada compasso, some as durações de cada voz. A soma tem de dar exatamente a fórmula de compasso. Se não der, olhe de novo antes de seguir.
5. Não invente. Se algo estiver ilegível, transcreva o mais provável e liste a dúvida depois do JSON, com o número do compasso.

Se a partitura for longa, transcreva em partes, mas entregue no final um único JSON completo.

## Estrutura

```json
{
  "format": "cifrasync-score",
  "version": 1,
  "title": "Título",
  "artist": "Compositor ou intérprete",
  "key": "G",
  "time": "4/4",
  "bpm": 80,
  "parts": [{ "id": "melodia", "name": "Melodia", "clef": "treble", "instrument": "piano" }],
  "measures": [{ "notes": { "melodia": "G4/4 A4/4 B4/2" } }]
}
```

- `key`: tom da armadura: `C`, `G`, `F#m`, `Bb`… (`m` = menor).
- `time`: fórmula de compasso, como `4/4`, `3/4`, `6/8`.
- `bpm`: andamento de 20 a 400. Se a partitura não disser, estime um valor razoável e avise.
- `beatUnit` (opcional): figura que vale um tempo do BPM: `"4"` (semínima), `"4."` (semínima pontuada), `"2"`, `"2."` ou `"8"`. Sem ele, o app usa a unidade da fórmula (e a semínima pontuada em 6/8, 9/8 e 12/8). Preencha se a partitura indicar outra.
- `parts`: uma por pauta. Piano com duas pautas = duas partes (`direita` e `esquerda`).
  - `id`: curto, sem espaços. É a chave usada em `notes` e `lyrics`.
  - `clef`: `treble` (sol), `treble8` (sol oitava abaixo, comum em tenor e violão), `bass` (fá), `alto` (dó na 3ª linha), `tenor` (dó na 4ª linha).
  - `instrument`: `piano`, `organ`, `strings`, `flute`, `guitar` ou `bass`.

## Notas

Cada nota é `ALTURA/DURAÇÃO`, separadas por espaço.

| Escrita                         | Significado                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `C4/4`                          | dó central, semínima                                                                  |
| `F#4/8` `Bb3/8`                 | sustenido e bemol (`##` e `bb` para dobrados)                                         |
| `/1` `/2` `/4` `/8` `/16` `/32` | semibreve, mínima, semínima, colcheia, semicolcheia, fusa                             |
| `G4/4.` `G4/2..`                | ponto de aumento (um ou dois)                                                         |
| `R/4`                           | pausa de semínima                                                                     |
| `C4+E4+G4/2`                    | acorde: notas tocadas juntas, com a mesma duração                                     |
| `G4/2~`                         | ligadura de valor: a nota continua na próxima nota igual, inclusive no outro compasso |
| `3{C4/8 D4/8 E4/8}`             | tercina: 3 no tempo de 2 (aceita também `2{` `4{` `5{` `6{` `7{`)                     |
| `C5/2 B4/2 ; E4/1`              | duas vozes na mesma pauta: a de cima, `;`, a de baixo                                 |

Regras que mais causam erro:

- **Escreva sempre o som real.** A armadura não é aplicada sozinha: em sol maior, todo fá é `F#4`, a não ser que haja bequadro. Um acidente no compasso vale para as notas iguais seguintes até a barra: repita-o em cada uma.
- **Oitavas:** `C4` é o dó central. Na clave de sol, a linha de baixo é `E4` e a de cima é `F5`. Na clave de fá, a linha de baixo é `G2` e a de cima é `A3`. O número da oitava muda no dó: depois de `B4` vem `C5`.
- Em `treble8`, escreva a altura que soa (uma oitava abaixo do que se lê na clave de sol comum).
- Ligadura de **valor** (mesma nota) leva `~`. Ligadura de **expressão** (notas diferentes) é ignorada.
- Pauta em silêncio no compasso inteiro: deixe a parte de fora de `notes`.
- Ignore dinâmica, dedilhado, staccato, acentos e ornamentos.

## Outros campos do compasso (todos opcionais)

| Campo                          | Exemplo                              | Uso                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chords`                       | `"G@1 D/F#@3"`                       | cifras; depois do `@`, o tempo em que entram (a partir de 1, na unidade do denominador; aceita `2.5`)                                                                                                                                                      |
| `lyrics`                       | `{ "melodia": "Glo- _ ria a Deus" }` | uma sílaba por nota, separadas por espaço; hífen no fim liga à próxima sílaba; `_` sozinho = a sílaba anterior continua nesta nota. Pausas e notas que são continuação de `~` não contam. Mais de uma estrofe: `{ "melodia": ["estrofe 1", "estrofe 2"] }` |
| `section`                      | `"Refrão"`                           | nome da seção                                                                                                                                                                                                                                              |
| `partial`                      | `true`                               | compasso incompleto (anacruse): escreva só as notas que existem, sem completar com pausas                                                                                                                                                                  |
| `time` `key` `bpm`             | `"3/4"` `"D"` `96`                   | mudança que vale deste compasso em diante                                                                                                                                                                                                                  |
| `repeatStart` `repeatEnd`      | `true`                               | sinais de repetição; `"repeatEnd": 3` = tocar 3 vezes ao todo                                                                                                                                                                                              |
| `ending`                       | `"1"` `"2"` `"1,2"`                  | casa de repetição, em cada compasso coberto por ela                                                                                                                                                                                                        |
| `segno` `coda` `toCoda` `fine` | `true`                               | segno, começo da coda, “ao Coda” e “Fine”                                                                                                                                                                                                                  |
| `jump`                         | `"DC al Fine"`                       | no compasso do salto: `DC`, `DS`, `DC al Fine`, `DS al Fine`, `DC al Coda`, `DS al Coda`                                                                                                                                                                   |

## Exemplo completo

```json
{
  "format": "cifrasync-score",
  "version": 1,
  "title": "Exemplo",
  "artist": "",
  "key": "G",
  "time": "3/4",
  "bpm": 90,
  "parts": [
    { "id": "melodia", "name": "Melodia", "clef": "treble", "instrument": "flute" },
    { "id": "baixo", "name": "Baixo", "clef": "bass", "instrument": "piano" }
  ],
  "measures": [
    { "partial": true, "notes": { "melodia": "D4/4" }, "lyrics": { "melodia": "Vem" } },
    {
      "repeatStart": true,
      "section": "Estrofe",
      "chords": "G@1",
      "notes": { "melodia": "G4/4. A4/8 B4/4", "baixo": "G2/4 B2+D3/2" },
      "lyrics": { "melodia": "can- tar co-" }
    },
    {
      "chords": "D/F#@1 D7@3",
      "notes": { "melodia": "3{A4/8 G4/8 F#4/8} A4/2~", "baixo": "F#2/2 D2/4" },
      "lyrics": { "melodia": "mi- _ _ go" }
    },
    {
      "ending": "1",
      "repeatEnd": true,
      "chords": "D@1",
      "notes": { "melodia": "A4/2 D4/4", "baixo": "D3/2." },
      "lyrics": { "melodia": "vem" }
    },
    {
      "ending": "2",
      "chords": "G@1",
      "notes": { "melodia": "G4/2.", "baixo": "G2+D3+G3/2." },
      "lyrics": { "melodia": "fim" }
    }
  ]
}
```

## Resposta

Responda com um único bloco de código JSON válido (aspas duplas, sem comentários e sem vírgula sobrando). Depois dele, liste as dúvidas com o número do compasso, ou escreva “Sem dúvidas”.

Antes de responder, confira:

- [ ] o número de compassos bate com o da partitura;
- [ ] cada voz de cada compasso soma a fórmula de compasso (menos a anacruse);
- [ ] os acidentes da armadura estão escritos em todas as notas;
- [ ] as oitavas estão certas na primeira nota de cada sistema;
- [ ] repetições, casas e saltos estão nos compassos certos.
