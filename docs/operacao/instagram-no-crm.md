# Direct do Instagram no CRM — ligar a conta da Imova

Escrito em 28/12/2026. Quem manda mensagem no direct da Imova aparece em **Conversas → Instagram**,
e a equipe responde por ali. É só da Imova: na KOMUNE a aba não existe.

**Nada aqui passa pelo WhatsApp.** São outras tabelas (`ig_*`), outras funções (`ig-webhook`,
`ig-enviar`, `ig-rotina`) e, de propósito, **outro app na Meta**: um problema no Instagram não alcança
o app do WhatsApp.

## O que faz e o que não faz

| Faz | Não faz (nesta versão) |
| --- | --- |
| Recebe texto, foto, vídeo, áudio, resposta a story, publicação compartilhada e reação | Não traz as conversas antigas: começa no dia em que for ligado |
| Responde em texto, com o nome de quem respondeu registrado no CRM | Não manda foto, vídeo nem áudio |
| Mostra o que a equipe respondeu pelo próprio Instagram | A IA não lê e não responde o direct |
| Avisa no celular (tipo "Instagram" em Avisos no celular) | Não cria ficha de cliente sozinho, e não entra nos relatórios |
| Trava quem pediu para parar | Não soma no número do menu Conversas, só no da aba |

**A regra das 24 horas é do Instagram.** O CRM só responde até 24 horas depois da última mensagem da
pessoa. Depois disso, a tela explica e a resposta tem de ser pelo aplicativo.

## Parte 1 — No celular, com a conta da Imova (5 minutos)

1. A conta tem de ser **profissional** (comercial ou criador): *Configurações → Tipo de conta e
   ferramentas*.
2. Procure em *Configurações → Mensagens e respostas ao story* a opção que deixa **ferramentas
   conectadas acessarem as mensagens** e ligue. O nome muda de versão para versão.

## Parte 2 — No painel da Meta (30 minutos)

1. Em <https://developers.facebook.com/apps>, **criar um app novo**, sem usar o do WhatsApp, e
   adicionar o produto **Instagram**, na opção **API com login do Instagram**.
2. Permissões: `instagram_business_basic` e `instagram_business_manage_messages`.
3. Adicionar a conta da Imova e **gerar o token de acesso** nessa mesma tela. Ele vale 60 dias; o CRM o
   renova sozinho uma vez por semana.
4. Copiar a **chave secreta do app do Instagram** (é a que fica na tela do produto Instagram).
5. Em *Webhooks*: endereço `https://<projeto da Imova>.supabase.co/functions/v1/ig-webhook` e o token
   de verificação que nós inventamos. A Parte 3 já foi feita, então ele responde. Assinar `messages`; os outros
   campos o CRM assina sozinho na primeira conferência da conta.
6. Preencher a URL da política de privacidade e pôr o app **Ao vivo**. Em desenvolvimento, a Meta não
   manda as mensagens de verdade.

## Parte 3 — Publicar

**Feito em 28/12/2026**, menos as duas chaves que saem da Parte 2. Elas vão no cofre do banco
(Supabase, projeto da Imova, *Vault*), com estes nomes: `meta_ig_app_secret` e
`meta_ig_access_token`. Nunca por mensagem nem no código.

O que a publicação tem, na ordem:

1. **Banco:** a migração `20261228150000_o_direct_do_instagram.sql`. Nasce desligada: sem a chave no
   Vault, nada é chamado e a aba não aparece.
2. **Funções:** `ig-webhook`, `ig-enviar` e `ig-rotina`, só no projeto da Imova.
3. **Vault:** `meta_ig_verify_token` e `meta_ig_app_secret`; depois da Parte 2, `meta_ig_access_token`.
   Se a assinatura for recusada, a Meta está usando o segredo geral do app: guardar também
   `meta_ig_app_secret_do_app`.
4. **Endereço das funções:** `app_settings['instagram.direct'].funcao_url` =
   `https://<projeto da Imova>.supabase.co/functions/v1`.
5. **Site** da Imova.

Em até um minuto a rotina confere a conta, e a aba **Instagram** aparece em Conversas.

## Parte 4 — A prova

**Mandar um direct de uma conta comum**, que não tenha papel nenhum no app da Meta. É o teste que
importa: a documentação se contradiz sobre a Meta exigir ou não a revisão do app ("App Review" e
verificação da empresa) para entregar mensagem de qualquer pessoa. Uma página diz que, para a própria
conta, o acesso padrão basta; a de webhooks fala em acesso avançado.

- Chegou: está pronto.
- Chega só de contas com papel no app: falta pedir a revisão da Meta para
  `instagram_business_manage_messages`.

Testar também uma mensagem que caia em **Solicitações**, uma foto e a resposta pelo CRM.

## Quando algo der errado

| O que aparece | O que é |
| --- | --- |
| Faixa "O Instagram desconectou do CRM" | A chave venceu ou foi cancelada (troca de senha, por exemplo). Gerar outro token e trocar no Vault |
| "O Instagram não confirmou. Confira lá antes de mandar de novo." | A Meta não respondeu a tempo. A mensagem pode ter saído; se saiu, a linha se corrige sozinha |
| "Foto: chegando…" por muito tempo | A cópia do arquivo falhou. Tenta 5 vezes, esperando 2, 8, 18 e 32 minutos entre elas; depois diz para ver no Instagram |
| A aba sumiu | Não há conta ligada (`ig_conta` vazia) ou o módulo `directDoInstagram` está desligado |

- Entregas com erro: `select id, recebida_em, tentativas, erro from ig_entregas where erro is not null`.
- **Desligar:** apagar `meta_ig_access_token` do Vault para a rotina e o envio. Para não receber mais,
  tirar o webhook no painel da Meta. O histórico continua no CRM.

## Guarda dos dados

O conteúdo das mensagens é apagado depois de um ano (`app.ig_aplicar_retencao`, todo dia), e o arquivo
da mensagem que a pessoa apagou sai do CRM um minuto depois de a Meta avisar. As mensagens ficam visíveis para
admin, gestor e SDR.
