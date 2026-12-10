-- =====================================================================
-- Conferir o mercado da semana (Imova, 10/12/2026)
-- =====================================================================
-- Pedido do dono (10/12): "Quero a opção 1". As vantagens aprovadas voltavam
-- sozinhas para aprovação a cada coleta (segunda e quinta) com o motivo
-- `amostra_semanal_sem_conferencia`: a regra do motor (20261119164000) só deixa
-- uma vantagem aprovada se renovar quando a equipe conferiu algum anúncio da
-- amostra da semana (`app.mercado_amostra_em_dia`). A amostra é sorteada toda
-- segunda (20 itens), mas a conferência nunca ganhou tela: 60 itens sorteados
-- em 3 semanas, nenhum conferido. Em 10/12, às 06h55, as 3 aprovadas de 09/12
-- (TE0007 ×2 e TE0006) voltaram e a IA ficou sem vantagem.
--
--   1. `public.mercado_amostra_da_semana()`: a amostra desta semana para a tela
--      /anuncios/mercado-da-semana (admin, gestor e SDR, os mesmos que podem
--      responder por `public.mercado_conferir`), primeiro os anúncios que
--      sustentam vantagens (estrato B).
--   2. "Para decidir" do Meu dia ganha o grupo `mercado` enquanto ninguém
--      conferiu nada da amostra desta semana.
--   3. Aviso no celular (tipo novo `mercado`, desligável) para admin e gestor,
--      segunda e quinta às 8h de Natal, se a amostra desta semana ainda não tem
--      nenhuma conferência (`app.mercado_conferir_avisar`, cron
--      `mercado_conferir_aviso`).
--   4. `app.mercado_texto_molde` passa a trocar o nome do mês como troca os
--      números: "novembro" por "dezembro" não é texto novo.
--   5. As vantagens que eram aprovadas e voltaram em 10/12 só pela amostra
--      (ou também pelo mês no texto) voltam para aprovadas, com o registro.
--
-- A regra do motor não muda. A IA que atende e o worker não mudam. Na KOMUNE
-- não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('mercado_conferir_aviso'); reaplicar
-- `app.mercado_texto_molde` de 20261119164000, `public.para_decidir` de
-- 20261209280000 e `app.avisos_catalogo`/`push_fila_tipo_check` de
-- 20261209100000; drop das funções `public.mercado_amostra_da_semana()` e
-- `app.mercado_conferir_avisar(timestamptz)`. As vantagens restauradas voltam
-- a proposto com `public.mercado_argumento_decidir(id, 'voltar', ...)`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O mercado é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A amostra da semana, para a tela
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
  v_semana date;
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
  'A amostra do mercado desta semana para a tela /anuncios/mercado-da-semana (Imova, 10/12/2026): cada item com o link, o que o CRM guardou e a resposta, primeiro os que sustentam vantagens; se a amostra está em dia (as aprovadas se renovam) e quantas vantagens estão aprovadas. Admin, gestor e SDR; outro papel recebe nulo.';
revoke all on function public.mercado_amostra_da_semana() from public, anon;
grant execute on function public.mercado_amostra_da_semana() to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. Para decidir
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
    -- (10/12) A conferência do mercado da semana: enquanto ninguém conferiu nenhum
    -- anúncio da amostra desta semana. Sem ela, as vantagens aprovadas voltam.
    select 4, 'mercado', min(m.sorteado_em), m.semana::text, null,
           'até ' || to_char(min(m.vence_em), 'DD/MM'), '/anuncios/mercado-da-semana', false
      from public.mercado_conferencias m
     where m.semana = app.mercado_semana() and m.vence_em >= v_hoje
       and not exists (select 1 from public.mercado_conferencias k
                        where k.semana = app.mercado_semana() and k.ok is not null)
     group by m.semana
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
  'Para decidir, num lugar só (09/12/2026, conserto da revisão no mesmo dia; conferir o mercado da semana desde 10/12): o que os agentes prepararam e espera alguém da equipe, agrupado, com cada lugar e o seu endereço, para o bloco do Meu dia. Só Imova; cada grupo só para quem pode decidi-lo.'
$ddl$;

  -- -------------------------------------------------------------------
  -- 3. O aviso no celular
  -- -------------------------------------------------------------------
  execute $ddl$
alter table app.push_fila drop constraint if exists push_fila_tipo_check;
alter table app.push_fila add constraint push_fila_tipo_check check (tipo = any (array[
  'mensagem', 'transferencia', 'compromisso', 'lembrete', 'atrasada', 'resumo', 'lote',
  'reuniao_robo', 'publicado', 'ligando', 'ligacao_perdida', 'lead_portal', 'espera',
  'espera_gestao', 'visita_pedida', 'decisao_pedida', 'cliente_quente', 'oportunidade', 'vantagem',
  'mercado']));
  $ddl$;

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
      ('mercado',         'Conferir o mercado da semana', 'Para admin e gestor: segunda e quinta às 8h, enquanto ninguém conferiu nenhum anúncio da amostra da semana. Sem essa conferência, as vantagens aprovadas voltam para aprovação.', 20, 'imova')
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
  v_semana date := date_trunc('week', v_hoje::timestamp)::date;
  v_n      integer;
  v_vence  date;
begin
  select count(*), min(m.vence_em) into v_n, v_vence
    from public.mercado_conferencias m
   where m.semana = v_semana and m.vence_em >= v_hoje;
  if v_n = 0 or exists (select 1 from public.mercado_conferencias k
                         where k.semana = v_semana and k.ok is not null) then
    return 0;
  end if;
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, criado_em)
  select t.id, 'mercado',
         'mercado:' || to_char(v_hoje, 'YYYYMMDD') || ':' || t.id,
         'Conferir o mercado da semana: abra 1 dos ' || v_n || ' anúncios sorteados e diga se o preço e a área conferem (até '
           || to_char(v_vence, 'DD/MM') || '). Sem isso, as vantagens aprovadas voltam para aprovação.',
         '/anuncios/mercado-da-semana', p_agora
    from public.team_directory t
   where t.is_active and t.role in ('admin', 'gestor')
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function app.mercado_conferir_avisar(timestamptz) is
  'O aviso "Conferir o mercado da semana" (Imova, 10/12/2026): para admin e gestor ativos, segunda e quinta às 8h (cron mercado_conferir_aviso), se a amostra desta semana existe e ninguém conferiu nenhum item dela. Um por pessoa por dia; quem desligou o tipo "mercado" não recebe. Devolve quantos avisos entraram na fila.';
revoke all on function app.mercado_conferir_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O mês no texto conta como número
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.mercado_texto_molde(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(btrim(coalesce(p_texto, '')), '[0-9]+([.,][0-9]+)*', '#', 'g'),
           '\m(janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\M',
           '@', 'gi')
$$;
comment on function app.mercado_texto_molde(text) is
  'O texto com cada número trocado por "#" e cada nome de mês por "@" (desde 10/12/2026): compara a frase aprovada com a renovada sem olhar os números nem o mês.';
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. As que voltaram hoje só pela amostra voltam para aprovadas
  -- -------------------------------------------------------------------
  with ultimo as (
    select distinct on (e.argumento_id) e.argumento_id, e.evento, e.motivo, e.em
      from public.mercado_argumento_eventos e
     order by e.argumento_id, e.id desc
  ), voltar as (
    select a.id, a.texto
      from public.mercado_argumentos a
      join ultimo u on u.argumento_id = a.id
     where a.status = 'proposto'
       and a.aprovado_em is not null and a.aprovado_numeros is not null
       and a.valido_ate >= app.mercado_hoje()
       and u.evento = 'voltou_para_aprovacao'
       and (u.em at time zone 'America/Fortaleza')::date = date '2026-12-10'
       and not exists (select 1 from unnest(string_to_array(u.motivo, ', ')) m
                        where m not in ('amostra_semanal_sem_conferencia', 'texto_mudou'))
       and (u.motivo not like '%texto_mudou%'
            or app.mercado_texto_molde(a.texto) = app.mercado_texto_molde(coalesce(a.aprovado_texto, a.texto)))
  ), feitas as (
    update public.mercado_argumentos a
       set status = 'aprovado'
      from voltar v
     where a.id = v.id
    returning a.id, a.texto
  )
  insert into public.mercado_argumento_eventos (argumento_id, evento, status_antes, status_depois, texto, motivo)
  select f.id, 'aprovado', 'proposto', 'aprovado', f.texto,
         'restaurada em 10/12/2026: tinha voltado só porque a conferência da amostra semanal ainda não tinha tela'
    from feitas f;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('mercado_conferir_aviso', '0 11 * * 1,4', $cron$select app.mercado_conferir_avisar()$cron$);
  end if;

  -- O primeiro aviso sai na publicação, se for de dia: a amostra desta semana vale até
  -- domingo, e na coleta de segunda as restauradas voltariam sem nenhuma conferência.
  if extract(hour from now() at time zone 'America/Fortaleza') between 8 and 19 then
    perform app.mercado_conferir_avisar();
  end if;
end
$imova$;
