-- =====================================================================
-- A retomada grátis sai de segunda a sábado, das 8h às 20h (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: das retomadas do dia 1 que não saíram, 18 foram "sem horário
-- permitido nas 24 horas". O texto saía de 20 a 23 horas depois da resposta da IA e só no
-- horário dos MODELOS (segunda a sexta 8h–19h, sábado 10h–12h): quem escrevia na sexta à
-- noite ou no sábado nunca era chamado de volta. Mas o texto do dia 1 é uma mensagem comum
-- numa conversa aberta, sem custo, que a porteira já deixa sair a qualquer hora.
--
-- Decisões do dono (29/12): só a grátis melhora (nada de modelo pago nos outros dias);
-- segunda a sábado, das 8h às 20h, nunca domingo nem feriado; vale também para os frios.
--
-- O QUE MUDA:
--   1. O texto do dia 1 (e o adiantado do cliente quente) usa `app.janela_de_falar`
--      (`conversa.horario`) no lugar da janela dos modelos, no plano e na hora de sair.
--   2. Quando as 20–23 horas caem fora do horário, ele sai no último horário permitido
--      antes de a conversa fechar, se já passaram 4 horas da resposta da IA. O cliente de
--      sábado de manhã é chamado no sábado às 19h30, em vez de nunca.
--
-- O QUE NÃO MUDA: uma retomada por silêncio, quem a IA não chama (equipe falou, visita ou
-- decisão pendente, sem interesse), o texto que a IA escreve, os modelos dos outros dias e
-- a KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: update public.app_settings set value = '{"de":"08:00","ate":"19:00"}'
--   where key = 'conversa.horario' (o sábado inteiro continua).
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'A retomada é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
create or replace function app.janela_de_falar(p_em timestamptz default now())
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  select case when app.hora_de_falar(p_em) then jsonb_build_object('aberta', true, 'abre_em', null)
              else jsonb_build_object('aberta', false, 'abre_em',
                     -- De 15 em 15 minutos, até 6 dias: cobre domingo com feriado colado.
                     (select min(g.em)
                        from generate_series(date_trunc('hour', p_em), p_em + interval '6 days', interval '15 minutes') g(em)
                       where g.em > p_em and app.hora_de_falar(g.em))) end
$f$;
comment on function app.janela_de_falar(timestamptz) is
  'Se dá para puxar assunto agora numa conversa aberta e, se não, quando abre (Imova, 29/12/2026). Mesma forma de app.janela_do_canal; as horas são as de app.hora_de_falar.';
revoke all on function app.janela_de_falar(timestamptz) from public, anon, authenticated;

create or replace function app.ultima_hora_de_falar(p_de timestamptz, p_ate timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $f$
  select max(g.em)
    from generate_series(date_trunc('hour', p_de), p_ate, interval '15 minutes') g(em)
   where g.em >= p_de
     and app.hora_de_falar(g.em) and app.hora_de_falar(g.em + interval '29 minutes')
$f$;
comment on function app.ultima_hora_de_falar(timestamptz, timestamptz) is
  'O último horário permitido entre dois momentos, com meia hora de folga antes de fechar (Imova, 29/12/2026). Nulo = nenhum.';
revoke all on function app.ultima_hora_de_falar(timestamptz, timestamptz) from public, anon, authenticated;
  $ddl$;

  for t in
    select * from (values
      ('app.ia_retomada_plano(uuid, timestamptz)',
       E'    v_janela := app.janela_do_canal(c.channel, v_quando, v_resp);\n',
       E'    -- 29/12/2026: o texto é conversa aberta, sem custo: segunda a sábado, 8h às 20h.\n'
       || E'    v_janela := case when v_tipo = ''texto'' then app.janela_de_falar(v_quando)\n'
       || E'                     else app.janela_do_canal(c.channel, v_quando, v_resp) end;\n'),
      ('app.ia_retomada_plano(uuid, timestamptz)',
       E'        v_janela := app.janela_do_canal(c.channel, v_antes, v_resp);\n',
       E'        v_janela := app.janela_de_falar(v_antes);\n'),
      ('app.ia_retomada_plano(uuid, timestamptz)',
       E'    -- O cliente quente no Funil (30/11/2026): o mesmo texto do dia 1, mais cedo.',
       E'    -- 29/12/2026: não cabe de 20 a 23 horas depois (domingo, feriado, madrugada): o\n'
       || E'    -- último horário permitido antes disso, com 4 horas da resposta da IA.\n'
       || E'    if v_tipo = ''texto'' and (v_quando is null or v_quando >= v_expira) then\n'
       || E'      v_antes := app.ultima_hora_de_falar(greatest(v_inicio + interval ''4 hours'', v_ultima + v_interv), v_expira);\n'
       || E'      if v_antes >= p_agora then\n'
       || E'        v_quando := v_antes;\n'
       || E'      elsif v_antes is not null and p_agora < v_expira and app.hora_de_falar(p_agora) then\n'
       || E'        v_quando := p_agora;\n'
       || E'      end if;\n'
       || E'      if v_quando < v_expira then\n'
       || E'        v_devida := least(v_devida, v_quando);\n'
       || E'      end if;\n'
       || E'    end if;\n'
       || E'    -- O cliente quente no Funil (30/11/2026): o mesmo texto do dia 1, mais cedo.'),
      -- A rodada só olhava quem está calado há 20 horas: o último horário pode ser antes.
      ('app.ia_retomadas_rodar(timestamptz)',
       E'  v_min := case when v_dias[1] = 1 then app.ia_retomada_horas(v_cfg, ''texto_de_horas'', 20)\n',
       E'  -- 29/12/2026: desde 4 horas, por causa do último horário permitido. Quem ainda não\n'
       || E'  -- chegou na hora só espera: o plano é que diz quando.\n'
       || E'  v_min := case when v_dias[1] = 1 then least(interval ''4 hours'', app.ia_retomada_horas(v_cfg, ''texto_de_horas'', 20))\n'),
      -- O pulo da regra de todos continua gravado só na hora de sempre.
      ('app.ia_retomadas_rodar(timestamptz)',
       E'    select c.id, c.last_inbound_at <= p_agora - v_min as de_todos\n',
       E'    select c.id, c.last_inbound_at <= p_agora - v_min as de_todos,\n'
       || E'           c.last_inbound_at <= p_agora - app.ia_retomada_horas(v_cfg, ''texto_de_horas'', 20) as ja_deu\n'),
      ('app.ia_retomadas_rodar(timestamptz)',
       E'    for p in select * from jsonb_array_elements(coalesce(v_plano -> ''pular'', ''[]''::jsonb)) loop\n',
       E'    for p in select * from jsonb_array_elements(coalesce(v_plano -> ''pular'', ''[]''::jsonb)) where x.ja_deu loop\n'),
      ('public.ia_retomada_dizer(uuid, text, jsonb, bigint, text)',
       E'    v_janela := app.janela_do_canal(c.channel, now(),\n'
       || E'                                    c.organization_id is not null and app.ja_respondeu(c.organization_id));\n',
       E'    v_janela := app.janela_de_falar(now());\n')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$imova$;
