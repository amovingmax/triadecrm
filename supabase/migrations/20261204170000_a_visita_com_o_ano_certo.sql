-- =====================================================================
-- A visita com o ano certo (Imova, 04/12/2026)
--
-- No ensaio de 04/12 com o caderno novo da visita, a IA anotou o pedido
-- "sexta às 15h" como 27/11/2025 em vez de 27/11/2026 (1 vez em 3; a
-- mensagem ao cliente estava certa). A porta da IA descartava todo dia no
-- passado, e com ele a hora: o aviso aos admins chegava sem dia e sem hora,
-- só com "sexta às 15h" escrito. Pedido do dono: "corrige o erro do ano na
-- data da visita".
--
-- O QUE MUDA: `app.visita_dia_com_o_ano_certo(dia, hoje)`. Se o dia que a IA
-- anotou não cai entre hoje e os próximos 60 dias, o mesmo dia e mês no ano
-- anterior, no deste ano ou no seguinte, o que cair nesse intervalo, é o dia
-- certo (60 dias é menos de um ano: só um ano pode servir). Nenhum serve: nulo,
-- como antes. A porta da IA (`public.ia_atendente_pedir_visita`) passa a usar
-- essa conta; o resto dela não muda.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `public.ia_atendente_pedir_visita` como está em
-- 20261125180000 (o bloco "Dia no passado ou longe demais") e depois
-- `drop function app.visita_dia_com_o_ano_certo(date, date);`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A visita com o ano certo é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O dia com o ano certo
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.visita_dia_com_o_ano_certo(p_data date, p_hoje date)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ano int;
  v_dia date;
begin
  if p_data is null or p_hoje is null then
    return null;
  end if;
  if p_data between p_hoje and p_hoje + 60 then
    return p_data;
  end if;
  for v_ano in extract(year from p_hoje)::int - 1 .. extract(year from p_hoje)::int + 1 loop
    begin
      v_dia := make_date(v_ano, extract(month from p_data)::int, extract(day from p_data)::int);
    exception when datetime_field_overflow then
      -- 29 de fevereiro num ano que não tem.
      v_dia := null;
    end;
    if v_dia between p_hoje and p_hoje + 60 then
      return v_dia;
    end if;
  end loop;
  return null;
end $$;
comment on function app.visita_dia_com_o_ano_certo(date, date) is
  'O dia da visita que a IA anotou, com o ano certo (Imova, 04/12/2026): dentro de hoje a hoje + 60 dias fica como está; fora, o mesmo dia e mês no ano anterior, neste ou no seguinte, o que cair nesse intervalo; nenhum, nulo.';
revoke all on function app.visita_dia_com_o_ano_certo(date, date) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A porta da IA usa o dia com o ano certo
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_atendente_pedir_visita(
  p_conversation_id uuid, p_em_resposta_a uuid, p_imovel_codigo text,
  p_data date default null, p_periodo text default null, p_como_disse text default null,
  p_ai_run_id bigint default null, p_prompt_version text default null,
  p_hora time default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c         public.conversations%rowtype;
  v_anuncio uuid := app.agenda_anuncio_do_codigo(p_imovel_codigo);
  v_codigo  text;
  v_hoje    date := (now() at time zone 'America/Fortaleza')::date;
  v_data    date := p_data;
  -- Hora fora do horário de visita (antes das 6h, depois das 22h): a IA leu errado.
  v_hora    time := case when p_hora between '06:00'::time and '22:00'::time then p_hora end;
  v_periodo text := case when p_periodo in ('manha', 'tarde', 'noite') then p_periodo end;
  v_disse   text := left(nullif(btrim(regexp_replace(coalesce(p_como_disse, ''), '\s+', ' ', 'g')), ''), 120);
  v_id      uuid;
begin
  select * into c from public.conversations where id = p_conversation_id;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;
  if v_anuncio is not null then
    select a.codigo into v_codigo from public.anuncios a where a.id = v_anuncio;
  end if;
  -- O ano errado (04/12/2026): o dia e o mês certos com o ano trocado viram o dia
  -- certo. Dia que nem assim cai entre hoje e os próximos 60 dias: a IA contou
  -- errado; fica o que o cliente disse.
  v_data := app.visita_dia_com_o_ano_certo(v_data, v_hoje);
  -- Sem dia, a hora sozinha não diz nada.
  if v_data is null then
    v_hora := null;
  end if;
  -- Com a hora, o período sai dela.
  if v_hora is not null then
    v_periodo := case when v_hora < '12:00'::time then 'manha'
                      when v_hora < '18:00'::time then 'tarde'
                      else 'noite' end;
  end if;

  update public.visita_pedidos
     set situacao = 'substituida', decidido_em = now()
   where conversation_id = p_conversation_id and situacao = 'pendente';

  insert into public.visita_pedidos (conversation_id, organization_id, anuncio_id, imovel_codigo,
                                     data, periodo, hora, como_disse, em_resposta_a, ai_run_id, prompt_version)
  values (p_conversation_id, c.organization_id, v_anuncio, coalesce(v_codigo, nullif(btrim(p_imovel_codigo), '')),
          v_data, v_periodo, v_hora, v_disse, p_em_resposta_a, p_ai_run_id, left(p_prompt_version, 60))
  returning id into v_id;

  return jsonb_build_object('ok', true, 'pedido_id', v_id, 'anuncio_id', v_anuncio, 'data', v_data,
                            'hora', to_char(v_hora, 'HH24:MI'));
end $$;
comment on function public.ia_atendente_pedir_visita(uuid, uuid, text, date, text, text, bigint, text, time) is
  'Porta do worker de IA (Imova, 24 e 25/11/2026): grava o pedido de visita presencial que a IA combinou (imóvel, dia, período ou hora exata, como o cliente disse) para os admins aprovarem. Um pedido aberto por conversa: o novo substitui o anterior. Dia com o ano trocado volta ao ano certo (04/12/2026); dia que nem assim cai entre hoje e os próximos 60 dias vira nulo; hora fora de 6h–22h também.';
revoke all on function public.ia_atendente_pedir_visita(uuid, uuid, text, date, text, text, bigint, text, time) from public, anon, authenticated;
grant execute on function public.ia_atendente_pedir_visita(uuid, uuid, text, date, text, text, bigint, text, time) to service_role;
  $ddl$;
end
$imova$;
