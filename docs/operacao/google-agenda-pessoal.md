# Google Agenda de cada um — na Imova

Escrito em 29/12/2026. Cada pessoa da equipe diz o e-mail do Google na Agenda do CRM, e as visitas e
reuniões da Imova passam a aparecer no Google Agenda dela. É só da Imova: na KOMUNE nada muda.

## Como a pessoa usa

1. **Agenda → Conectar meu Google Agenda**, o botão branco no topo, nas quatro abas. O e-mail do login já
   vem escrito; pode trocar.
2. **Conectar Google Agenda.** Em até um minuto a agenda fica pronta.
3. **Adicionar ao meu Google**, uma vez só. O Google também manda esse link por e-mail.

Depois disso o botão fica discreto e diz como está: *Criando no seu Google*, *Google Agenda conectado* ou
*Google Agenda precisa de atenção*. É por ele que se troca o que copiar e se desconecta.

Para ser avisada antes de cada visita, a pessoa liga o aviso no próprio Google: *Configurações → a agenda
Imova → Notificações de eventos*. O Google não deixa o CRM ligar o aviso de outra pessoa.

## O que chega no Google

| Vai | Não vai |
| --- | --- |
| Visita, com nome do cliente, hora, imóvel e endereço | Telefone e e-mail do cliente |
| Visita sem hora combinada, como dia inteiro | Reunião ainda "a marcar" |
| Reunião, com o link ou o lugar | Ligações e outras tarefas |
| Quem atende e o link para abrir no CRM | O que já tinha passado quando a pessoa ligou |

- **De quem:** de toda a equipe. A pessoa pode trocar para "Só as minhas" na mesma folha.
- **Mudou no CRM, muda no Google** em até um minuto: hora, endereço, cancelamento e exclusão.
- **A pessoa só lê.** Não dá para mudar um compromisso pelo Google.
- **O cliente não recebe nada:** nenhum evento tem convidado.
- **O CRM não vê os outros compromissos da pessoa.** Ele só escreve na agenda que criou.
- **Desconectar, trocar de e-mail ou sair da equipe** (perfil desativado) tira a agenda inteira do Google.

É diferente do espelho **"Ocupado — CRM Imova"** ([calendly.md](calendly.md)), que é uma agenda da empresa,
sem nome de cliente, e existe para o Calendly não oferecer horário tomado. Um não depende do outro, mas os
dois usam a mesma conta de robô do Google.

## Por que não é um "Entrar com o Google"

A primeira versão pedia a autorização de cada pessoa. Isso exige um acesso criado no Google Cloud, que
desde 20/11/2026 só abre com verificação em duas etapas, e o dono não a quer por enquanto. A conta de robô
já existia, não vence e não pede nada a ninguém. O preço é o passo de "Adicionar" e o aviso, que cada um liga.

## Publicar (só na Imova, nesta ordem)

1. **Banco:** `20261230110000_o_robo_cria_a_agenda_no_google.sql`.
2. **Robô** `imova-worker-wa`, que já tem a chave `GOOGLE_AGENDA_CREDENCIAL`. Publicar reinicia o robô do
   WhatsApp por alguns segundos; o que chegar nesse meio-tempo espera na fila.
3. **Site** da Imova.
4. **Conferir com uma conta de verdade** antes de avisar a equipe: conectar, adicionar, mudar a hora de uma
   visita de teste e desconectar.

## Quando algo dá errado

| O que aparece | O que é | O que fazer |
| --- | --- | --- |
| "O Google não criou a agenda para este e-mail" | O e-mail não existe no Google, ou o robô está parado | Desconectar e conferir o e-mail. Se for com todos, ver o log do `imova-worker-wa` |
| "O Google está recusando a cópia" | Três recusas seguidas | O CRM tenta sozinho, com espera de até 1 hora. Se durar, ver o log |
| A agenda não aparece no celular | Falta "Adicionar", ou ela está desmarcada no app | Tocar em Adicionar; no app do Google Agenda, marcar "Imova" no menu |

## Por baixo

- **Banco:** `app.google_agendas` (uma linha por pessoa), `app.google_agenda_itens` (o que já foi copiado) e
  `app.google_agendas_a_apagar` (agendas sem dono). `app.google_agenda_desejado(pessoa)` diz o que deve estar
  lá, com a mesma régua da tela da Agenda.
- **Robô:** `apps/workers/src/agenda/google-pessoal.ts`, a cada 15 segundos, ao lado do laço do WhatsApp e
  sem fazê-lo esperar. Pergunta ao banco o que falta (`google_agenda_pendencias`) e responde.
- **Testes:** pgTAP `305`, `google-pessoal.test.ts` e `google-agenda.test.ts`. O Google de mentira é
  `supabase/functions/_dubles/google-duble.mjs`.
- **Desfazer:** no cabeçalho da migração.
