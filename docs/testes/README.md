# Rotina de testes

Objetivo: o app não pode falhar **no dia de uso** (uma missa, um show). Por isso a rotina
testa, além do funcionamento normal, o que costuma dar errado no local: sem internet, rede
oscilando, vários músicos sincronizando juntos, mudança de última hora e pedal pressionado
sem parar.

## Como rodar

| Comando | O que roda | Tempo aprox. |
|---|---|---|
| `pnpm test:tudo` | Tudo abaixo, em sequência, com resumo no fim | 5–10 min |
| `pnpm test:tudo --rapido` | Sem navegador e sem carga — antes de cada commit | 1–2 min |
| `pnpm test` | Unitários, propriedades, integração, segurança e simulação da missa | ~1 min |
| `pnpm test:e2e` | Funcionais no navegador (Chromium e WebKit) | 3–5 min |
| `pnpm test:carga` | Carga com servidor HTTP real | ~1 min |

Na primeira vez: `pnpm install` e `pnpm --filter @cifrasync/web exec playwright install chromium webkit`.

### Variáveis úteis

- `FUZZ_SEED`, `FUZZ_RUNS` — semente e quantidade do fuzz de cifras (padrão: 300 cifras).
  Para um teste pesado: `FUZZ_RUNS=5000 pnpm --filter @cifrasync/core test`.
- `CARGA_MUSICOS` (30), `CARGA_APARELHOS` (2), `CARGA_SEGUNDOS` (20), `CARGA_PICO` (200),
  `CARGA_P95_MS` (1000), `CARGA_PICO_MS` (20000).
- `DATABASE_URL` — roda a carga contra um Postgres real em vez do PGlite.
- `CARGA_URL` — roda a carga contra um servidor já no ar (**só ambiente de testes**; o script
  recusa a URL de produção).

## O que cada tipo de teste cobre

| Tipo | Onde | O que garante |
|---|---|---|
| **Unitários** | `packages/*/src/*.test.ts`, `apps/web/src/lib/*.test.ts` | Leitura de cifra, acordes, transposição, capo, formatação, banco local |
| **Propriedades / fuzz** | `packages/core/src/robustez.test.ts`, `apps/web/src/lib/paginate.robustez.test.ts` | Qualquer texto colado abre sem erro; gravar/ler é estável; transpor e voltar não altera nada; a paginação nunca perde, repete ou embaralha linhas |
| **Regressão** | blocos "regressões" nos testes + todo o conjunto no CI | Bugs já corrigidos não voltam (ver abaixo) |
| **Resiliência do sync** | `packages/sync/src/engine.test.ts` | Queda de rede no envio e no recebimento, servidor com erro, sessão expirada, gatilhos simultâneos, edição durante o envio, resposta incompleta |
| **Integração** | `apps/web/server/*.test.ts` | API real (Hono + Better Auth + PGlite) com os motores de sync de vários aparelhos |
| **Simulação da missa** | `apps/web/server/missa.test.ts` | Líder + músicos + 5 aparelhos: preparo na semana, igreja sem internet, mudança de última hora offline, convergência, resposta perdida, celular novo no dia, biblioteca de 1200 músicas, cifra de 100 mil caracteres |
| **Segurança** | `apps/web/server/seguranca.test.ts`, `groups.test.ts`, `admin.test.ts` | CORS, cabeçalhos, tokens adulterados, validação de entrada, limites de tamanho, isolamento entre usuários, permissões de grupo, limite de tentativas de login |
| **Funcionais (e2e)** | `apps/web/e2e/*.spec.ts` | Palco (paginação, toque, teclado, transposição, modo híbrido), ensaio geral da missa com o pedal, pedal "nervoso", celular deitado, tela sempre acesa |
| **Offline (PWA)** | `apps/web/e2e/offline.spec.ts` | Depois do primeiro acesso, o app abre, navega, toca e salva edições com a rede desligada, inclusive recarregando |
| **Carga** | `apps/web/load/carga.ts` | 60 aparelhos abrindo juntos, sincronizando a cada ~1 s (15–60× o ritmo real), pico de 200 pedidos simultâneos, e todos terminam com o mesmo repertório |

## Bugs encontrados por esta rotina (já corrigidos e com teste de regressão)

1. **Laço infinito no sync** (`packages/sync/src/engine.ts`): se o servidor respondesse sem o
   resultado de alguma mutação, o aparelho reenviava o mesmo lote para sempre e a edição
   ficava presa como "em envio". Agora a mutação volta para a fila e o ciclo para com erro.
2. **Acorde andando depois de emoji** (`packages/core/src/song.ts`): com emoji na letra
   (comum em cifras copiadas do WhatsApp), cada gravação via `serializeSong` deslocava os
   acordes seguintes uma coluna para a direita.
3. **Lote grande demais virava "Erro interno" (500)** (`apps/web/server/app.ts`): o limite de
   4 MB devolvia 500 em vez de 413, e o erro esperado era registrado como falha do servidor.

## Riscos conhecidos (não são bugs, mas vale saber)

- **Limite de login por IP**: `/api/auth/*` aceita 30 pedidos por minuto por IP. Numa igreja,
  todos os aparelhos no mesmo Wi-Fi saem pelo mesmo IP — se a equipe inteira entrar na conta
  no mesmo minuto, alguns verão "Muitas requisições". **Faça o login em casa, na véspera.**
  A sincronização não tem esse limite.
- **Cursor de sync com escritas simultâneas**: o cursor usa uma sequência do Postgres; em
  tese, duas gravações concorrentes podem ser confirmadas fora de ordem e um aparelho pular
  uma delas até a próxima mudança no mesmo registro. O PGlite (uma conexão) não reproduz
  isso; só um teste de carga com `DATABASE_URL` apontando para um Postgres real poderia.
- **Dois cabeçalhos seguidos** (ex.: `[Final]` e logo `[Refrão]`): o primeiro pode ficar no
  pé da página do palco.
- **Esc no Safari**: com o palco em tela cheia, o primeiro Esc só sai da tela cheia (o
  Safari não repassa a tecla à página) e o segundo sai do palco. No Chrome, no Android e
  nos apps desktop um Esc basta. O pedal não usa Esc, então não afeta a celebração.
- O teste de carga local usa PGlite (uma consulta por vez); o pico mede o pior caso. Para
  números de produção, rode com `DATABASE_URL` de um banco de testes na Neon.

## Antes do evento

Os testes automáticos não substituem o teste com os aparelhos reais. Use o
[checklist do dia do evento](checklist-dia-do-evento.md).
