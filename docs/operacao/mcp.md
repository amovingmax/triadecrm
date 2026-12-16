# O Tríade dentro do Claude (MCP)

O conector MCP deixa o Claude trabalhar no CRM a partir de uma conversa, no claude.ai (navegador), no app do Claude (computador e celular) e no Claude Code. Dá para pedir, por exemplo, "quais leads de ontem ainda não foram respondidos?", "resume a conversa com o Buffet Sabor Potiguar", "move o negócio da Maria para Reunião marcada amanhã às 10h" ou "manda para ela o modelo de follow-up".

Ele usa a **API do CRM** (`docs/operacao/api-externa.md`) e entra com a **mesma chave**. Por isso, tudo o que vale para a API vale aqui: as permissões da chave, o limite de 120 chamadas por minuto, o "em nome de quem" e as travas de envio do WhatsApp.

| Empresa | Endereço do conector |
| --- | --- |
| Imova | `https://kkqadgxvmzulcamuakzk.supabase.co/functions/v1/mcp` |
| KOMUNE | `https://toqdjcajyrowutunczhr.supabase.co/functions/v1/mcp` |

Cada empresa tem o seu endereço e as suas chaves. Para usar as duas, adicione dois conectores ("Tríade Imova" e "Tríade KOMUNE").

---

## 1. A chave

Crie em **Ajustes → Integrações → Nova chave** (admin ou gestor). Use uma chave **só para o Claude**, separada das chaves de site e de automação: dá para revogar uma sem derrubar as outras.

- **Em nome de quem.** Tudo o que o Claude fizer fica no CRM como feito por essa pessoa: a nota, a mudança de etapa e a mensagem de WhatsApp, que sai assinada com o primeiro nome dela.
- **Permissões.** Marque só o que vai usar. Sem `mensagens:enviar`, o Claude não manda WhatsApp, mesmo que alguém peça. Relatórios e telas (`sistema:ler`) só funcionam com a chave em nome de um **admin**.
- **Plano Team ou Enterprise do Claude.** Quem é Owner da organização cadastra o conector e a chave **uma vez para todo mundo**. Todos os membros passam a agir em nome da pessoa da chave. Se cada um precisa aparecer com o próprio nome, cada um usa um plano individual com a própria chave (o login de cada pessoa pelo Google ainda não existe; ver §5).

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

- **Login de cada pessoa** (OAuth, entrando com o Google): hoje todos que usam o mesmo conector agem em nome da pessoa da chave.
- O que a API não faz (`api-externa.md` §5): arquivo de mídia, agenda, excluir ou juntar fichas, trocar telefone.
- Webhooks: são para sistemas, não para conversa, e ficam de fora.

---

## 6. Para a equipe técnica

- **Onde está:** `supabase/functions/mcp` (`servidor.ts` é a porta; `ferramentas.ts`, o catálogo; `servidor.test.ts`, os testes). Reaproveita `functions/api/pedido.ts` (chave e corpo) e chama `public.api_atender`. **Nenhuma migração.**
- **Protocolo:** MCP Streamable HTTP, **sem sessão** e com resposta JSON (`@modelcontextprotocol/sdk@1.32.2`, `WebStandardStreamableHTTPServerTransport`). Cada POST monta um servidor novo; GET e DELETE recebem 405. No `initialize`, a porta chama `GET /v1` para conferir a chave (revogada → 401 na hora) e põe empresa, pessoa e escopos nas instruções.
- **Testes:** `npx -y deno@2.1.4 test --no-check --node-modules-dir=none --allow-env --allow-read --allow-net=registry.npmjs.org,jsr.io mcp/` (dentro de `supabase/functions`). Com checagem de tipos, use um Deno ≥ 2.9: o 2.1.4 não resolve os tipos do subcaminho `server/mcp.js` do SDK (o código roda nos dois). Conferido também ponta a ponta no runtime local (`supabase-edge-runtime-1.76.2`), com o cliente oficial do SDK e uma chave de teste.
- **Publicar** (cada projeto, só a função): `supabase functions deploy mcp --project-ref kkqadgxvmzulcamuakzk` (Imova) e `--project-ref toqdjcajyrowutunczhr` (KOMUNE). `verify_jwt = false` vem do `config.toml`.
- **Log:** id da requisição, método MCP, ferramenta, começo da chave, status e tempo. Nunca argumentos ou respostas.
