-- =====================================================================
-- Quem só encerrou a conversa não está esperando resposta (Imova, 16/12/2026)
-- =====================================================================
-- Pedido do dono (16/12): "os pushs de 'cliente esperando resposta' [...] alguns
-- deles já foram finalizados e nem estão esperando resposta, mas mesmo assim sai
-- o push".
--
-- O QUE OS DADOS MOSTRARAM (produção, 02 a 16/12, só leitura): nenhum aviso saiu
-- com a conversa já concluída. O erro é antes: o cliente encerra ("Obrigado",
-- "Muito agradecido!", "Nada não, já resolvi. Obrigado!", "Deixa só eu terminar
-- algo aqui"), o Corretor fica calado de propósito (`ia_respostas.acao =
-- 'nao_respondeu'`) e conclui a conversa 1 hora depois (20261207160000). Mas
-- `app.esperas_de_resposta` não conhece esse silêncio: a mensagem de despedida
-- conta como espera e, nesse meio-tempo, saem o aviso de 15 min (quem atende) e
-- o de 1 h (admin e gestor). Foram 4 conversas, 6 avisos cada (Janio Ramalho,
-- Marcelo Xavier, Alyson, Anderson Monteiro).
--
-- O QUE MUDA, em `app.esperas_de_resposta` (o resto é a função de produção,
-- conferida igual à 20261214180000 em 16/12):
--   1. O silêncio do Corretor é um ponto de "nada a responder": o que o cliente
--      escreveu até ali não abre espera.
--   2. A despedida curta (`app.corretor_despedida`: "ok", "obg", "tá bom",
--      "valeu", 👍), em texto, não abre espera sozinha. Vale também quando a IA
--      está desligada na conversa e ninguém julga o fim. Se o cliente pergunta e
--      depois diz "ok", a espera conta da pergunta.
--   As duas regras NÃO valem quando a vez é nossa: a nossa última mensagem
--   promete voltar ("vou verificar e te retorno"), a IA passou a conversa para a
--   equipe, ou o Funil anotou uma promessa da equipe (`app.corretor_prometeu_voltar`,
--   a mesma trava que impede o Corretor de concluir). Aí o "ok, obrigado" segue
--   contando como espera, como antes. Caso real: Marcelo Xavier (10/12), a IA
--   disse "Vou verificar e te retorno na sexta" e ele respondeu "Muito agradecido!".
--
-- Vale para tudo que lê esta função: o aviso no celular ("Cliente esperando
-- resposta" e "Cliente esperando há 1 hora", com as repetições), o aviso no
-- computador, o "Precisa de você" do Meu dia (`meu_dia_painel`), o cabeçalho da
-- conversa (`conversa_esperando_desde`) e o fechamento das passagens. A lista
-- de conversas do Meu dia (`app.conversas_esperando_gente`) segue a regra própria.
--
-- Só na Imova (como a 20261130140000 e a 20261214180000). Custo de IA: zero.
-- COMO DESFAZER: reaplicar `app.esperas_de_resposta` da 20261214180000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.esperas_de_resposta(p_agora timestamp with time zone DEFAULT now())
 RETURNS TABLE(conversation_id uuid, organization_id uuid, assignee_id uuid, desde timestamp with time zone, minutos numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with teste as materialized (
    select app.ia_conversas_de_teste() as lista
  ),
  candidatas as materialized (
    select c.id, c.organization_id, c.contact_id, c.assignee_id, c.peer_phone_e164
      from public.conversations c
     cross join teste t
     where c.last_inbound_at > p_agora - interval '30 days'
       and c.arquivada_em is null
       and c.bloqueada_em is null
       and not (c.id = any (t.lista))
  ),
  com_espera as (
    select c.*, x.desde
      from candidatas c
      -- A última resposta do time (o critério do `atrasada`).
      cross join lateral (
        select max(r.created_at) as em
          from public.messages r
         where r.conversation_id = c.id
           and r.direction = 'out'::app.msg_direction and r.origin = 'crm'
           and r.author_kind in ('human', 'bot_ai')
           -- 14/12/2026: o modelo aprovado que uma PESSOA da equipe mandou (fora da janela
           -- de 24 h) é resposta: a vez agora é do cliente. O automático continua não contando.
           and (r.type <> 'template'::app.msg_type or r.sent_by is not null)
           and r.status <> 'failed'::app.msg_status
           and r.created_at <= p_agora
           -- 30/11/2026: a fala da IA ao passar a conversa promete um retorno, não responde.
           and not exists (select 1 from public.ia_respostas p
                            where p.message_id = r.id and p.acao = 'passou_para_pessoa')
      ) resp
      -- A última vez que a conversa foi concluída depois disso (o rastro do
      -- gatilho de `conversations` no audit_log). O "ok, obrigado" de antes de
      -- concluir não é espera: se o cliente volta a escrever, conta da volta.
      cross join lateral (
        select max((a.new_data ->> 'arquivada_em')::timestamptz) as em
          from public.audit_log a
         where a.table_name = 'conversations' and a.row_id = c.id::text
           and a.created_at > coalesce(resp.em, '-infinity'::timestamptz)
           and a.new_data ->> 'arquivada_em' is not null
      ) concl
      -- 16/12/2026: o último silêncio do Corretor depois da resposta (o cliente só
      -- encerrou; a conversa é concluída 1 h depois). Não vale se a IA passou a
      -- conversa para a equipe depois da resposta, nem se a nossa última mensagem
      -- antes do que o cliente escreveu promete voltar: aí a vez continua sendo nossa.
      cross join lateral (
        select max(s.criada_em) as em
          from public.ia_respostas s
         where s.conversation_id = c.id
           and s.acao = 'nao_respondeu'
           and s.criada_em > coalesce(resp.em, '-infinity'::timestamptz)
           and s.criada_em <= p_agora
           and not exists (select 1 from public.ia_respostas q
                            where q.conversation_id = c.id
                              and q.acao = 'passou_para_pessoa'
                              and q.criada_em > coalesce(resp.em, '-infinity'::timestamptz)
                              and q.criada_em <= s.criada_em)
           and not app.corretor_prometeu_voltar(c.id, s.em_resposta_a)
      ) silencio
      -- A primeira mensagem do cliente depois da resposta, da conclusão e do
      -- silêncio do Corretor, que não seja só uma despedida curta.
      cross join lateral (
        select min(m.created_at) as desde
          from public.messages m
         where m.conversation_id = c.id
           and m.direction = 'in'::app.msg_direction
           and m.created_at <= p_agora
           and m.type <> 'reaction'::app.msg_type
           and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
           -- 16/12/2026: "ok", "obrigado", 👍 sozinhos não pedem resposta, a não
           -- ser que a gente tenha prometido voltar.
           and not (m.type = 'text'::app.msg_type and app.corretor_despedida(m.body)
                    and not app.corretor_prometeu_voltar(c.id, m.id))
           and m.created_at > greatest(coalesce(resp.em, '-infinity'::timestamptz),
                                       coalesce(concl.em, '-infinity'::timestamptz),
                                       coalesce(silencio.em, '-infinity'::timestamptz))
      ) x
  )
  select e.id, e.organization_id, e.assignee_id, e.desde,
         app.minutos_no_expediente(e.desde, p_agora)
    from com_espera e
   where e.desde is not null
     and app.wa_motivo_de_recusa(e.organization_id, e.contact_id, e.peer_phone_e164) is null
$function$;
$ddl$;
  execute $ddl$ revoke all on function app.esperas_de_resposta(timestamptz) from public, anon, authenticated $ddl$;
  execute $ddl$
comment on function app.esperas_de_resposta(timestamptz) is
  'As conversas em que o cliente espera a nossa resposta, desde quando e há quantos minutos de expediente. Resposta: mensagem da equipe ou da IA (não a fala de passagem; modelo só se uma pessoa mandou). Não abrem espera: o que veio antes de concluir, o que o Corretor julgou como fim (silêncio nao_respondeu) e a despedida curta (app.corretor_despedida), menos quando a vez é nossa (passagem ou promessa de voltar: app.corretor_prometeu_voltar). Só na Imova.'
$ddl$;
end
$imova$;
