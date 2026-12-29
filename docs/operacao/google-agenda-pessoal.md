# Google Agenda de cada um — ligar na Imova

Escrito em 29/12/2026. Cada pessoa da equipe liga a **própria conta Google** na Agenda do CRM, e as
visitas e reuniões da Imova passam a aparecer no Google Agenda dela. É só da Imova: na KOMUNE nada muda.

**Situação:** pronto e testado no computador, com um Google de mentira. Falta a Parte 1, que só o dono da
conta do Google Cloud faz, e publicar.

## Como a pessoa usa

1. **Agenda → botão de ajustes → Seu Google Agenda → Conectar Google Agenda.**
2. Escolher a conta e **deixar a caixa da permissão marcada**.
3. Em até um minuto, a agenda **Imova** aparece no Google dela, com o que já está marcado.

No iPhone, o app abre o Google no Safari. Ao terminar, é só voltar para o app.

## O que chega no Google

| Vai | Não vai |
| --- | --- |
| Visita, com nome do cliente, hora, imóvel e endereço | Telefone e e-mail do cliente |
| Visita sem hora combinada, como dia inteiro | Reunião ainda "a marcar" |
| Reunião, com o link ou o lugar | Ligações e outras tarefas |
| Quem atende e o link para abrir no CRM | O que já tinha passado quando a pessoa ligou |

- **De quem:** de toda a equipe. A pessoa pode trocar para "Só as minhas" no mesmo cartão.
- **Aviso:** o compromisso da própria pessoa ocupa a agenda dela e avisa 1 hora antes. O dos outros
  aparece como livre e não avisa.
- **Mudou no CRM, muda no Google** em até um minuto: hora, endereço, cancelamento e exclusão.
- **O contrário não acontece.** O que a pessoa mudar no Google não volta para o CRM.
- **O cliente não recebe nada:** nenhum evento tem convidado.
- **O CRM não vê os outros compromissos da pessoa.** A permissão pedida só alcança a agenda que ele criou.
- **Quem sai da equipe** (perfil desativado) perde os eventos da Imova, e o CRM esquece a chave.

É diferente do espelho **"Ocupado — CRM Imova"** ([calendly.md](calendly.md)), que é uma agenda da empresa,
sem nome de cliente, e existe para o Calendly não oferecer horário tomado. Um não depende do outro.

## Parte 1 — No Google Cloud (15 minutos, uma vez só)

No <https://console.cloud.google.com>, no projeto **Imova CRM** (o do login com Google):

1. **Biblioteca de APIs:** ativar a **Google Calendar API**.
2. **Google Auth Platform → Acesso a dados:** adicionar o escopo
   `https://www.googleapis.com/auth/calendar.app.created`. A tela mostra em qual grupo ele cai (não
   confidencial, confidencial ou restrito).
3. **Público-alvo:** o tipo tem de ser **Externo** e o status, **Em produção**. Em "Testando", o Google
   derruba a ligação de cada pessoa **a cada 7 dias**.
4. **Clientes → Criar cliente**, tipo **Aplicativo da Web**, nome "Google Agenda do CRM". Um cliente
   separado não mexe no login. Em **URIs de redirecionamento autorizados**, exatamente:

   ```
   https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/google-agenda
   ```

5. Guardar o **ID** e a **chave secreta** no Supabase, projeto `imova-crm`, em **Edge Functions →
   Secrets**, com estes nomes. Nunca por mensagem nem no código:

   ```
   GOOGLE_AGENDA_CLIENT_ID
   GOOGLE_AGENDA_CLIENT_SECRET
   ```

Se o Google mostrar **"O Google não verificou este app"** ao conectar, é porque ele classificou o escopo
como confidencial. A equipe pode seguir por *Avançado → Acessar*. Para tirar o aviso, é preciso pedir a
verificação na mesma tela do passo 3.

## Parte 2 — Publicar (só na Imova, nesta ordem)

1. **Banco:** `20261230100000_a_agenda_no_google_de_cada_um.sql`. Depois, conferir que
   `app_settings['google.agenda'].funcao_url` é `https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1`
   (a migração copia do direct do Instagram).
2. **Funções:** `google-agenda` e `google-agenda-rotina`.
3. **Site** da Imova. Sem as chaves da Parte 1, o botão responde "ainda não foi liberado" e nada mais muda.
4. **Conferir com uma conta de verdade:** conectar, ver a agenda Imova, mudar a hora de uma visita de teste
   e desconectar.

Os robôs (WhatsApp, IA) não são publicados: nada mudou neles.

## Quando algo dá errado

| O que aparece | O que é | O que fazer |
| --- | --- | --- |
| "O Google não aceita mais o acesso" | A pessoa tirou a permissão, trocou a senha, ou o app está em "Testando" | Conectar de novo. Se for toda semana, passo 3 da Parte 1 |
| "A agenda Imova foi apagada no seu Google" | Ela apagou a agenda | Conectar de novo cria outra |
| "O Google está recusando a cópia" | Três recusas seguidas | O CRM tenta sozinho, com espera de até 1 hora. Se durar, ver o registro da função `google-agenda-rotina` no Supabase |
| "Faltou marcar a permissão" | A caixa ficou desmarcada na tela do Google | Conectar de novo e marcar |
| `redirect_uri_mismatch` na tela do Google | O endereço do passo 4 está diferente | Corrigir letra por letra |

## Por baixo

- **Banco:** `app.google_agendas` (uma linha por pessoa; a chave fica no Vault) e `app.google_agenda_itens`
  (o que já foi copiado). `app.google_agenda_desejado(pessoa)` diz o que deve estar lá, com a mesma régua da
  tela da Agenda. `app.google_agenda_rotina`, a cada minuto, compara e só chama a função se houver diferença.
- **Funções:** `google-agenda` (conectar, volta do Google, desconectar) e `google-agenda-rotina` (copia).
- **Testar no computador:** `supabase/functions/_dubles/google-duble.mjs` finge ser o Google; as variáveis
  `GOOGLE_AGENDA_*_URL` do `.env.example` apontam para ele.
- **Testes:** pgTAP `305`, `google-agenda.test.ts` em `supabase/functions/_compartilhado` e em
  `apps/web/src/components/agenda`.
- **Desfazer:** no cabeçalho da migração.
