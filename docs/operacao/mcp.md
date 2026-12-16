# O Tríade dentro do Claude (MCP)

O conector MCP deixa o Claude trabalhar no CRM a partir de uma conversa, no claude.ai (navegador), no app do Claude (computador e celular) e no Claude Code. Dá para pedir, por exemplo, "quais leads de ontem ainda não foram respondidos?", "resume a conversa com o Buffet Sabor Potiguar", "move o negócio da Maria para Reunião marcada amanhã às 10h" ou "manda para ela o modelo de follow-up".

Ele usa a **API do CRM** (`docs/operacao/api-externa.md`). Por isso, tudo o que vale para a API vale aqui: as permissões, o limite de 120 chamadas por minuto, o "em nome de quem" e as travas de envio do WhatsApp.

Há dois jeitos de entrar:

- **Pelo login (o jeito de cada pessoa, desde 16/12/2026).** A pessoa só cola o endereço no Claude e clica em **Conectar**. O Claude abre o Tríade, ela entra com a conta de sempre, escolhe o que o Claude pode e permite. Tudo o que o Claude fizer fica no nome dela. Ver §0.
- **Com a chave da API** (§1 a §3): uma chave `trd_…` colada no conector. Serve para quem precisa de uma conta só para todos (Team/Enterprise) ou para automação.

| Empresa | Endereço do conector |
| --- | --- |
| Imova | `https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/mcp` |
| KOMUNE | `https://toqdjcajyrowutunczhr.supabase.co/functions/v1/mcp` |

Cada empresa tem o seu endereço e as suas chaves. Para usar as duas, adicione dois conectores ("Tríade Imova" e "Tríade KOMUNE").

---

## 0. Entrar pelo login (cada pessoa com o próprio nome)

**Quem pode:** admin e gestor. O SDR vê a tela, mas só pode recusar: o Claude entregaria o telefone inteiro, que a conta dele vê mascarado.

1. No Claude, abra **Personalizar → Conectores** ([claude.ai/customize/connectors](https://claude.ai/customize/connectors)) → **Adicionar → Adicionar conector personalizado**.
2. **URL**: o endereço da empresa, da tabela acima (também em **Ajustes → Integrações → Claude**, com o botão de copiar). **Nome**: "Tríade Imova" ou "Tríade KOMUNE". Não preencha chave nem cabeçalho.
3. Clique em **Adicionar** e depois em **Conectar**. Abre a página do Tríade:
   - sem estar logada, a pessoa entra com o Google, como sempre, e volta sozinha para a pergunta;
   - a tela diz **quem está entrando**, **para onde volta** (claude.ai ou "este computador", no Claude Code) e **o que o Claude pode fazer**. Tudo vem marcado, **menos "Mandar WhatsApp"**: marque só se for mandar mensagem pelo Claude;
   - **Permitir** → volta ao Claude, já conectado. **Recusar** → volta sem conectar.
4. Pronto. O conector aparece no app do computador e do celular com a mesma conta do Claude.

**Se a tela avisar "Este pedido não volta para o Claude":** recuse, a não ser que tenha sido você mesmo, num aplicativo que conhece. Qualquer aplicativo pode pedir para entrar; o endereço de volta é o que diz quem é.

**Desligar:** em **Ajustes → Integrações → Claude**, botão **Desligar** na linha da pessoa (admin e gestor desligam a de qualquer um). Para na hora: o Claude dela recebe "entre de novo", e o Tríade pergunta outra vez o que ele pode. Para trocar as permissões, desligue e conecte de novo.

**Claude Code:** `claude mcp add --transport http triade-imova https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/mcp` (sem `--header`) e, dentro do Claude Code, `/mcp` → **triade-imova** → **Authenticate**. Abre o navegador na mesma tela.

---

## 1. A chave

Crie em **Ajustes → Integrações → Nova chave** (admin ou gestor). Use uma chave **só para o Claude**, separada das chaves de site e de automação: dá para revogar uma sem derrubar as outras.

- **Em nome de quem.** Tudo o que o Claude fizer fica no CRM como feito por essa pessoa: a nota, a mudança de etapa e a mensagem de WhatsApp, que sai assinada com o primeiro nome dela.
- **Permissões.** Marque só o que vai usar. Sem `mensagens:enviar`, o Claude não manda WhatsApp, mesmo que alguém peça. Relatórios e telas (`sistema:ler`) só funcionam com a chave em nome de um **admin**.
- **Plano Team ou Enterprise do Claude.** Quem é Owner da organização cadastra o conector e a chave **uma vez para todo mundo**. Todos os membros passam a agir em nome da pessoa da chave. Se cada um precisa aparecer com o próprio nome, use o login (§0).

A chave aparece uma vez só. Não cole a chave na conversa com o Claude: ela vai só no cadastro do conector.

---

## 2. Adicionar no claude.ai (e no app)

1. Abra **Personalizar → Conectores** ([claude.ai/customize/connectors](https://claude.ai/customize/connectors)) e escolha **Adicionar → Adicionar conector personalizado**. No Team/Enterprise: **Configurações da organização → Conectores**.
2. **URL**: o endereço da empresa, da tabela acima. **Nome**: "Tríade Imova" ou "Tríade KOMUNE".
3. **Como entrar**: escolha **API key** (ou "Chave de API"), cole a chave `trd_…` e, em **Enviar como**, escolha **Authorization: Bearer**.
   Se o seu diálogo não tiver a opção API key: escolha **Sem login** e, em **Cabeçalhos da requisição** (ou **Avançado**), adicione o cabeçalho `authorization` com o valor `Bearer trd_…` (a palavra Bearer, um espaço e a chave).
4. Clique em **Adicionar** e depois em **Conectar**.

O conector aparece no app do computador e no do celular com a mesma conta. Na conversa, ligue e desligue o conector pelo botão **+**.

**A chave não pode ser trocada depois de salva.** Para usar outra (revogou, mudou a pessoa), remova o conector e adicione de novo.

### Permissões de cada ferramenta (recomendado)

Na página do conector, em **Permissões das ferramentas**:

- deixe as ferramentas de **envio** (`enviar_mensagem`, `enviar_modelo_na_conversa`, `enviar_modelo_para_ficha`) em **Pedir aprovação**, nunca em "Sempre permitir": cada uma manda mensagem para um cliente de verdade;
- se ninguém vai mandar WhatsApp pelo Claude, coloque essas três em **Bloqueado**, ou crie a chave sem `mensagens:enviar`.

---

## 3. No Claude Code

```bash
claude mcp add --transport http triade-imova \
  https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/mcp \
  --header "Authorization: Bearer trd_imova_…"
```

(Troque pelo endereço e pela chave da KOMUNE para a outra empresa.)

---

## 4. As ferramentas

| Ferramenta | Permissão da chave | O que faz |
| --- | --- | --- |
| `quem_sou` | qualquer | Empresa, pessoa da chave e permissões. |
| `buscar_fichas` | `fichas:ler` | Busca fichas por nome, telefone ou e-mail. |
| `ver_ficha` | `fichas:ler` | Uma ficha com contatos, negócios e conversas. |
| `criar_lead` | `fichas:escrever` | Acha a ficha pelo telefone ou e-mail, ou cria a ficha e o negócio. Origem padrão: "Claude (conector MCP)". |
| `atualizar_ficha` | `fichas:escrever` | Muda dados da ficha (o telefone não). |
| `escrever_nota` | `fichas:escrever` | Nota na linha do tempo da ficha. |
| `ver_funis` | `funil:ler` | Funis, etapas e motivos de perda. |
| `listar_negocios`, `ver_negocio` | `funil:ler` | Negócios do funil. |
| `mover_negocio` | `funil:escrever` | Muda a etapa, com as regras do quadro. |
| `listar_conversas`, `ver_conversa`, `ler_mensagens` | `conversas:ler` | Conversas e mensagens do WhatsApp. |
| `listar_modelos` | `mensagens:enviar` | Modelos aprovados pela Meta. |
| `enviar_mensagem` | `mensagens:enviar` | **Manda texto** na conversa (janela de 24 h aberta). |
| `enviar_modelo_na_conversa` | `mensagens:enviar` | **Manda modelo** numa conversa. |
| `enviar_modelo_para_ficha` | `mensagens:enviar` | **Primeiro contato**: manda modelo para uma ficha sem conversa. |
| `listar_consultas`, `rodar_consulta` | `sistema:ler` (admin) | Relatórios e consultas das telas. |
| `listar_tabelas`, `ler_tabela` | `sistema:ler` (admin) | Tabelas e visões que as telas leem. |

Uma ferramenta fora das permissões da chave responde `sem_escopo`, e o Claude conta isso na conversa.

### O WhatsApp pelo Claude

A mensagem passa pelas **mesmas travas da tela**: opt-out, janela de 24 h, horário de envio, teto do dia, contato bloqueado e CPF. Nada no caminho de envio mudou: a ferramenta põe a mensagem na mesma fila que a API usa. O Claude foi instruído a mostrar o texto e pedir confirmação antes de cada envio. A aprovação de ferramenta do claude.ai (§2) é a segunda trava. A mensagem custa o mesmo que pela tela: o modelo da Meta é cobrado e o texto dentro da janela não.

---

## 5. O que ainda não faz

- **Trocar as permissões de quem entrou pelo login** sem desligar: hoje é desligar e conectar de novo.
- O que a API não faz (`api-externa.md` §5): arquivo de mídia, agenda, excluir ou juntar fichas, trocar telefone.
- Webhooks: são para sistemas, não para conversa, e ficam de fora.

---

## 6. Para a equipe técnica

- **Onde está:** `supabase/functions/mcp` (`servidor.ts` é a porta; `ferramentas.ts`, o catálogo; `servidor.test.ts`, os testes). Reaproveita `functions/api/pedido.ts` (chave e corpo) e chama `public.api_atender`. A chave não precisou de migração; o login precisou de uma (ver abaixo).
- **Protocolo:** MCP Streamable HTTP, **sem sessão** e com resposta JSON (`@modelcontextprotocol/sdk@1.32.2`, `WebStandardStreamableHTTPServerTransport`). Cada POST monta um servidor novo; GET e DELETE recebem 405. No `initialize`, a porta chama `GET /v1` para conferir a chave (revogada → 401 na hora) e põe empresa, pessoa e escopos nas instruções.
- **Testes:** `npx -y deno@2.1.4 test --no-check --node-modules-dir=none --allow-env --allow-read --allow-net=registry.npmjs.org,jsr.io mcp/` (dentro de `supabase/functions`). Com checagem de tipos, use um Deno ≥ 2.9: o 2.1.4 não resolve os tipos do subcaminho `server/mcp.js` do SDK (o código roda nos dois). Conferido também ponta a ponta no runtime local (`supabase-edge-runtime-1.76.2`), com o cliente oficial do SDK e uma chave de teste.
- **Publicar** (cada projeto, só a função): `supabase functions deploy mcp --project-ref kkqadgxvmzulcamuakzk` (Imova) e `--project-ref toqdjcajyrowutunczhr` (KOMUNE). `verify_jwt = false` vem do `config.toml`.
- **Log:** id da requisição, método MCP, ferramenta, começo da chave (ou `login`), status e tempo. Nunca argumentos, respostas ou o token.

### O login (OAuth), de 16/12/2026

- **Quem faz o login é o Supabase Auth**, como servidor OAuth 2.1 (beta do Supabase): registro dinâmico (o Claude se registra sozinho), PKCE, código e refresh. O Tríade só tem a **tela de autorização** (`apps/web/src/app/oauth/consent`) e o banco.
- **Descoberta:** sem `Authorization`, a função responde 401 com `WWW-Authenticate: Bearer resource_metadata="<projeto>/functions/v1/mcp/.well-known/oauth-protected-resource"` (RFC 9728). Esse endereço diz `resource` = o endereço do MCP e `authorization_servers` = `<projeto>/auth/v1`. Com a chave `trd_…`, nada muda.
- **O token:** é um JWT do Supabase com `client_id`. A função confere no próprio Auth (`GET /auth/v1/user`: assinatura, validade e sessão viva), lê `sub` e `client_id` e calcula o resumo `SHA-256('oauth:<usuário>:<cliente>')` (`resumoDaConexao`, igual a `app.mcp_resumo_da_conexao`). Daí em diante é `public.api_atender`, como a chave. Token de quem entrou no site (sem `client_id`) é recusado.
- **A conexão é uma linha de `app.api_chaves`** (migração `20261216120000_o_claude_entra_pelo_login.sql`): `conexao_cliente` = o `client_id`, prefixo `login`, nome "Claude (login)", em nome de quem permitiu. Quem grava é `public.mcp_conexao_autorizar` (só admin e gestor; permissões dentro de `app.mcp_escopos_permitidos`: sem webhooks, `sistema:ler` só admin), chamada pela tela **antes** de aprovar no Auth. Autorizar de novo renova a mesma linha e reabre a desligada. A tela lê as opções em `public.mcp_conexao_opcoes`.
- **Desligar** é o `public.api_chave_revogar` de sempre; numa conexão ele também marca `auth.oauth_consents.revoked_at` e apaga as `auth.sessions` daquele aplicativo. Sem consentimento, o Supabase volta a mostrar a tela; sem sessão, token e refresh param na hora. Se o banco não deixar mexer no esquema `auth`, a linha revogada já barra cada chamada (a auditoria diz `login: so_no_crm`).
- **Conexão desligada ou sem linha** → 401 `invalid_token` (o Claude pede o login de novo). **Dono que deixou de ser admin/gestor** → 403, sem laço de login. **Auth fora do ar** → 503.
- **A tela lê o pedido uma vez só** (`lerPedido`): o Auth entrega o pedido uma vez, e a segunda leitura dá "não encontrado" (o modo de desenvolvimento do React roda o efeito duas vezes).
- **Testes:** `servidor.test.ts` (+11 do login, 50 com os da `api`), pgTAP `265_o_claude_entra_pelo_login.sql` (30), vitest `lib/mcp/conexao.test.ts` e `integracoes-regras.test.ts`. Ponta a ponta local: cliente oficial do SDK (descoberta, registro, PKCE) + Chrome pelo Playwright, entrando como gestor e como SDR, desligando e reconectando.
- **Local:** `[auth.oauth_server] enabled = true` no `config.toml`. Para servir a função num banco local, `MCP_ENDERECO_PUBLICO=http://127.0.0.1:54321` (o `SUPABASE_URL` de dentro do Docker é `http://kong:8000`). O Auth local não responde em `/.well-known/oauth-authorization-server/auth/v1` (o Kong local não encaminha a raiz); os clientes caem no `/auth/v1/.well-known/openid-configuration`, que responde.
- **Publicar o login** (em cada empresa, nesta ordem): (1) a migração; (2) a função `mcp`; (3) o site (a tela e a seção de Integrações); (4) no painel do Supabase, **Authentication → OAuth Server**: ligar, caminho da autorização `/oauth/consent`, registro dinâmico ligado, e conferir que a **Site URL** do projeto é o endereço do CRM daquela empresa (a tela abre em Site URL + caminho).
