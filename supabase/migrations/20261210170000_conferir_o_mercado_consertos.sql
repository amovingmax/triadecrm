-- =====================================================================
-- Conferir o mercado da semana: os consertos da revisão (Imova, 10/12/2026)
-- =====================================================================
-- Pedido do dono (10/12): "Sim, corrija os sete", depois da revisão de qualidade
-- de 20261210140000. Aqui, a parte do banco:
--
--   1. Lembrete no fim de semana: o aviso no celular sai também no sábado e no
--      domingo às 8h (antes saía só na segunda e na quinta às 8h, e o de segunda
--      chegava depois do motor das 06h55, quando as vantagens já tinham voltado).
--   4. Cobrança só quando é verdade: `app.mercado_conferencia_pendente` faz a
--      mesma conta do motor (`app.mercado_amostra_em_dia`) para a PRÓXIMA coleta
--      (segunda ou quinta, 6h). A conferência de uma semana ainda vale na quinta da
--      semana seguinte: na segunda depois de uma semana conferida, nada de cobrança.
--      O "Para decidir", o aviso e a tela usam essa conta, com o mesmo prazo (o dia
--      antes da coleta) e o nome do dia ("domingo, 13/12").
--   7. As 3 vantagens restauradas em 10/12 ganham no histórico o evento que a
--      renovação automática teria gravado: o pacote de prova, os números e o hash
--      (guardar 5 anos, CDC art. 27); e a vantagem deixa de carregar o motivo velho
--      ("renovacao_negada: ...") e passa a comparar a próxima coleta com os números
--      de 10/12, como numa renovação.
--
-- A regra do motor não muda. A IA que atende e o worker não mudam. Na KOMUNE
-- não faz nada.
--
-- COMO DESFAZER: reaplicar `public.mercado_amostra_da_semana`, `public.para_decidir`,
-- `app.avisos_catalogo` e `app.mercado_conferir_avisar` de 20261210140000;
-- select cron.schedule('mercado_conferir_aviso', '0 11 * * 1,4', ...); drop das
-- funções `app.mercado_conferencia_pendente(timestamptz)`,
-- `app.mercado_dia_da_semana(date)` e `app.mercado_dia_e_data(date)`. O evento do
-- histórico fica (o histórico só aceita acréscimo).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O mercado é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- A conta da próxima coleta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.mercado_dia_da_semana(p_dia date)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'])
         [extract(isodow from p_dia)::int]
$$;
comment on function app.mercado_dia_da_semana(date) is
  'O nome curto do dia da semana em português ("segunda", "domingo"). Nulo para data nula.';

create or replace function app.mercado_dia_e_data(p_dia date)
returns text
language sql
immutable
set search_path = ''
as $$
  select app.mercado_dia_da_semana(p_dia) || ', ' || to_char(p_dia, 'DD/MM')
$$;
comment on function app.mercado_dia_e_data(date) is
  '"domingo, 13/12": o dia da semana e a data, para os prazos da conferência do mercado. Nulo para data nula.';

create or replace function app.mercado_conferencia_pendente(p_agora timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_local    timestamp := p_agora at time zone 'America/Fortaleza';
  v_hoje     date := (p_agora at time zone 'America/Fortaleza')::date;
  v_coleta   date;
  v_precisa  date;
  v_semana   date;
  v_pendente boolean;
begin
  -- A próxima coleta (segunda e quinta; começa às 6h e o motor decide por volta das
  -- 06h55): a de hoje ainda vale até as 6h.
  select d::date into v_coleta
    from generate_series(v_hoje::timestamp, (v_hoje + 7)::timestamp, interval '1 day') d
   where extract(isodow from d) in (1, 4)
     and (d::date > v_hoje or v_local::time < time '06:00')
   order by d
   limit 1;
  -- A mesma conta de `app.mercado_amostra_em_dia`, feita no dia da coleta: um item
  -- conferido de verdade (certo ou errado) na semana da coleta ou na anterior; antes
  -- da primeira conferência da história, a folga enquanto a primeira amostra vale.
  v_precisa := date_trunc('week', v_coleta::timestamp)::date - 7;
  if not exists (select 1 from public.mercado_conferencias c where c.ok is not null) then
    v_pendente := coalesce((select min(c.vence_em) from public.mercado_conferencias c), v_coleta) < v_coleta;
  else
    v_pendente := not exists (select 1 from public.mercado_conferencias c
                               where c.semana >= v_precisa and c.ok is not null);
  end if;
  -- A amostra que ainda dá para conferir e que conta para essa coleta.
  select max(c.semana) into v_semana
    from public.mercado_conferencias c
   where c.semana >= v_precisa and c.vence_em >= v_hoje;
  return jsonb_build_object(
    'pendente', v_pendente,
    'proxima_coleta', v_coleta,
    'prazo', v_coleta - 1,
    'semana', v_semana,
    'itens', (select count(*) from public.mercado_conferencias c where c.semana = v_semana));
end $$;
comment on function app.mercado_conferencia_pendente(timestamptz) is
  'Falta conferir o mercado para as vantagens aprovadas continuarem valendo na próxima coleta (segunda ou quinta, 6h)? A mesma conta de app.mercado_amostra_em_dia, feita para o dia da coleta (Imova, 10/12/2026). Devolve pendente, proxima_coleta, prazo (o dia antes), a semana da amostra que conta e ainda vale, e quantos itens ela tem.';
revoke all on function app.mercado_dia_da_semana(date) from public, anon;
revoke all on function app.mercado_dia_e_data(date) from public, anon;
revoke all on function app.mercado_conferencia_pendente(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- A amostra na tela, com o prazo da próxima coleta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.mercado_amostra_da_semana()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_semana   date;
  v_pendente jsonb := app.mercado_conferencia_pendente();
begin
  if auth.uid() is null or not app.is_manager() then
    return null;
  end if;
  -- A desta semana; sem ela (antes do sorteio de segunda), a última que ainda vale.
  select coalesce(max(m.semana) filter (where m.semana = app.mercado_semana()),
                  max(m.semana) filter (where m.vence_em >= app.mercado_hoje()))
    into v_semana
    from public.mercado_conferencias m;
  return jsonb_build_object(
    'semana', v_semana,
    'em_dia', app.mercado_amostra_em_dia(),
    'pendente', (v_pendente ->> 'pendente')::boolean,
    'prazo', v_pendente ->> 'prazo',
    'proxima_coleta', v_pendente ->> 'proxima_coleta',
    'vence_em', (select min(m.vence_em) from public.mercado_conferencias m where m.semana = v_semana),
    'conferidos_na_semana', (select count(*) from public.mercado_conferencias m
                              where m.semana = v_semana and m.ok is not null),
    'aprovadas', (select count(*) from public.mercado_argumentos a where a.status = 'aprovado'),
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'estrato', m.estrato,
               'tipo', m.item_tipo,
               'fonte', coalesce(f.nome, m.fonte),
               'link', m.link,
               'resumo', m.resumo,
               'resposta', m.resposta,
               'valor_visto', m.valor_visto,
               'conferido_por', (select p.full_name from public.profiles p where p.id = m.conferido_por),
               'conferido_em', m.conferido_em)
             order by case m.estrato when 'B' then 0 when 'C' then 1 else 2 end, m.ordem)
        from public.mercado_conferencias m
        left join public.mercado_fontes f on f.id = m.fonte
       where m.semana = v_semana), '[]'::jsonb));
end $$;
comment on function public.mercado_amostra_da_semana() is
  'A amostra do mercado desta semana para a tela /anuncios/mercado-da-semana (Imova, 10/12/2026): cada item com o link, o que o CRM guardou e a resposta, primeiro os que sustentam vantagens; se falta conferir para a próxima coleta (pendente), o prazo e o dia da coleta; quantas vantagens estão aprovadas. Admin, gestor e SDR; outro papel recebe nulo.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- Para decidir: o grupo do mercado só quando falta para a próxima coleta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.para_decidir()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v jsonb;
  -- Quem pode decidir o quê (a tela de cada grupo e a função que decide).
  v_admin  boolean := app.is_admin();
  v_gestao boolean := app.admin_ou_gestor();
  v_hoje   date := (now() at time zone 'America/Fortaleza')::date;
begin
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('total', 0, 'grupos', '[]'::jsonb);
  end if;

  with
  -- Uma linha por coisa a decidir: o grupo, quando nasceu, de quem é (`chave`:
  -- a conversa, o lote, o terreno ou o imóvel), o nome, um detalhe e o endereço.
  itens as (
    select 1 as ordem, 'pergunta_ia' as tipo, d.criado_em as em,
           d.conversation_id::text as chave,
           app.chamado_primeiro_nome(c.peer_nome) as nome, null::text as detalhe,
           app.caminho_da_conversa(d.conversation_id) as link, true as lista
      from public.ia_decisoes d
      join public.conversations c on c.id = d.conversation_id
     where v_admin
       and d.situacao in ('aberta', 'consultando')
       and app.diario_com_quem(d.conversation_id) <> 'teste'
    union all
    select 2, 'visita', v.criado_em, v.conversation_id::text,
           app.chamado_primeiro_nome(c.peer_nome), null,
           app.caminho_da_conversa(v.conversation_id), true
      from public.visita_pedidos v
      join public.conversations c on c.id = v.conversation_id
     where v_admin
       and v.situacao = 'pendente'
       and app.diario_com_quem(v.conversation_id) <> 'teste'
    union all
    select 3, 'etapa', s.criada_em, s.conversation_id::text,
           app.chamado_primeiro_nome(c.peer_nome), 'para ' || st.name,
           app.caminho_da_conversa(s.conversation_id), true
      from public.funil_sugestoes s
      join public.conversations c on c.id = s.conversation_id
      left join public.stages st on st.id = s.para_etapa
     where s.situacao = 'aberta'
       and app.diario_com_quem(s.conversation_id) <> 'teste'
    union all
    -- (10/12) A conferência do mercado da semana: só quando, sem ela, as vantagens
    -- aprovadas voltariam na próxima coleta (`app.mercado_conferencia_pendente`).
    -- O nome é o prazo ("domingo, 13/12"), que a tela mostra na segunda linha.
    select 4, 'mercado',
           (select min(m.sorteado_em) from public.mercado_conferencias m
             where m.semana = (x.p ->> 'semana')::date),
           x.p ->> 'semana', app.mercado_dia_e_data((x.p ->> 'prazo')::date), null,
           '/anuncios/mercado-da-semana', false
      from (select app.mercado_conferencia_pendente() as p) x
     where (x.p ->> 'pendente')::boolean and x.p ->> 'semana' is not null
    union all
    select 5, 'vantagens', g.criado_em, g.imovel_codigo, g.imovel_codigo, null,
           '/anuncios/vantagens', false
      from public.mercado_argumentos g
     where v_gestao
       and g.status = 'proposto'
       and g.valido_ate >= v_hoje
    union all
    select 6, 'oportunidades', o.enfileirado_em, o.id::text, null, null,
           '/anuncios/oportunidades?aba=melhores', false
      from public.mercado_oportunidades o
     where o.situacao = 'aberta'
       and coalesce((app.oportunidade_prova(o.anuncio_id) ->> 'melhor')::boolean, false)
    union all
    select 7, 'lotes', l.criado_em, l.id::text, split_part(l.nome, ' · ', 1), null,
           '/ligar?lote=' || l.id, true
      from public.lotes_de_clientes l
      join public.anuncios a on a.id = l.anuncio_id
     where l.feito_por = 'prospeccao' and l.excluido_em is null
       and a.situacao = 'no_ar' and a.excluido_em is null
       and not exists (select 1 from public.lotes_de_clientes_envios e where e.lote_id = l.id)
    union all
    select 8, 'construtoras', r.feito_em, a.id::text, a.codigo, null,
           '/anuncios/' || a.id, true
      from public.terreno_roteiro r
      join public.anuncios a on a.id = r.anuncio_id
     where r.situacao = 'pronto' and app.terreno_grande(a.id)
       and a.situacao = 'no_ar' and a.excluido_em is null
       and not exists (select 1 from public.terreno_compradoras t where t.anuncio_id = a.id)
    union all
    select 9, 'regua', f.criada_em, f.id::text, null, null, '/agentes/temperatura', false
      from public.funil_regua_sugestoes f
     where v_gestao
       and f.situacao = 'aberta'
    union all
    select 10, 'notas', n.criado_em, n.id::text, null, null, '/ia?aba=caderno', false
      from public.ia_notas_sugeridas n
     where n.situacao = 'sugerida'
       and n.criado_em > now() - interval '30 days'
  ),
  -- Uma linha por conversa, lote ou terreno (duas perguntas na mesma conversa
  -- são um lugar só para abrir).
  lugares as (
    select i.ordem, i.tipo, i.chave, min(i.em) as em,
           (array_agg(i.nome order by i.em))[1] as nome,
           (array_agg(i.detalhe order by i.em))[1] as detalhe,
           (array_agg(i.link order by i.em))[1] as link,
           bool_and(i.lista) as lista
      from itens i
     group by i.ordem, i.tipo, i.chave
  ),
  grupos as (
    select i.ordem, i.tipo, count(*) as n, min(i.em) as desde,
           (select count(*) from lugares l where l.tipo = i.tipo) as pessoas,
           -- Os nomes, do mais antigo para o mais novo (até 3), um por lugar.
           (select coalesce(jsonb_agg(y.nome order by y.em), '[]'::jsonb)
              from (select l.nome, l.em from lugares l
                     where l.tipo = i.tipo and l.nome is not null
                     order by l.em limit 3) y) as nomes,
           -- Cada lugar com o seu endereço (até 10), só nos grupos em que cada um
           -- se decide num lugar próprio.
           (select coalesce(jsonb_agg(jsonb_build_object(
                     'nome', y.nome, 'detalhe', y.detalhe, 'desde', y.em, 'link', y.link)
                     order by y.em), '[]'::jsonb)
              from (select l.* from lugares l
                     where l.tipo = i.tipo and l.lista
                     order by l.em limit 10) y) as itens,
           (select l.link from lugares l where l.tipo = i.tipo order by l.em limit 1) as link
      from itens i
     group by i.ordem, i.tipo
  )
  select jsonb_build_object(
           'total', coalesce((select sum(g.n) from grupos g), 0),
           'grupos', coalesce((select jsonb_agg(jsonb_build_object(
                                        'tipo', g.tipo, 'n', g.n, 'pessoas', g.pessoas,
                                        'desde', g.desde, 'nomes', g.nomes,
                                        'link', g.link, 'itens', g.itens)
                                      order by g.ordem)
                                 from grupos g), '[]'::jsonb))
    into v;
  return v;
end
$function$
$ddl$;
  execute $ddl$
comment on function public.para_decidir() is
  'Para decidir, num lugar só (09/12/2026, conserto da revisão no mesmo dia; conferir o mercado da semana desde 10/12, só quando falta para a próxima coleta): o que os agentes prepararam e espera alguém da equipe, agrupado, com cada lugar e o seu endereço, para o bloco do Meu dia. Só Imova; cada grupo só para quem pode decidi-lo.'
$ddl$;

  -- -------------------------------------------------------------------
  -- O catálogo e o aviso
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.avisos_catalogo()
 RETURNS TABLE(tipo text, nome text, descricao text, ordem integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $$
  select v.tipo, v.nome, v.descricao, v.ordem
    from (values
      ('mensagem',        'Mensagem nova',              'Quando um cliente ou parceiro escreve no WhatsApp.',            1, null),
      ('transferencia',   'Conversa transferida',       'Quando alguém passa uma conversa para você.',                   2, null),
      ('compromisso',     'Compromisso marcado',        'Quando alguém marca uma reunião ou visita para você.',          3, null),
      ('lembrete',        'Lembrete de compromisso',    '30 minutos antes de cada reunião ou visita sua.',               4, null),
      ('atrasada',        'Resposta atrasada',          'Quando uma conversa espera a nossa resposta há 24 horas.',      5, null),
      ('resumo',          'Resumo das 8h',              'Um aviso por manhã com o que espera você no dia.',              6, null),
      ('lote',            'Lote para ligar',            'Quando a gestão monta ou passa um lote de ligações para você.', 7, 'komune'),
      ('reuniao_robo',    'Reunião marcada pelo robô',  'Quando o robô marca uma reunião com um parceiro seu.',          8, 'komune'),
      ('publicado',       'Parceiro publicado',         'Quando um parceiro seu é publicado na Komune.',                 9, 'komune'),
      ('ligando',         'Cliente ligando',            'Na hora em que um cliente liga pelo WhatsApp, enquanto toca.', 10, 'imova'),
      ('ligacao_perdida', 'Ligação perdida',            'Quando um cliente liga pelo WhatsApp e ninguém atende.',       11, 'imova'),
      ('lead_portal',     'Lead novo dos portais',      'Quando alguém escreve num anúncio do ZAP, do Viva Real ou da OLX.', 12, 'imova'),
      ('espera',          'Cliente esperando resposta', 'Quando um cliente espera a nossa resposta há 15 minutos de trabalho. Antes da primeira resposta, todos que atendem são avisados; depois, quem atende a conversa.', 13, 'imova'),
      ('espera_gestao',   'Cliente esperando há 1 hora', 'Para admin e gestor: quando um cliente espera a nossa resposta há 1 hora de trabalho, com o nome de quem atende.', 14, 'imova'),
      ('visita_pedida',   'Pedido de visita',           'Para admin: quando a IA combina uma visita presencial com um cliente e ela espera a sua aprovação.', 15, 'imova'),
      ('decisao_pedida',  'Decisão para a IA',          'Para admin: quando um cliente faz uma proposta ou pergunta o que só a Imova decide, e a IA espera a sua resposta para responder a ele.', 16, 'imova'),
      ('cliente_quente',  'Cliente quente',             'Para admin: quando um cliente fica quente no Funil, ou volta a escrever depois de a conversa ser concluída. No máximo um por dia para cada cliente.', 17, 'imova'),
      ('oportunidade',    'Oportunidade de captação',   'Para admin: quando a coleta de mercado traz terreno pedindo bem menos por m² que os parecidos, que vale a Imova procurar. No máximo duas vezes por semana.', 18, 'imova'),
      ('vantagem',        'Vantagem para aprovar',      'Para admin: quando o Cientista propõe uma vantagem nova para um imóvel nosso, ou uma já aprovada volta para aprovação e a IA para de usar. Depois da coleta, no máximo um aviso a cada 12 horas.', 19, 'imova'),
      ('mercado',         'Conferir o mercado da semana', 'Para admin e gestor: às 8h de segunda, quinta, sábado e domingo, só quando falta conferir 1 anúncio da amostra para as vantagens aprovadas continuarem valendo na próxima coleta.', 20, 'imova')
    ) as v (tipo, nome, descricao, ordem, empresa)
   where v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1);
$$;
revoke all on function app.avisos_catalogo() from public, anon, authenticated;
create or replace function app.mercado_conferir_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hoje   date := (p_agora at time zone 'America/Fortaleza')::date;
  v        jsonb := app.mercado_conferencia_pendente(p_agora);
  v_aprov  integer;
  v_quem   text;
  v_n      integer;
begin
  if not coalesce((v ->> 'pendente')::boolean, false) or v ->> 'semana' is null then
    return 0;
  end if;
  select count(*) into v_aprov from public.mercado_argumentos a where a.status = 'aprovado';
  v_quem := case v_aprov when 0 then 'as vantagens que vocês aprovarem voltam'
                         when 1 then 'a vantagem aprovada volta'
                         else 'as ' || v_aprov || ' vantagens aprovadas voltam' end;
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, criado_em)
  select t.id, 'mercado',
         'mercado:' || to_char(v_hoje, 'YYYYMMDD') || ':' || t.id,
         'Conferir o mercado da semana: abra 1 dos ' || (v ->> 'itens') || ' anúncios sorteados e diga se o preço e a área conferem, até '
           || app.mercado_dia_e_data((v ->> 'prazo')::date) || '. Sem isso, ' || v_quem
           || ' para aprovação na coleta de ' || app.mercado_dia_da_semana((v ->> 'proxima_coleta')::date) || '.',
         '/anuncios/mercado-da-semana', p_agora
    from public.team_directory t
   where t.is_active and t.role in ('admin', 'gestor')
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function app.mercado_conferir_avisar(timestamptz) is
  'O aviso "Conferir o mercado da semana" (Imova, 10/12/2026): para admin e gestor ativos, às 8h de segunda, quinta, sábado e domingo (cron mercado_conferir_aviso), só se falta conferir para as vantagens aprovadas continuarem valendo na próxima coleta (app.mercado_conferencia_pendente) e há amostra que conta. Um por pessoa por dia; quem desligou o tipo "mercado" não recebe. Devolve quantos avisos entraram na fila.';
revoke all on function app.mercado_conferir_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 7. As restauradas de 10/12 com o registro de uma renovação
  -- -------------------------------------------------------------------
  with ultimo as (
    select distinct on (e.argumento_id) e.argumento_id, e.evento, e.motivo
      from public.mercado_argumento_eventos e
     order by e.argumento_id, e.id desc
  ), alvo as (
    select a.id, a.numeros, a.ultima_versao_numeros, a.texto, a.prova, a.hash_dados
      from public.mercado_argumentos a
      join ultimo u on u.argumento_id = a.id
     where a.status = 'aprovado'
       and u.evento = 'aprovado'
       and u.motivo like 'restaurada em 10/12/2026:%'
  ), feitas as (
    update public.mercado_argumentos a
       set motivo_status = null,
           ultima_versao_numeros = a.numeros,
           ultima_versao_em = case when a.numeros is distinct from a.ultima_versao_numeros
                                   then now() else a.ultima_versao_em end,
           renovado_em = now(),
           atualizado_em = now()
      from alvo v
     where a.id = v.id
    returning a.id
  )
  insert into public.mercado_argumento_eventos (argumento_id, evento, status_antes, status_depois,
                                                 numeros_antes, numeros_depois, texto, prova, hash_dados, motivo)
  select v.id, 'renovado', 'aprovado', 'aprovado', v.ultima_versao_numeros, v.numeros, v.texto, v.prova,
         v.hash_dados,
         'complemento da restauração de 10/12/2026: o pacote de prova e os números da coleta de 10/12, que a IA usa desde a restauração'
    from alvo v
    join feitas f on f.id = v.id;

  -- -------------------------------------------------------------------
  -- 1. O aviso também no sábado e no domingo
  -- -------------------------------------------------------------------
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('mercado_conferir_aviso', '0 11 * * 0,1,4,6', $cron$select app.mercado_conferir_avisar()$cron$);
  end if;
end
$imova$;
