-- =====================================================================
-- O resumo da passagem com o próximo passo do Funil (Imova, 08/12/2026)
-- =====================================================================
-- Passo 4 das funções dos agentes. Decisão 4 da entrevista de 04/12/2026: o
-- resumo para a equipe na passagem é do Funil e usa o próximo passo DELE, para
-- acabar com dois "próximos passos" para o mesmo cliente.
--
-- COMO ERA. Quando a IA que atende passa o cliente para a equipe, o resumo
-- (`resumo-da-passagem`, ~5 s depois) escrevia o próprio próximo passo, e a
-- tela o mostrava em destaque no alto da conversa. A "Próxima ação" do negócio
-- (painel da conversa, Meu dia, quadro) vinha de outra conta: a regra, ou a
-- leitura do Funil (`leitura-do-cliente`), que chega de 3 a 13 minutos depois
-- da passagem. Nas 7 passagens reais de 30/11 a 08/12 os dois textos nunca
-- foram iguais, e às vezes se contradiziam.
--
-- O QUE MUDA. O próximo passo é um só, o da "Próxima ação":
--   * `app.proxima_acao_da_ia` passa a escolher entre DUAS leituras do Funil, a
--     mais nova: a leitura do cliente (como antes) e o resumo da passagem
--     (pronto, de verdade, com próximo passo). O resumo vale até a equipe agir
--     ou o Funil ler de novo: ninguém da equipe escreveu depois da passagem, o
--     Funil não leu a conversa depois do resumo, a etapa e a agenda não mudaram
--     depois dele. O cliente escrever de novo NÃO tira o resumo (ele ainda espera
--     a primeira resposta da equipe, e o passo concreto vale mais que "Responder
--     a mensagem"); a leitura seguinte do Funil, que vem em minutos, toma o
--     lugar dele, e depois dela o resumo não volta;
--   * o gatilho `ia_resumos_da_passagem_passo` reescreve a próxima ação do
--     negócio na hora em que o resumo fica pronto (`app.proxima_acao_gravar`, a
--     mesma conta do relógio de cada minuto), para o painel e o destaque já
--     nascerem iguais;
--   * a próxima ação escrita à mão continua valendo até um fato mais novo (a
--     regra de 04/11, sem mudança).
-- A tela (mesma entrega) mostra no destaque a "Próxima ação" do negócio, e o
-- cartão do resumo no ponto da passagem deixa de repetir o próximo passo quando
-- há negócio.
--
-- O QUE NÃO MUDA: o prompt do resumo e o worker (o resumo continua escrevendo
-- o próximo passo, que agora vira o do Funil); a tarefa "A IA passou o cliente
-- para você"; nada vai ao cliente; nenhuma chamada de IA a mais.
--
-- COMO DESFAZER: `drop trigger ia_resumos_da_passagem_passo on
-- public.ia_resumos_da_passagem; drop function app.ia_resumo_passo_no_negocio();`
-- e reaplicar `app.proxima_acao_da_ia` da 20261104110000. A próxima ação de cada
-- negócio volta sozinha na rodada seguinte do relógio, quando algo mudar.
-- Na KOMUNE não faz nada.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O resumo da passagem é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A próxima ação do Funil: a leitura do cliente ou o resumo da passagem
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.proxima_acao_da_ia(p_deal_id uuid, p_agora timestamptz default now())
returns table (texto text, em timestamptz, motivo text)
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select dl.id, dl.organization_id, dl.entered_stage_at
      from public.deals dl where dl.id = p_deal_id
  ), f as (
    select fc.conversation_id, fc.proxima_acao, fc.proxima_acao_em, fc.motivo,
           fc.analisada_em, fc.ultima_mensagem_analisada, fc.updated_at
      from public.ficha_da_conversa fc
      join public.conversations c on c.id = fc.conversation_id
      join d on d.organization_id = c.organization_id
     where fc.prompt_version like 'leitura-do-cliente@%'
       and nullif(btrim(coalesce(fc.proxima_acao, '')), '') is not null
       and coalesce(fc.confianca, 0) >= 0.5
     order by fc.updated_at desc
     limit 1
  ), leitura as (
    -- A leitura do cliente, como desde 04/11/2026.
    select f.proxima_acao as texto, f.proxima_acao_em as em, f.motivo, f.updated_at as quando
      from f, d
     where f.updated_at >= d.entered_stage_at
       and not exists (
         select 1 from public.messages m
          where m.conversation_id = f.conversation_id
            and coalesce(m.body, m.transcript) is not null
            and m.created_at <= p_agora
            and (m.created_at, m.id) > (f.analisada_em,
                                        coalesce(f.ultima_mensagem_analisada,
                                                 '00000000-0000-0000-0000-000000000000'::uuid)))
       and not exists (
         select 1 from public.reunioes rn
          where rn.organization_id = d.organization_id
            and greatest(rn.criada_em, rn.atualizada_em) > f.updated_at)
  ), resumo as (
    -- O resumo da passagem (08/12/2026): o próximo passo que ele escreveu para quem
    -- recebe o cliente, até a equipe escrever depois da passagem ou o Funil ler a
    -- conversa depois do resumo. O cliente escrever de novo não o tira: ele ainda
    -- espera a primeira resposta da equipe. A mensagem da própria IA ("já vou te
    -- passar") e as automáticas também não contam.
    select s.proximo_passo as texto, null::timestamptz as em,
           coalesce(nullif(btrim(coalesce(s.porque_passou, '')), ''),
                    'A IA passou o cliente para a equipe.') as motivo,
           s.atualizado_em as quando
      from public.ia_resumos_da_passagem s
      join public.ia_respostas r on r.id = s.resposta_id
      join public.conversations c on c.id = s.conversation_id
      join d on d.organization_id = c.organization_id
     where s.situacao = 'pronto'
       and not s.simulada
       and nullif(btrim(coalesce(s.proximo_passo, '')), '') is not null
       and s.atualizado_em <= p_agora
       and s.atualizado_em >= d.entered_stage_at
       and not exists (
         select 1 from public.messages m
          where m.conversation_id = s.conversation_id
            and m.direction = 'out'::app.msg_direction
            and m.author_kind = 'human'
            and coalesce(m.body, m.transcript) is not null
            and m.created_at > r.criada_em
            and m.created_at <= p_agora)
       and not exists (
         select 1 from public.ficha_da_conversa fc
          where fc.conversation_id = s.conversation_id
            and fc.prompt_version like 'leitura-do-cliente@%'
            and fc.analisada_em > s.atualizado_em)
       and not exists (
         select 1 from public.reunioes rn
          where rn.organization_id = d.organization_id
            and greatest(rn.criada_em, rn.atualizada_em) > s.atualizado_em)
     order by s.atualizado_em desc
     limit 1
  )
  select x.texto, x.em, x.motivo
    from (select * from leitura union all select * from resumo) x
   order by x.quando desc
   limit 1
$$;
comment on function app.proxima_acao_da_ia(uuid, timestamptz) is
  'A próxima ação do Funil para o negócio (Imova): a da leitura do cliente, enquanto for mais nova que o último fato (mensagem, etapa, agenda), ou a do resumo da passagem, até a equipe escrever depois da passagem, o Funil ler de novo ou a etapa ou a agenda mudarem; a mais nova das duas. O job da ficha automática a escreve no negócio, marcada como da IA.';
revoke all on function app.proxima_acao_da_ia(uuid, timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. O resumo pronto reescreve a próxima ação na hora
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_resumo_passo_no_negocio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if new.situacao <> 'pronto' or new.simulada
     or nullif(btrim(coalesce(new.proximo_passo, '')), '') is null then
    return null;
  end if;
  for v_id in
    select dl.id
      from public.deals dl
      join public.conversations c on c.organization_id = dl.organization_id
     where c.id = new.conversation_id
       and dl.status in ('open'::app.deal_status, 'nurturing'::app.deal_status)
  loop
    -- A próxima ação nunca derruba o resumo: o relógio de cada minuto tenta de novo.
    begin
      perform app.proxima_acao_gravar(v_id);
    exception when others then
      raise warning 'ia_resumo_passo_no_negocio(%): %', v_id, sqlerrm;
    end;
  end loop;
  return null;
end $$;
comment on function app.ia_resumo_passo_no_negocio() is
  'Gatilho do resumo da passagem (Imova, 08/12/2026): quando o resumo fica pronto, reescreve na hora a próxima ação dos negócios abertos do cliente (app.proxima_acao_gravar), que passa a ser o próximo passo do resumo. Não envia nada.';
revoke all on function app.ia_resumo_passo_no_negocio() from public, anon, authenticated;
  $ddl$;

  drop trigger if exists ia_resumos_da_passagem_passo on public.ia_resumos_da_passagem;
  create trigger ia_resumos_da_passagem_passo
    after insert or update of situacao, proximo_passo on public.ia_resumos_da_passagem
    for each row execute function app.ia_resumo_passo_no_negocio();
end $imova$;
