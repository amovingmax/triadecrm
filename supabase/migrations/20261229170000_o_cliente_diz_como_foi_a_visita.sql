-- =====================================================================
-- Depois da visita, o CRM pergunta ao cliente como foi (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: das duas visitas marcadas em dezembro, nenhuma teve resultado. O
-- Para decidir pergunta à equipe (22/12), e ninguém respondeu. Decisão do dono (29/12):
-- "Sim, nos dois": lembrete na véspera (já existe desde 11/11, desligado) e a pergunta ao
-- cliente depois da visita, até 2 mensagens pagas por visita.
--
-- NASCE DESLIGADO. Nada sai antes de um admin ou gestor ligar em Ajustes → WhatsApp; o
-- modelo só vai à Meta pelo botão de lá.
--
-- O QUE ELE FAZ, ligado:
--   1. Duas horas depois da visita (`horas_depois`), e até 3 dias (`ate_dias`), pergunta
--      uma vez, com três botões: "Gostei", "Não gostei", "Não pude ir". Com a conversa
--      aberta (24 h) é uma mensagem comum, sem custo, de segunda a sábado das 8h às 20h;
--      fechada, é o modelo IMV-VIS-COMOFOI, no horário dos modelos.
--      Não pergunta quando alguém já falou com o cliente depois da visita, quando ele
--      mesmo escreveu, quando o resultado já foi dito, nem na proposta que ele não confirmou.
--   2. O toque grava o resultado sozinho, com o próximo passo de sempre na lista do
--      responsável (`app.visita_resultado_gravar`, o miolo de `public.visita_resultado`),
--      e abre a resposta da casa. Quem escreve em vez de tocar segue com a IA, e a frase
--      aparece em "Como foi a visita?".
--   3. Os admins recebem no celular o que ele respondeu (aviso novo `visita_resposta`).
--
-- O QUE NÃO MUDA: `public.visita_resultado` para quem usa a tela; o lembrete da véspera; a
-- porteira, o worker, e a KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: update public.app_settings set value = value || '{"ligado":false}'
--   where key = 'visita.como_foi';
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'A pergunta depois da visita é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
-- -------------------------------------------------------------------
-- 1. A hora de falar com o cliente numa conversa aberta: segunda a sábado, 8h às 20h
-- -------------------------------------------------------------------
create or replace function app.hora_de_falar(p_em timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select extract(isodow from x.l)::int between 1 and 6
     and x.l::time >= coalesce(nullif(x.cfg ->> 'de', '')::time, '08:00'::time)
     and x.l::time < coalesce(nullif(x.cfg ->> 'ate', '')::time, '20:00'::time)
     and not exists (select 1 from public.holidays h where h.date = x.l::date)
    from (select p_em at time zone 'America/Fortaleza' as l,
                 coalesce((select s.value from public.app_settings s
                            where s.key = 'conversa.horario' and jsonb_typeof(s.value) = 'object'), '{}'::jsonb) as cfg) x
$f$;
comment on function app.hora_de_falar(timestamptz) is
  'A hora de puxar assunto numa conversa já aberta (Imova, 29/12/2026): segunda a sábado, 8h às 20h, nunca domingo nem feriado. Ajuste: conversa.horario {de, ate}. O modelo pago segue a janela do canal.';
revoke all on function app.hora_de_falar(timestamptz) from public, anon, authenticated;

insert into public.app_settings (key, value, description)
values ('conversa.horario', '{"de": "08:00", "ate": "20:00"}'::jsonb,
        'De segunda a sábado, a hora em que o CRM pode puxar assunto numa conversa aberta (retomada e como foi a visita).')
on conflict (key) do nothing;

-- -------------------------------------------------------------------
-- 2. O modelo e as respostas da casa
-- -------------------------------------------------------------------
insert into public.message_templates (template_code, name, channel, category, segment, kind, language,
                                      body, botoes, is_active, version)
values
  ('IMV-VIS-COMOFOI', 'Como foi a visita?', 'whatsapp'::app.channel, 'utility', 'GEN', 'lembrete', 'pt_BR',
   'Olá, {{nome}}! Obrigado pela visita de {{dia}}. O que você achou do imóvel?',
   '[{"tipo":"resposta","texto":"Gostei"},{"tipo":"resposta","texto":"Não gostei"},{"tipo":"resposta","texto":"Não pude ir"}]'::jsonb,
   false, 1),
  ('IMV-VIS-GOSTEI', 'Resposta ao "Gostei" depois da visita', 'whatsapp'::app.channel, 'service', 'GEN', 'sistema', 'pt_BR',
   'Que bom que você gostou! A equipe da Imova vai falar com você por aqui sobre os próximos passos.', '[]'::jsonb, true, 1),
  ('IMV-VIS-NAOGOSTEI', 'Resposta ao "Não gostei" depois da visita', 'whatsapp'::app.channel, 'service', 'GEN', 'sistema', 'pt_BR',
   'Obrigado por contar! O que faltou nesse imóvel para você? Assim a gente procura outro que combine mais.', '[]'::jsonb, true, 1),
  ('IMV-VIS-NAOFUI', 'Resposta ao "Não pude ir" depois da visita', 'whatsapp'::app.channel, 'service', 'GEN', 'sistema', 'pt_BR',
   'Sem problema! Qual dia e horário ficam bons para você? A equipe confirma com você por aqui.', '[]'::jsonb, true, 1)
on conflict (template_code) do nothing;

insert into public.app_settings (key, value, description)
values ('visita.como_foi', '{"ligado": false, "horas_depois": 2, "ate_dias": 3, "modelo": "IMV-VIS-COMOFOI"}'::jsonb,
        'A pergunta ao cliente depois da visita, só da Imova.')
on conflict (key) do nothing;

create or replace function app.visita_como_foi_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  select '{"ligado": false, "horas_depois": 2, "ate_dias": 3, "modelo": "IMV-VIS-COMOFOI"}'::jsonb
         || coalesce((select s.value from public.app_settings s
                       where s.key = 'visita.como_foi' and jsonb_typeof(s.value) = 'object'), '{}'::jsonb)
$f$;
revoke all on function app.visita_como_foi_config() from public, anon, authenticated;

-- -------------------------------------------------------------------
-- 3. A tabela: uma linha por visita
-- -------------------------------------------------------------------
create table public.visita_perguntas (
  task_id             uuid primary key references public.tasks (id) on delete cascade,
  organization_id     uuid references public.organizations (id) on delete cascade,
  conversation_id     uuid references public.conversations (id) on delete set null,
  marcada_para        timestamptz not null,
  situacao            text not null check (situacao in ('enviada', 'nao_enviada')),
  motivo              text check (char_length(motivo) <= 300),
  com_modelo          boolean not null default false,
  template_id         integer references public.message_templates (id) on delete set null,
  message_id          uuid unique references public.messages (id) on delete set null,
  enviada_em          timestamptz,
  resposta            text check (resposta in ('gostou', 'nao_gostou', 'nao_foi', 'texto')),
  resposta_message_id uuid references public.messages (id) on delete set null,
  respondida_em       timestamptz,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  constraint visita_perguntas_enviada_tem_data check (situacao <> 'enviada' or enviada_em is not null),
  constraint visita_perguntas_resposta_tem_data check ((resposta is null) = (respondida_em is null))
);
comment on table public.visita_perguntas is
  'A pergunta "O que você achou do imóvel?" ao cliente depois da visita (Imova, 29/12/2026): se saiu, por que não, e o que ele respondeu.';
create index visita_perguntas_conversa_idx on public.visita_perguntas (conversation_id, enviada_em desc) where situacao = 'enviada';
create index visita_perguntas_org_idx on public.visita_perguntas (organization_id);
create index visita_perguntas_template_idx on public.visita_perguntas (template_id);
create index visita_perguntas_resposta_idx on public.visita_perguntas (resposta_message_id);
alter table public.visita_perguntas enable row level security;
create policy visita_perguntas_select on public.visita_perguntas for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = visita_perguntas.task_id));
revoke all on public.visita_perguntas from anon, authenticated;
grant select on public.visita_perguntas to authenticated;
create trigger audit_visita_perguntas after insert or delete or update on public.visita_perguntas
  for each row execute function app.audit();

-- -------------------------------------------------------------------
-- 4. O resultado da visita, dito por uma pessoa ou pelo cliente
-- -------------------------------------------------------------------
create or replace function app.visita_resultado_gravar(
  p_task_id uuid, p_resultado text, p_observacao text, p_quem uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  t        public.tasks%rowtype;
  v_antes  public.visita_resultados%rowtype;
  v_nome   text;
  v_obs    text := left(nullif(btrim(regexp_replace(coalesce(app.sem_cpf(p_observacao), ''), '\s+', ' ', 'g')), ''), 500);
  v_conv   uuid;
  v_dono   uuid;
  v_prox   uuid;
  v_quando timestamptz;
  v_titulo text;
  v_kind   app.task_kind;
begin
  if p_resultado is null or p_resultado not in ('gostou', 'nao_gostou', 'nao_foi', 'remarcou') then
    return jsonb_build_object('ok', false, 'motivo', 'resultado_invalido');
  end if;
  select * into t from public.tasks where id = p_task_id for update;
  if not found or t.kind <> 'visit'::app.task_kind then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  -- Uma hora de folga: a visita das 15h às vezes termina às 14h50.
  if t.due_at is null or t.due_at > now() + interval '1 hour' then
    return jsonb_build_object('ok', false, 'motivo', 'ainda_nao_aconteceu');
  end if;
  select * into v_antes from public.visita_resultados where task_id = t.id;
  -- A visita cancelada antes de acontecer não tem resultado; corrigir um resultado, pode.
  if t.status = 'cancelled'::app.task_status and v_antes.task_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'cancelada');
  end if;

  select coalesce(app.chamado_primeiro_nome(o.name), 'o cliente') into v_nome
    from (select 1) um left join public.organizations o on o.id = t.organization_id;
  select coalesce((select p.conversation_id from public.visita_pedidos p where p.task_id = t.id
                    order by p.criado_em desc limit 1),
                  (select c.id from public.conversations c
                    where t.organization_id is not null and c.organization_id = t.organization_id
                    order by c.last_message_at desc nulls last limit 1)) into v_conv;
  -- 29/12/2026: dito pelo cliente, o próximo passo é de quem fez a visita, senão de quem
  -- atende a conversa.
  v_dono := coalesce(p_quem, t.assignee_id,
                     (select c.assignee_id from public.conversations c where c.id = v_conv));

  -- Foi: a visita está feita (o Funil passa o negócio para "Visita realizada").
  -- Não foi ou remarcou: não houve visita, e a tarefa sai da agenda.
  update public.tasks
     set status = case when p_resultado in ('gostou', 'nao_gostou') then 'done'::app.task_status
                       else 'cancelled'::app.task_status end,
         concluida_com_conversa = null
   where id = t.id;

  -- Corrigir o resultado troca o próximo passo que ainda não foi feito.
  if v_antes.proxima_task_id is not null then
    update public.tasks set status = 'cancelled'::app.task_status
     where id = v_antes.proxima_task_id
       and status in ('todo'::app.task_status, 'doing'::app.task_status);
  end if;

  -- Um próximo passo. Quem gostou é para hoje, se ainda há expediente; o resto, para o
  -- próximo dia útil às 9h.
  v_quando := app.proximo_expediente(now());
  if p_resultado = 'gostou' then
    v_kind := 'call';
    v_titulo := 'Ligar para ' || v_nome || ': gostou da visita. Perguntar se quer fazer proposta';
    if app.eh_dia_util((now() at time zone 'America/Fortaleza')::date)
       and (now() at time zone 'America/Fortaleza')::time between time '08:00' and time '16:30' then
      v_quando := now() + interval '1 hour';
    end if;
  elsif p_resultado = 'nao_gostou' then
    v_kind := 'follow_up';
    v_titulo := 'Perguntar a ' || v_nome || ' o que faltou no imóvel e oferecer outro';
  elsif p_resultado = 'nao_foi' then
    v_kind := 'follow_up';
    v_titulo := 'Oferecer duas datas novas de visita a ' || v_nome || ' (não foi à visita)';
  elsif not exists (select 1 from app.visitas_todas x
                     where x.inicio > now() and x.estado <> 'cancelada'
                       and ((t.organization_id is not null and x.organization_id = t.organization_id)
                            or (v_conv is not null and x.conversation_id = v_conv))) then
    v_kind := 'follow_up';
    v_titulo := 'Marcar na Agenda o novo dia da visita de ' || v_nome;
  end if;
  -- Quem pediu para não receber mensagem não volta para a fila de ninguém.
  if v_titulo is not null
     and (t.organization_id is null or not app.is_suppressed_target(t.organization_id, t.contact_id)) then
    insert into public.tasks (title, kind, due_at, assignee_id, organization_id, deal_id, contact_id,
                              created_by, origin, priority)
    values (v_titulo, v_kind, v_quando, v_dono, t.organization_id, t.deal_id, t.contact_id,
            p_quem, case when p_quem is null then 'system' else 'manual' end,
            case when p_resultado = 'gostou' then 1 else 2 end)
    returning id into v_prox;
  end if;

  insert into public.visita_resultados as r
    (task_id, organization_id, conversation_id, resultado, observacao, registrado_por, proxima_task_id)
  values (t.id, t.organization_id, v_conv, p_resultado, v_obs, p_quem, v_prox)
  on conflict (task_id) do update
    set resultado = excluded.resultado, observacao = excluded.observacao,
        registrado_por = excluded.registrado_por, registrado_em = now(),
        proxima_task_id = excluded.proxima_task_id;

  return jsonb_build_object('ok', true, 'resultado', p_resultado,
                            'proximo_passo', case when v_prox is not null then v_titulo end,
                            'proximo_passo_em', case when v_prox is not null then v_quando end);
end $f$;
comment on function app.visita_resultado_gravar(uuid, text, text, uuid) is
  'O miolo de public.visita_resultado (Imova, 29/12/2026), sem a conferência do papel: p_quem nulo = o próprio cliente respondeu no WhatsApp.';
revoke all on function app.visita_resultado_gravar(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function public.visita_resultado(p_task_id uuid, p_resultado text, p_observacao text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
begin
  -- Admin, gestor e SDR (quem faz a visita e quem vende).
  if auth.uid() is null or not app.is_manager() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if exists (select 1 from public.tasks t
              where t.id = p_task_id and t.organization_id is not null
                and not app.org_is_visible(t.organization_id)) then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  return app.visita_resultado_gravar(p_task_id, p_resultado, p_observacao, auth.uid());
end $f$;

-- -------------------------------------------------------------------
-- 5. A pergunta
-- -------------------------------------------------------------------
create or replace function app.visita_como_foi_mandar(p_task_id uuid, p_conversa uuid, p_agora timestamptz default now())
returns text
language plpgsql
security definer
set search_path = ''
as $f$
declare
  k        public.tasks%rowtype;
  c        public.conversations%rowtype;
  t        public.message_templates%rowtype;
  v_params jsonb;
  v_motivo text;
  v_msg    uuid;
  v_aberta boolean;
begin
  select * into k from public.tasks where id = p_task_id;
  select * into c from public.conversations where id = p_conversa;
  select * into t from public.message_templates
   where template_code = app.visita_como_foi_config() ->> 'modelo' and channel = 'whatsapp'::app.channel;
  v_aberta := coalesce(c.window_expires_at > p_agora + interval '1 minute', false);

  if t.id is null then
    v_motivo := 'modelo_inexistente';
  elsif c.bloqueada_em is not null then
    v_motivo := 'conversa_bloqueada';
  else
    v_motivo := app.wa_motivo_de_recusa(k.organization_id, c.contact_id, c.peer_phone_e164);
  end if;
  if v_motivo is null and not v_aberta
     and not (t.is_active and coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false)) then
    v_motivo := 'modelo_nao_aprovado_na_meta';
  end if;

  if v_motivo is null then
    v_params := app.lembrete_parametros(k.organization_id,
                  coalesce((select coalesce(nullif(btrim(ct.first_name), ''), nullif(split_part(btrim(ct.full_name), ' ', 1), ''))
                              from public.contacts ct where ct.id = c.contact_id), c.peer_nome),
                  k.due_at, null) - 'local' - 'hora';
    begin
      if v_aberta then
        -- Conversa aberta: mensagem comum com os mesmos botões, sem custo.
        insert into public.messages (conversation_id, direction, type, status, body, conteudo,
                                     template_id, author_kind, origin)
        values (c.id, 'out'::app.msg_direction, 'interactive'::app.msg_type, 'queued'::app.msg_status,
                app.modelo_renderizar(t.body, v_params),
                jsonb_build_object('interativo', jsonb_build_object('tipo', 'botoes', 'botoes',
                  (select jsonb_agg(b ->> 'texto' order by n) from jsonb_array_elements(t.botoes) with ordinality x(b, n)))),
                t.id, 'bot_fixed', 'crm')
        returning id into v_msg;
      else
        insert into public.messages (conversation_id, direction, type, status, body,
                                     template_id, template_params, author_kind, origin)
        values (c.id, 'out'::app.msg_direction, 'template'::app.msg_type, 'queued'::app.msg_status,
                app.modelo_renderizar(t.body, v_params), t.id, v_params, 'bot_fixed', 'crm')
        returning id into v_msg;
      end if;
    exception when others then
      v_motivo := coalesce(substring(sqlerrm from '^Envio recusado: ([a-z0-9_]+) \('), left(sqlerrm, 250));
    end;
  end if;

  insert into public.visita_perguntas as q
    (task_id, organization_id, conversation_id, marcada_para, situacao, motivo, com_modelo, template_id, message_id, enviada_em)
  values (k.id, k.organization_id, c.id, k.due_at,
          case when v_msg is null then 'nao_enviada' else 'enviada' end, left(v_motivo, 300),
          v_msg is not null and not v_aberta, t.id, v_msg, case when v_msg is not null then now() end)
  on conflict (task_id) do update
    set situacao = excluded.situacao, motivo = excluded.motivo, com_modelo = excluded.com_modelo,
        message_id = excluded.message_id, enviada_em = excluded.enviada_em,
        marcada_para = excluded.marcada_para, atualizado_em = now()
    where q.situacao <> 'enviada'
      -- A mesma recusa a cada 5 minutos não enche a auditoria.
      and (excluded.situacao = 'enviada' or q.motivo is distinct from excluded.motivo);
  return case when v_msg is null then 'nao_enviada' else 'enviada' end;
end $f$;
revoke all on function app.visita_como_foi_mandar(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function app.visita_como_foi_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_cfg jsonb := app.visita_como_foi_config();
  x     record;
  v_env integer := 0;
  v_nao integer := 0;
begin
  if not coalesce((v_cfg ->> 'ligado')::boolean, false) then
    return jsonb_build_object('rodou', false, 'motivo', 'desligado');
  end if;
  if not app.hora_de_falar(p_agora) then
    return jsonb_build_object('rodou', false, 'motivo', 'fora_do_horario');
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('visita_como_foi_rodar', 0)) then
    return jsonb_build_object('rodou', false, 'motivo', 'outra_rodada');
  end if;
  for x in
    select v.task_id, c.id as conversa
      from app.visitas_todas v
      join public.tasks k on k.id = v.task_id and k.kind = 'visit'::app.task_kind
      join public.conversations c on c.id = v.conversation_id and c.channel = 'whatsapp'::app.channel
      left join public.organizations o on o.id = k.organization_id
     where v.estado in ('marcada', 'confirmada')
       and v.inicio <= p_agora - make_interval(hours => coalesce((v_cfg ->> 'horas_depois')::int, 2))
       and v.inicio > p_agora - make_interval(days => coalesce((v_cfg ->> 'ate_dias')::int, 3))
       and o.deleted_at is null
       and c.arquivada_por is null
       and app.diario_com_quem(c.id) = 'cliente'
       and not exists (select 1 from public.visita_perguntas q
                        where q.task_id = v.task_id and q.situacao = 'enviada')
       -- Alguém já falou com ele depois da visita, ou ele escreveu: não se pergunta por cima.
       and not exists (select 1 from public.messages m
                        where m.conversation_id = c.id
                          and m.created_at > v.inicio + app.visita_duracao()
                          and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                          and (m.direction = 'in'::app.msg_direction
                               or (m.author_kind = 'human' and m.status <> 'failed'::app.msg_status)))
     order by v.inicio
  loop
    if app.visita_como_foi_mandar(x.task_id, x.conversa, p_agora) = 'enviada' then
      v_env := v_env + 1;
    else
      v_nao := v_nao + 1;
    end if;
  end loop;
  return jsonb_build_object('rodou', true, 'enviadas', v_env, 'nao_enviadas', v_nao);
end $f$;
comment on function app.visita_como_foi_rodar(timestamptz) is
  'A rodada de 5 minutos da pergunta depois da visita (Imova, 29/12/2026). Desligada até visita.como_foi.ligado.';
revoke all on function app.visita_como_foi_rodar(timestamptz) from public, anon, authenticated;

-- -------------------------------------------------------------------
-- 6. O que ele responde
-- -------------------------------------------------------------------
create or replace function app.visita_como_foi_resposta(p_message_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  m        public.messages%rowtype;
  q        public.visita_perguntas%rowtype;
  v_botoes jsonb;
  v_texto  text;
  v_resp   text;
  v_r      jsonb;
begin
  select * into m from public.messages where id = p_message_id;
  if not found or m.direction <> 'in'::app.msg_direction
     or m.type in ('reaction'::app.msg_type, 'system'::app.msg_type) then
    return jsonb_build_object('agiu', false, 'motivo', 'nao_e_resposta');
  end if;
  select x.* into q from public.visita_perguntas x
   where x.conversation_id = m.conversation_id and x.situacao = 'enviada'
     and x.enviada_em <= m.created_at and x.enviada_em > m.created_at - interval '7 days'
     and (x.resposta is null or x.resposta = 'texto')
   order by x.enviada_em desc limit 1
   for update of x;
  if not found then
    return jsonb_build_object('agiu', false, 'motivo', 'sem_pergunta_recente');
  end if;

  select coalesce(t.botoes, '[]'::jsonb) into v_botoes from public.message_templates t where t.id = q.template_id;
  v_texto := app.lembrete_texto_do_botao(m.body);
  v_resp := case
              when v_texto is null or char_length(v_texto) > 30 then null
              when v_texto = app.lembrete_texto_do_botao(v_botoes -> 0 ->> 'texto') then 'gostou'
              when v_texto = app.lembrete_texto_do_botao(v_botoes -> 1 ->> 'texto') then 'nao_gostou'
              when v_texto = app.lembrete_texto_do_botao(v_botoes -> 2 ->> 'texto') then 'nao_foi'
            end;

  -- Escreveu em vez de tocar: guarda a primeira frase, e a IA responde como sempre.
  if v_resp is null then
    if q.resposta is null then
      update public.visita_perguntas
         set resposta = 'texto', resposta_message_id = m.id, respondida_em = m.created_at, atualizado_em = now()
       where task_id = q.task_id;
    end if;
    return jsonb_build_object('agiu', q.resposta is null, 'resposta', 'texto');
  end if;

  update public.visita_perguntas
     set resposta = v_resp, resposta_message_id = m.id, respondida_em = m.created_at, atualizado_em = now()
   where task_id = q.task_id;
  -- Quem já disse pela tela vale mais: o toque não troca o que a equipe gravou.
  if not exists (select 1 from public.visita_resultados r where r.task_id = q.task_id) then
    v_r := app.visita_resultado_gravar(q.task_id, v_resp, 'Resposta do cliente no WhatsApp', null);
  end if;

  -- O toque não é pergunta: a IA não responde por cima da resposta da casa.
  if app.ia_atende(m.conversation_id) then
    perform public.ia_atendente_registrar_silencio(m.conversation_id, m.id, 'resposta sobre a visita',
              jsonb_build_object('task_id', q.task_id, 'resposta', v_resp));
  end if;
  begin
    perform app.wa_bot_dizer(m.conversation_id,
              case v_resp when 'gostou' then 'IMV-VIS-GOSTEI' when 'nao_gostou' then 'IMV-VIS-NAOGOSTEI' else 'IMV-VIS-NAOFUI' end);
  exception when others then
    raise warning 'visita_como_foi_resposta: a resposta da casa não saiu (%): %', m.conversation_id, sqlerrm;
  end;
  return jsonb_build_object('agiu', true, 'resposta', v_resp, 'resultado', v_r);
end $f$;
comment on function app.visita_como_foi_resposta(uuid) is
  'O cliente respondeu à pergunta depois da visita (Imova, 29/12/2026): o toque grava o resultado e abre a resposta da casa; o texto fica guardado para a equipe ler.';
revoke all on function app.visita_como_foi_resposta(uuid) from public, anon, authenticated;

create or replace function app.messages_visita_como_foi()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
begin
  begin
    perform app.visita_como_foi_resposta(new.id);
  exception when others then
    -- A mensagem que chegou vale mais que a leitura do botão.
    raise warning 'visita_como_foi_resposta(%): %', new.id, sqlerrm;
  end;
  return null;
end $f$;
revoke all on function app.messages_visita_como_foi() from public, anon, authenticated;
create trigger messages_v_visita_como_foi after insert on public.messages
  for each row when (new.direction = 'in'::app.msg_direction)
  execute function app.messages_visita_como_foi();

-- -------------------------------------------------------------------
-- 7. O aviso no celular
-- -------------------------------------------------------------------
create or replace function app.avisos_push_varrer_visita_respostas()
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_n integer;
begin
  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  select t.id, 'visita_resposta', 'visita_resposta:' || q.task_id || ':' || q.resposta || ':' || t.id,
         left(app.nome_da_conversa(q.conversation_id) || ' ' ||
              case q.resposta
                when 'gostou' then 'gostou da visita: ligar para falar de proposta'
                when 'nao_gostou' then 'não gostou do imóvel da visita: a IA perguntou o que faltou'
                when 'nao_foi' then 'não pôde ir à visita: a IA perguntou outro dia'
                else 'falou da visita: “' || left(coalesce(m.body, m.transcript, 'mandou um áudio'), 140) || '”' end, 240),
         app.caminho_da_conversa(q.conversation_id), q.conversation_id
    from public.visita_perguntas q
    left join public.messages m on m.id = q.resposta_message_id
   cross join public.team_directory t
   where q.respondida_em > now() - interval '3 minutes'
     and t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $f$;
revoke all on function app.avisos_push_varrer_visita_respostas() from public, anon, authenticated;

-- -------------------------------------------------------------------
-- 8. Ajustes → WhatsApp
-- -------------------------------------------------------------------
create or replace function public.visita_como_foi_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $f$
declare
  v_cfg jsonb := app.visita_como_foi_config();
  t     public.message_templates%rowtype;
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into t from public.message_templates m where m.template_code = v_cfg ->> 'modelo';
  return jsonb_build_object(
    'ok', true,
    'ligado', coalesce((v_cfg ->> 'ligado')::boolean, false),
    'horas_depois', coalesce((v_cfg ->> 'horas_depois')::int, 2),
    'modelo', case when t.id is null then null else jsonb_build_object(
                'codigo', t.template_code, 'ativo', t.is_active,
                'situacao', coalesce(t.meta_status, 'nao_enviado'),
                'aprovado', coalesce((app.wa_modelo_da_meta(t.id) ->> 'aprovado')::boolean, false),
                'motivo_da_recusa', t.meta_rejection_reason, 'corpo', t.body, 'botoes', t.botoes) end,
    -- O que a casa responde a cada botão, para quem liga ler antes.
    'respostas', (
      select coalesce(jsonb_agg(jsonb_build_object('botao', r.botao, 'texto', m.body) order by r.ordem), '[]'::jsonb)
        from (values ('Gostei', 'IMV-VIS-GOSTEI', 1), ('Não gostei', 'IMV-VIS-NAOGOSTEI', 2),
                     ('Não pude ir', 'IMV-VIS-NAOFUI', 3)) r(botao, codigo, ordem)
        join public.message_templates m on m.template_code = r.codigo),
    'ultimos_30_dias', (
      select jsonb_build_object(
               'enviadas',     count(*) filter (where q.situacao = 'enviada'),
               'com_modelo',   count(*) filter (where q.com_modelo),
               'gostaram',     count(*) filter (where q.resposta = 'gostou'),
               'nao_gostaram', count(*) filter (where q.resposta = 'nao_gostou'),
               'nao_foram',    count(*) filter (where q.resposta = 'nao_foi'),
               'escreveram',   count(*) filter (where q.resposta = 'texto'),
               'sem_resposta', count(*) filter (where q.situacao = 'enviada' and q.resposta is null),
               'nao_sairam',   count(*) filter (where q.situacao = 'nao_enviada'))
        from public.visita_perguntas q where q.criado_em > now() - interval '30 days'));
end $f$;
comment on function public.visita_como_foi_painel() is
  'Ajustes → WhatsApp → Como foi a visita (Imova, 29/12/2026): a chave, o modelo na Meta e os números de 30 dias. Admin e gestor.';
revoke all on function public.visita_como_foi_painel() from public, anon;
grant execute on function public.visita_como_foi_painel() to authenticated;

create or replace function public.visita_como_foi_ligar(p_ligado boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if p_ligado is null then
    return jsonb_build_object('ok', false, 'motivo', 'ligado_invalido');
  end if;
  insert into public.app_settings (key, value, description)
  values ('visita.como_foi', app.visita_como_foi_config() || jsonb_build_object('ligado', p_ligado),
          'A pergunta ao cliente depois da visita, só da Imova.')
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'ligado', p_ligado);
end $f$;
comment on function public.visita_como_foi_ligar(boolean) is
  'Liga ou desliga a pergunta depois da visita (Imova, 29/12/2026). Admin e gestor.';
revoke all on function public.visita_como_foi_ligar(boolean) from public, anon;
grant execute on function public.visita_como_foi_ligar(boolean) to authenticated;

create or replace function public.visita_como_foi_modelo_para_a_meta()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_codigo text := app.visita_como_foi_config() ->> 'modelo';
  v_n      integer;
begin
  if auth.uid() is null or not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  if not exists (select 1 from public.message_templates t where t.template_code = v_codigo) then
    return jsonb_build_object('ok', false, 'motivo', 'modelo_inexistente');
  end if;
  update public.message_templates set is_active = true, updated_at = now()
   where template_code = v_codigo and channel = 'whatsapp'::app.channel and not is_active;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'codigo', v_codigo, 'ativado_agora', v_n > 0);
end $f$;
comment on function public.visita_como_foi_modelo_para_a_meta() is
  'Manda o modelo da pergunta depois da visita para a Meta aprovar, na próxima sincronização (Imova, 29/12/2026). Admin e gestor.';
revoke all on function public.visita_como_foi_modelo_para_a_meta() from public, anon;
grant execute on function public.visita_como_foi_modelo_para_a_meta() to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 9. As trocas, no texto da função que está no banco
  -- -------------------------------------------------------------------
  for t in
    select * from (values
      ('app.avisos_push_rodar()',
       E'  begin v_enviados := app.avisos_push_enviar();',
       E'  -- 29/12/2026: o que o cliente respondeu sobre a visita.\n'
       || E'  begin\n'
       || E'    v_novos := v_novos + coalesce(app.avisos_push_varrer_visita_respostas(), 0);\n'
       || E'  exception when others then raise warning ''avisos_push_varrer_visita_respostas: %'', sqlerrm; end;\n'
       || E'  begin v_enviados := app.avisos_push_enviar();'),
      ('app.avisos_catalogo()',
       E'      (''cliente_quente'', ',
       E'      (''visita_resposta'', ''O cliente disse como foi a visita'', ''Para admin: quando o cliente responde à pergunta depois da visita, se gostou, se não gostou ou se não pôde ir.'', 17, ''imova''),\n'
       || E'      (''cliente_quente'', '),
      -- A frase de quem escreveu em vez de tocar, em "Como foi a visita?".
      ('public.para_decidir()',
       E'             || coalesce('' · '' || nullif(vi.codigo, ''''), ''''),\n',
       E'             || coalesce('' · '' || nullif(vi.codigo, ''''), '''')\n'
       || E'             -- 29/12/2026: o que o cliente escreveu quando o CRM perguntou.\n'
       || E'             || coalesce((select '' · o cliente disse: “'' || left(coalesce(m.body, m.transcript), 90) || ''”''\n'
       || E'                            from public.visita_perguntas q join public.messages m on m.id = q.resposta_message_id\n'
       || E'                           where q.task_id = t.id and q.resposta = ''texto''), ''''),\n')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('visita_como_foi_rodar', '*/5 * * * *', $cron$select app.visita_como_foi_rodar()$cron$);
  end if;
end
$imova$;

notify pgrst, 'reload schema';
