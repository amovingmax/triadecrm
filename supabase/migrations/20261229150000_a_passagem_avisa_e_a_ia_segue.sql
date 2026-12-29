-- =====================================================================
-- A passagem avisa a equipe, cobra, e a IA segue atendendo (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: em dezembro a IA passou 27 conversas para a equipe e 8 ficaram
-- sem resposta humana. O aviso da passagem era só uma tarefa no Meu dia; o celular só
-- tocava 15 minutos depois, pela regra da espera, e a IA calava até a equipe escrever ou
-- por 24 horas. Decisões do dono (entrevista de 29/12):
--   · "Segue atendendo e cobra": depois de passar, a IA continua respondendo o resto;
--   · quem recebe: os admins, "os dois ao mesmo tempo";
--   · sem resposta em 30 minutos de expediente, cobra de novo;
--   · desconto e proposta continuam com a equipe (já era assim: `ia_decisoes`).
--
-- O QUE MUDA:
--   1. `app.ia_atende`: a conversa que a IA passou não a cala mais. Continua calada em
--      dois casos: o cliente pediu para falar com uma pessoa, e o orçamento de IA acabou
--      (ela só repetiria a passagem a cada mensagem). Quem parou a IA pelo ícone continua
--      mandando. Chave `segue_apos_passar` em `ia.atendente` (sem ela, como antes).
--   2. O AVISO NA HORA, tipo novo `passagem`: "Precisa de você · Sadra: quer comprar os 6
--      lotes…", para todos os admins. E UMA cobrança depois de `passagem_min` (30)
--      minutos de expediente sem retorno. Os degraus de 15 minutos e de 1 hora da espera
--      não repetem o mesmo assunto; as repetições de 4 horas e o lembrete da janela ficam.
--   3. A CONTA DO RETORNO (`app.retornos_da_ia`): desde esta migração, a IA responder
--      outra coisa não paga a passagem. Sem isto, com ela seguindo, a primeira resposta
--      dela apagaria a cobrança. Pagam: a equipe escrever, a decisão, "Já resolvi" e a
--      conversa concluída.
--   4. Uma tarefa "A IA passou o cliente para você" por cliente: a nova fecha a anterior.
--   5. A RETOMADA não chama quem espera um retorno nosso (antes, quem segurava era a IA
--      calada).
--   6. A pergunta e a proposta ("Decisão para a IA") lembram aos 30 minutos (era 60).
--
-- O QUE NÃO MUDA: o texto da IA, a porteira, os modelos, o worker, e a KOMUNE, onde esta
-- migração não faz nada.
--
-- COMO DESFAZER, sem migração: update public.app_settings set value = value
--   - 'segue_apos_passar' - 'segue_desde' where key = 'ia.atendente';
--   e, para calar o aviso, value - 'passagem_min' em 'primeira_resposta'.
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'A passagem que avisa é da Imova: nada muda neste banco.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. Os ajustes
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('ia.atendente', '{}'::jsonb, 'A IA que atende, só da Imova.')
  on conflict (key) do nothing;
  update public.app_settings
     set value = value || jsonb_build_object('segue_apos_passar', true, 'segue_desde', now())
   where key = 'ia.atendente' and not value ? 'segue_apos_passar';

  insert into public.app_settings (key, value, description)
  values ('primeira_resposta', '{}'::jsonb, 'Os minutos dos avisos de quem espera resposta.')
  on conflict (key) do nothing;
  update public.app_settings set value = value || '{"passagem_min": 30}'::jsonb
   where key = 'primeira_resposta' and not value ? 'passagem_min';

  insert into public.app_settings (key, value, description)
  values ('ia.decisao_lembrete', '{"minutos": [30], "depois_a_cada": 525600}'::jsonb,
          'De quantos em quantos minutos de expediente a pergunta da IA é cobrada dos admins.')
  on conflict (key) do update
    set value = public.app_settings.value || '{"minutos": [30]}'::jsonb;

  -- -------------------------------------------------------------------
  -- 2. Os tipos novos de aviso (quem os usa vem nas migrações seguintes)
  -- -------------------------------------------------------------------
  execute $ddl$
alter table app.push_fila drop constraint if exists push_fila_tipo_check;
alter table app.push_fila add constraint push_fila_tipo_check check (tipo = any (array[
  'mensagem', 'transferencia', 'compromisso', 'lembrete', 'atrasada', 'resumo', 'lote',
  'reuniao_robo', 'publicado', 'ligando', 'ligacao_perdida', 'lead_portal', 'espera',
  'espera_gestao', 'visita_pedida', 'decisao_pedida', 'cliente_quente', 'oportunidade',
  'vantagem', 'mercado', 'anuncio_parado', 'instagram', 'passagem', 'visita_resposta', 'robo_parado']));

-- O motivo da passagem pede silêncio da IA? (o cliente quer gente, ou não há orçamento)
create or replace function app.ia_passagem_cala(p_motivo text)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  select coalesce(p_motivo, '') ~* 'orçamento de IA'
      or coalesce(p_motivo, '') ~* '\m(falar|conversar|atendid[oa]|ligação|ligar) (com|por) (um |uma |o |a |algum |alguma )?(corretor|corretora|atendente|pessoa|humano|alguém|alguem|gente)\M'
$f$;
comment on function app.ia_passagem_cala(text) is
  'Depois de passar a conversa, a IA segue atendendo (Imova, 29/12/2026), menos quando o motivo é este: o cliente pediu uma pessoa, ou o orçamento de IA acabou.';
revoke all on function app.ia_passagem_cala(text) from public, anon, authenticated;

-- A passagem que ninguém da equipe respondeu, a primeira de cada conversa.
create or replace function app.passagens_devidas(p_agora timestamptz default now())
returns table (conversation_id uuid, resposta_id uuid, em timestamptz, motivo text, minutos numeric)
language sql
stable
security definer
set search_path = ''
as $f$
  select distinct on (r.conversation_id)
         r.conversation_id, r.resposta_id, r.em,
         nullif(btrim(coalesce(x.detalhes ->> 'motivo', '')), ''),
         app.minutos_no_expediente(r.em, p_agora)
    from app.retornos_da_ia(p_agora - interval '15 days', p_agora) r
    join public.ia_respostas x on x.id = r.resposta_id
    join public.conversations c on c.id = r.conversation_id
   where r.caminho = 'passou' and r.pago_em is null
     and c.arquivada_em is null and c.bloqueada_em is null
     and not (c.id = any (app.ia_conversas_de_teste()))
     and c.id is distinct from app.ia_conversa_de_treino()
     -- O pedido de visita tem o aviso dele (`visita_pedida`).
     and coalesce(x.detalhes ->> 'motivo', '') !~* '^visita'
     and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
   order by r.conversation_id, r.em
$f$;
comment on function app.passagens_devidas(timestamptz) is
  'As conversas que a IA passou para a equipe e ninguém respondeu (Imova, 29/12/2026): desde quando, por quê e quantos minutos de expediente. Base do aviso `passagem`.';
revoke all on function app.passagens_devidas(timestamptz) from public, anon, authenticated;

-- O aviso na hora e a cobrança, para todos os admins.
create or replace function app.avisos_push_varrer_passagens(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_cobrar numeric := nullif(app.primeira_resposta_config() ->> 'passagem_min', '')::numeric;
  v_desde  timestamptz := coalesce((app.ia_atendente_config() ->> 'segue_desde')::timestamptz, 'infinity');
  v_n      integer;
  v_c      integer := 0;
begin
  -- Sem a chave, o aviso está desligado.
  if v_cobrar is null then
    return 0;
  end if;

  -- Na hora: a passagem dos últimos 3 minutos. Vários motivos seguidos na mesma conversa
  -- são um aviso só a cada 30 minutos.
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select t.id, 'passagem', 'passagem:' || r.id || ':' || t.id,
         left('Precisa de você · ' || app.nome_da_conversa(r.conversation_id)
              || coalesce(': ' || nullif(btrim(r.detalhes ->> 'motivo'), ''), ''), 240),
         app.caminho_da_conversa(r.conversation_id), r.conversation_id
    from public.ia_respostas r
    join public.conversations c on c.id = r.conversation_id
   cross join public.team_directory t
   where r.acao = 'passou_para_pessoa'
     and r.criada_em > p_agora - interval '3 minutes' and r.criada_em <= p_agora
     and r.criada_em >= v_desde
     and coalesce(r.detalhes ->> 'motivo', '') !~* '^visita'
     and not (c.id = any (app.ia_conversas_de_teste()))
     and c.id is distinct from app.ia_conversa_de_treino()
     and t.is_active and t.role = 'admin'
     and not exists (select 1 from app.push_fila f
                      where f.conversa_id = r.conversation_id and f.pessoa_id = t.id
                        and f.tipo = 'passagem' and f.criado_em > p_agora - interval '30 minutes'
                        and f.chave <> 'passagem:' || r.id || ':' || t.id)
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;

  -- A cobrança, uma vez por espera, só no expediente.
  if app.minutos_no_expediente(p_agora - interval '1 minute', p_agora) > 0 then
    insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
    select t.id, 'passagem', 'passagem_cobranca:' || d.resposta_id || ':' || t.id,
           left('Ainda sem resposta, desde '
                || to_char(d.em at time zone 'America/Fortaleza',
                           case when (d.em at time zone 'America/Fortaleza')::date
                                     = (p_agora at time zone 'America/Fortaleza')::date
                                then 'HH24"h"MI' else 'DD/MM "às" HH24"h"MI' end)
                || ' · ' || app.nome_da_conversa(d.conversation_id)
                || coalesce(': ' || d.motivo, ''), 240),
           app.caminho_da_conversa(d.conversation_id), d.conversation_id
      from app.passagens_devidas(p_agora) d
     cross join public.team_directory t
     where d.minutos >= v_cobrar
       and d.em >= v_desde
       -- A de ontem ou da semana passada já foi cobrada; a fila guarda 7 dias.
       and d.em > p_agora - interval '5 days'
       and t.is_active and t.role = 'admin'
       and not exists (select 1 from public.conversa_preferencias cp
                        where cp.profile_id = t.id and cp.conversation_id = d.conversation_id
                          and cp.silenciada_ate > p_agora)
    on conflict (chave) do nothing;
    get diagnostics v_c = row_count;
  end if;
  return v_n + v_c;
end $f$;
comment on function app.avisos_push_varrer_passagens(timestamptz) is
  'O aviso da conversa que a IA passou para a equipe (Imova, 29/12/2026): na hora, para todos os admins, e uma cobrança depois de `passagem_min` minutos de expediente sem retorno.';
revoke all on function app.avisos_push_varrer_passagens(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. As trocas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      -- A IA segue depois de passar.
      ('app.ia_atende(uuid)',
       E'  if a.estado = ''parada'' then\n    -- "Agora"',
       E'  -- 29/12/2026: e segue atendendo depois de passar, a não ser que o cliente tenha pedido\n'
       || E'  -- uma pessoa ou que o orçamento de IA tenha acabado.\n'
       || E'  if a.estado = ''parada''\n'
       || E'     and coalesce((v_cfg ->> ''segue_apos_passar'')::boolean, false)\n'
       || E'     and not app.ia_passagem_cala(a.motivo) then\n'
       || E'    return true;\n'
       || E'  end if;\n'
       || E'  if a.estado = ''parada'' then\n    -- "Agora"'),

      -- A IA falar de outra coisa não é o retorno.
      ('app.retornos_da_ia(timestamptz, timestamptz, uuid)',
       E'            where u.caminho = ''passou''\n',
       E'            where u.caminho = ''passou''\n'
       || E'              -- 29/12/2026: ela segue atendendo depois de passar; falar de outra coisa não paga.\n'
       || E'              and u.em < coalesce((app.ia_atendente_config() ->> ''segue_desde'')::timestamptz, ''infinity'')\n'),

      -- Uma tarefa por cliente.
      ('app.ia_atendente_entregar(uuid, text)',
       E'  begin\n    insert into public.tasks',
       E'  -- 29/12/2026: a IA segue atendendo e pode passar de novo; fica só a tarefa mais nova.\n'
       || E'  update public.tasks k set status = ''cancelled''::app.task_status\n'
       || E'   where k.origin = ''system'' and k.status in (''todo''::app.task_status, ''doing''::app.task_status)\n'
       || E'     and (k.title = left(''A IA passou o cliente para você: '' || v_nome, 300)\n'
       || E'          or starts_with(k.title, ''A IA passou o cliente para você: '' || v_nome || '' — ''))\n'
       || E'     and k.organization_id is not distinct from c.organization_id\n'
       || E'     and k.contact_id is not distinct from c.contact_id;\n'
       || E'  begin\n    insert into public.tasks'),

      -- Quem espera um retorno nosso não é quem parou de responder.
      ('app.ia_retomada_impedimento(uuid, timestamptz)',
       E'  -- Nem quem pediu visita e espera',
       E'  -- 29/12/2026: nem quem a IA passou para a equipe e ainda espera o retorno.\n'
       || E'  if exists (select 1 from app.retornos_da_ia(now() - interval ''15 days'', now(), c.id) r\n'
       || E'              where r.caminho = ''passou'' and r.pago_em is null) then\n'
       || E'    return ''esperando_a_equipe'';\n'
       || E'  end if;\n'
       || E'  -- Nem quem pediu visita e espera'),

      -- Os degraus de 15 minutos e de 1 hora não repetem o aviso da passagem.
      ('app.avisos_push_varrer_espera(timestamptz)',
       E'      from app.esperas_de_resposta(p_agora) e\n     where (e.minutos >= v_alvo and e.minutos < v_alvo + v_janela)\n'
       || E'        or (e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)\n',
       E'      from app.esperas_de_resposta(p_agora) e\n'
       || E'      -- 29/12/2026: a passagem tem o aviso dela, na hora e aos 30 minutos.\n'
       || E'      left join app.passagens_devidas(p_agora) dv\n'
       || E'        on dv.conversation_id = e.conversation_id and v_cfg ? ''passagem_min''\n'
       || E'       and dv.em >= coalesce((app.ia_atendente_config() ->> ''segue_desde'')::timestamptz, ''infinity'')\n'
       || E'     where (dv.conversation_id is null and e.minutos >= v_alvo and e.minutos < v_alvo + v_janela)\n'
       || E'        or (dv.conversation_id is null and e.minutos >= v_gestao and e.minutos < v_gestao + v_janela)\n'),

      -- A rodada de 10 segundos.
      ('app.avisos_push_rodar()',
       E'  begin v_enviados := app.avisos_push_enviar();',
       E'  -- 29/12/2026: a conversa que a IA passou para a equipe.\n'
       || E'  begin\n'
       || E'    v_novos := v_novos + coalesce(app.avisos_push_varrer_passagens(now()), 0);\n'
       || E'  exception when others then raise warning ''avisos_push_varrer_passagens: %'', sqlerrm; end;\n'
       || E'  begin v_enviados := app.avisos_push_enviar();'),

      -- A lista de avisos que cada um liga e desliga.
      ('app.avisos_catalogo()',
       E'      (''cliente_quente'', ',
       E'      (''passagem'',        ''A IA precisa de você'',       ''Para admin: na hora em que a IA passa um cliente para a equipe, com o motivo, e mais uma vez se ninguém responder em 30 minutos de trabalho. Enquanto isso, a IA continua respondendo o resto.'', 16, ''imova''),\n'
       || E'      (''cliente_quente'', ')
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
