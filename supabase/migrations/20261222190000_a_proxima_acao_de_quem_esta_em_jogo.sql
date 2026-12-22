-- =====================================================================
-- A próxima ação só de quem está em jogo — só na Imova (22/12/2026)
--
-- O DEFEITO. 91 das 100 próximas ações abertas estavam vencidas, e "vencida" não
-- dizia mais nada. Medido em 22/12: 69 eram de clientes já CONCLUÍDOS (a equipe,
-- ou o CRM, tinha dito "não há o que fazer") e 12 de inquilinos e colaboradores.
-- Sobravam umas dez de verdade, afogadas. Além disso, a regra "Responder a
-- mensagem" só via a resposta de uma pessoa: o cliente que a IA respondeu
-- continuava como sem resposta, com a data da mensagem dele, já vencida.
--
-- A REGRA NOVA (só para a ação AUTOMÁTICA; a que alguém escreveu fica como está):
--   1. cliente concluído não tem próxima ação. Ela volta sozinha, em até 1 minuto,
--      quando ele escreve ou a conversa é reaberta;
--   2. inquilino, colaborador e proprietário sem negócio ganho também não: a
--      mensagem deles continua aparecendo em "Precisa de você" e em Conversas;
--   3. a resposta da IA conta como resposta, menos a promessa ("vou verificar e te
--      retorno"), que passa a vez à equipe: a mesma regra das esperas (30/11);
--   4. no Meu dia, o Parceiro sem ação não vira "negócio sem próxima ação"; no
--      quadro do Funil, o cartão de quem está fora do jogo vai para o fim da
--      coluna e diz por quê (`parada`).
--
-- Nada vai ao cliente, nenhuma IA é chamada: a próxima ação do negócio não entra
-- na leitura nem no conselheiro (eles leem a da ficha, que não muda).
--
-- KOMUNE: nada.
--
-- COMO DESFAZER: trocar os trechos de volta em app.proxima_acao_calcular,
-- app.proxima_acao_gravar, public.meu_dia e public.pipeline_board; drop trigger
-- consultoria_proxima_acao on public.consultoria; drop function
-- app.consultoria_proxima_acao(), app.fora_do_jogo(uuid), app.so_parceiro(uuid).
-- As ações voltam sozinhas na próxima conta.
-- =====================================================================

do $x$
declare
  t     record;
  v_def text;
  v_n   int;
  v_id  uuid;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A próxima ação muda só na Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.so_parceiro(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_org is not null
     and exists (select 1 from public.consultoria k
                  where k.organization_id = p_org and k.tipo is not null)
     -- Quem comprou ou alugou pela Imova continua contando como cliente que veio.
     and not exists (select 1 from public.deals d
                      where d.organization_id = p_org and d.status = 'won'::app.deal_status)
$$
  $ddl$;
  execute $ddl$
comment on function app.so_parceiro(uuid) is
  'A ficha é só de Parceiro da Imova (inquilino, colaborador ou proprietário) e não tem negócio ganho: não é lead nem cliente em negociação (22/12/2026).'
  $ddl$;
  revoke all on function app.so_parceiro(uuid) from public, anon, authenticated;

  execute $ddl$
create or replace function app.fora_do_jogo(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.so_parceiro(p_org) then 'parceiro'
              when app.cliente_concluido_em(p_org) is not null then 'concluido' end
$$
  $ddl$;
  execute $ddl$
comment on function app.fora_do_jogo(uuid) is
  'Por que esta ficha não pede próxima ação agora: parceiro, concluido, ou nulo quando está em jogo (22/12/2026).'
  $ddl$;
  revoke all on function app.fora_do_jogo(uuid) from public, anon, authenticated;

  for t in
    select * from (values
      -- 1. A resposta da IA conta, menos a promessa.
      ('app.proxima_acao_calcular(uuid, timestamptz)',
       'where m.direction = ''out'' and m.author_kind = ''human''',
       'where m.direction = ''out''
                                     -- 22/12/2026: a da IA também, menos a que passa a vez à equipe.
                                     and (m.author_kind = ''human''
                                          or (m.author_kind = ''bot_ai''
                                              and not exists (select 1 from public.ia_respostas p
                                                               where p.message_id = m.id
                                                                 and p.acao = ''passou_para_pessoa'')))', 1),
      -- 2. Quem está fora do jogo não tem próxima ação automática.
      ('app.proxima_acao_gravar(uuid, timestamptz)',
       'select * into n from app.proxima_acao_calcular(p_deal_id, p_agora) limit 1;',
       '-- 22/12/2026: concluído ou Parceiro não tem próxima ação automática.
  if app.fora_do_jogo(d.organization_id) is not null then
    if d.next_action is not null or d.next_action_at is not null then
      update public.deals set next_action = null, next_action_at = null where id = p_deal_id;
    end if;
    insert into public.proximas_acoes_automaticas as x
           (deal_id, regra, texto, em, motivo, autor, calculada_em, gravada_em)
    values (p_deal_id, app.fora_do_jogo(d.organization_id), '''', null, null, ''regra'', p_agora, p_agora)
    on conflict (deal_id) do update
      set regra = excluded.regra, texto = '''', em = null, motivo = null, autor = ''regra'',
          gravada_em = case when x.regra is distinct from excluded.regra then excluded.gravada_em else x.gravada_em end,
          manual_texto = null, manual_desde = null, calculada_em = excluded.calculada_em;
    return d.next_action is not null or d.next_action_at is not null;
  end if;

  select * into n from app.proxima_acao_calcular(p_deal_id, p_agora) limit 1;', 1),
      -- 3. O Parceiro não é negócio parado no Meu dia.
      ('public.meu_dia(uuid, integer)',
       'and app.cliente_concluido_em(o.id) is null',
       'and app.fora_do_jogo(o.id) is null', 1),
      -- 4. O quadro do Funil: o cartão diz por que não pede ação, e vai para o fim.
      ('public.pipeline_board(integer, boolean, uuid, text, integer, integer, integer, app.channel)',
       'select c.deal_id, c.stage_id, c.organization_name, c.next_action_at, c.next_action_state, c.card
      from app.deal_cards c',
       'select c.deal_id, c.stage_id, c.organization_name, c.next_action_at, c.next_action_state,
           c.card || jsonb_build_object(''parada'', j.parada) as card, j.parada
      from app.deal_cards c
      -- O que a rotina de cada minuto já gravou, e não a conta de novo em cada
      -- cartão: com 800 clientes, refazer a conta levava o quadro de 80 ms a 1,4 s.
      left join lateral (select x.regra as parada
                           from public.proximas_acoes_automaticas x
                          where x.deal_id = c.deal_id and c.next_action_at is null
                            and x.regra in (''concluido'', ''parceiro'')) j on true', 1),
      ('public.pipeline_board(integer, boolean, uuid, text, integer, integer, integer, app.channel)',
       'order by case v.next_action_state
                        when ''sem''      then 0',
       'order by case when v.parada is not null then 9 else 0 end,
                      case v.next_action_state
                        when ''sem''      then 0', 1)
    ) as x (funcao, de, para, vezes)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Em %, esperava % vez(es) o trecho "%" e achei %: nada foi trocado.', t.funcao, t.vezes, t.de, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  -- 5. Marcar ou tirar o Parceiro refaz a conta na próxima volta do relógio.
  execute $ddl$
create or replace function app.consultoria_proxima_acao()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.proximas_acoes_automaticas a
     set calculada_em = '-infinity'
    from public.deals d
   where d.id = a.deal_id
     and d.organization_id = case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
  return null;
end $$
  $ddl$;
  revoke all on function app.consultoria_proxima_acao() from public, anon, authenticated;
  drop trigger if exists consultoria_proxima_acao on public.consultoria;
  create trigger consultoria_proxima_acao
    after insert or update of tipo or delete on public.consultoria
    for each row execute function app.consultoria_proxima_acao();

  -- 6. A primeira arrumação: os negócios abertos de hoje.
  for v_id in
    select d.id from public.deals d
     where d.status in ('open'::app.deal_status, 'nurturing'::app.deal_status)
  loop
    perform app.proxima_acao_gravar(v_id);
  end loop;
end
$x$;

notify pgrst, 'reload schema';
