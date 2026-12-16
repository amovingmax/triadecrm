-- =====================================================================
-- A IA só para pelo ícone (Imova, 16/12/2026)
--
-- Pedido do usuário: "Quando a gente falar a IA não deve ser desligada
-- completamente, ela só deve ser desligada quando a gente clicar no ícone
-- para desligar ela".
--
-- Até aqui (20261117230000, corpo atual na 20261124150000) a mensagem de
-- alguém do time calava a IA naquela conversa por 24 h. Agora:
--   * Mensagem do time NÃO cala mais a IA. O time pode escrever no meio da
--     conversa e a IA continua respondendo as próximas mensagens do cliente.
--   * "Parar a IA" (o ícone; `parada` com `mudou_por`): continua parada até
--     alguém religar. É o único jeito de uma pessoa desligar a IA.
--   * A IA passou a conversa para a equipe (`parada` sem `mudou_por`): fica
--     quieta até alguém do time responder (decisão do usuário, 16/12: "Quieta
--     até a equipe responder"). Respondeu, ela volta a atender a próxima
--     mensagem do cliente. Se ninguém do time responder, ela volta sozinha
--     quando o cliente escrever 24 h ou mais depois da passagem (como antes).
--   * Robô pausado, conversa bloqueada, Parceiro, chave desligada, modo
--     treino: tudo igual.
--
-- O QUE MUDA:
--   * `app.ia_atende` (a fila, o selo e o ícone da conversa, a visita e o
--     lembrete perguntam a ela). O resto é o corpo da 20261124150000.
--   * `app.ia_retomada_impedimento`: a retomada (1, 3 e 7 dias) continua SÓ
--     depois da IA, como antes (decisão do usuário, 16/12: "Retomada só após
--     a IA"). Alguém do time escreveu depois da última mensagem do cliente:
--     motivo novo `a_equipe_falou_por_ultimo`. Antes isso vinha de dentro da
--     `app.ia_atende`, como `a_ia_nao_atende`. O resto é o corpo da
--     20261130220000.
--
-- Na KOMUNE não faz nada: a IA que atende é só da Imova.
--
-- COMO DESFAZER: reaplicar `app.ia_atende` da 20261124150000 e
-- `app.ia_retomada_impedimento` da 20261130220000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.ia_atende(p_conversation_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg     jsonb := app.ia_atendente_config();
  v_janela  constant interval := interval '24 hours';
  c         public.conversations%rowtype;
  a         public.ia_atendimento%rowtype;
  v_ultima  record;
  v_agora   timestamptz;
begin
  if not coalesce((v_cfg ->> 'ligada')::boolean, false) then
    return false;
  end if;
  select * into c from public.conversations where id = p_conversation_id;
  if not found or c.channel <> 'whatsapp'::app.channel or c.bloqueada_em is not null then
    return false;
  end if;
  -- O robô pausado (freio do RF-CON-20 ou opt-out): a porteira recusaria.
  if c.bot_paused then
    return false;
  end if;
  -- Parceiro (23/11/2026): quem já fechou com a Imova fala com a equipe.
  -- Menos o Colaborador (24/11/2026): esse a IA responde.
  if c.organization_id is not null and exists (
       select 1 from public.consultoria k
        where k.organization_id = c.organization_id
          and k.tipo is distinct from 'colaborador') then
    return false;
  end if;
  if c.id is distinct from app.ia_conversa_de_treino()
     and not app.ia_conversa_de_teste(c.id)
     and coalesce(v_cfg ->> 'modo', 'treino') <> 'clientes' then
    return false;
  end if;

  select * into a from public.ia_atendimento where conversation_id = p_conversation_id;
  -- Uma pessoa parou a IA aqui (o ícone): fica parada até alguém religar.
  if a.estado = 'parada' and a.mudou_por is not null then
    return false;
  end if;

  -- A IA passou para a equipe: quieta até alguém do time responder, ou até o
  -- cliente escrever 24 h depois da passagem. Mensagem do time, fora disso,
  -- não cala mais a IA (16/12/2026).
  if a.estado = 'parada' then
    -- "Agora": a mensagem do cliente que espera resposta (a última da
    -- conversa, quando é dele); sem ela, o momento atual.
    select m.direction, m.created_at into v_ultima
      from public.messages m
     where m.conversation_id = p_conversation_id
       and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
     order by m.created_at desc, m.id desc
     limit 1;
    v_agora := case when v_ultima.direction = 'in'::app.msg_direction then v_ultima.created_at
                    else now() end;
    if a.mudou_em > v_agora - v_janela
       and not exists (select 1 from public.messages m
                        where m.conversation_id = p_conversation_id
                          and m.direction = 'out'::app.msg_direction
                          and m.author_kind = 'human'
                          and m.status <> 'failed'::app.msg_status
                          and m.created_at > a.mudou_em) then
      return false;
    end if;
  end if;
  return true;
end $$;
comment on function app.ia_atende(uuid) is
  'A IA que atende (Imova) responde nesta conversa agora? Chave ligada, WhatsApp, não bloqueada, robô não pausado, ficha que não é Parceiro (23/11/2026) ou é Parceiro Colaborador (24/11/2026), do treino, de teste ou modo clientes; não parada pelo ícone; e, se a IA passou para a equipe, só depois de alguém do time responder ou de o cliente escrever 24 h depois da passagem. Mensagem do time não cala a IA (16/12/2026).';
revoke all on function app.ia_atende(uuid) from public, anon;
grant execute on function app.ia_atende(uuid) to authenticated, service_role;
  $ddl$;

  execute $ddl$
create or replace function app.ia_retomada_impedimento(p_conversation_id uuid, p_ancora timestamptz default null::timestamptz)
returns text
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  c        public.conversations%rowtype;
  v_motivo text;
  v_fichas uuid[];
begin
  if not coalesce((app.ia_retomada_config() ->> 'ligada')::boolean, false) then
    return 'retomada_desligada';
  end if;
  select * into c from public.conversations where id = p_conversation_id;
  if not found then
    return 'conversa_inexistente';
  end if;
  if c.channel <> 'whatsapp'::app.channel then
    return 'nao_e_whatsapp';
  end if;
  if c.arquivada_em is not null then
    return 'conversa_concluida';
  end if;
  if c.last_inbound_at is null then
    return 'o_cliente_nunca_escreveu';
  end if;
  if p_ancora is not null and c.last_inbound_at is distinct from p_ancora then
    return 'o_cliente_respondeu';
  end if;
  -- Silêncio é a Imova ter falado por último. Cliente que falou por último
  -- espera a IA que atende (ou se despediu, e ela ficou quieta).
  if not exists (select 1 from public.messages m
                  where m.conversation_id = c.id
                    and m.direction = 'out'::app.msg_direction
                    and m.status <> 'failed'::app.msg_status
                    and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                    and m.created_at > c.last_inbound_at) then
    return 'o_cliente_falou_por_ultimo';
  end if;
  -- Só se retoma a conversa que a IA atendeu: ela respondeu o cliente depois da
  -- última mensagem dele (a mensagem automática da casa não conta).
  if app.ia_retomada_inicio(c.id) is null then
    return 'a_ia_nao_respondeu_o_cliente';
  end if;
  -- Ligada, não bloqueada, robô não pausado, não parada pelo ícone, não passada
  -- (sem resposta do time), e no treino só a do treino e as de teste.
  if not app.ia_atende(c.id) then
    return 'a_ia_nao_atende';
  end if;
  -- 16/12/2026: a mensagem do time não cala mais a IA, mas a retomada continua
  -- só depois da IA. Alguém do time falou com o cliente neste silêncio: não se
  -- retoma (decisão do usuário: "Retomada só após a IA").
  if exists (select 1 from public.messages m
              where m.conversation_id = c.id
                and m.direction = 'out'::app.msg_direction
                and m.author_kind = 'human'
                and m.status <> 'failed'::app.msg_status
                and m.created_at > c.last_inbound_at) then
    return 'a_equipe_falou_por_ultimo';
  end if;
  -- 30/11/2026: quem espera uma decisão nossa não é quem parou de responder.
  if exists (select 1 from public.ia_decisoes d
              where d.conversation_id = c.id and d.situacao in ('aberta', 'consultando')) then
    return 'esperando_decisao';
  end if;
  -- Nem quem pediu visita e espera a resposta dos admins (30/11/2026).
  if exists (select 1 from public.visita_pedidos v
              where v.conversation_id = c.id and v.situacao = 'pendente') then
    return 'esperando_visita';
  end if;
  v_motivo := app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164);
  if v_motivo is not null then
    return v_motivo;
  end if;
  if to_regclass('public.atitudes') is not null then
    select case when a.etiqueta = 'nao_contatar' then 'nao_contatar'
                when a.etiqueta = 'sem_interesse' or a.marcada = 'sem_interesse' then 'cliente_sem_interesse' end
      into v_motivo
      from public.atitudes a where a.conversation_id = c.id;
    if v_motivo is not null then
      return v_motivo;
    end if;
  end if;
  v_fichas := array(select app.ia_retomada_fichas(c.id));
  if exists (select 1 from public.deals d
              where d.organization_id = any(v_fichas)
                and ((d.status = 'won'::app.deal_status and d.won_at >= c.last_inbound_at)
                     or (d.status = 'lost'::app.deal_status and d.lost_at >= c.last_inbound_at))) then
    return 'negocio_fechado';
  end if;
  if app.ia_retomada_tem_visita(c.id, c.last_inbound_at) then
    return 'visita_marcada';
  end if;
  if exists (select 1 from public.ia_retomadas r
              where r.conversation_id = c.id and r.ancora_em = c.last_inbound_at and r.encerra)
     or exists (select 1 from public.ia_retomada_leituras l
                 where l.conversation_id = c.id and l.ancora_em = c.last_inbound_at and l.situacao = 'encerra') then
    return 'a_ia_encerrou';
  end if;
  return null;
end $$;
  $ddl$;
  comment on function app.ia_retomada_impedimento(uuid, timestamptz) is
    'Por que a retomada não pode seguir nesta conversa agora (retomada_desligada, conversa_concluida, o_cliente_respondeu, o_cliente_falou_por_ultimo, a_ia_nao_respondeu_o_cliente, a_ia_nao_atende, a_equipe_falou_por_ultimo (16/12/2026), esperando_decisao, esperando_visita, supressão de app.wa_motivo_de_recusa, nao_contatar, cliente_sem_interesse, negocio_fechado, visita_marcada, a_ia_encerrou), ou null.';
end $imova$;
