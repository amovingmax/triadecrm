-- =====================================================================
-- TRIADE — carga de DESENVOLVIMENTO do Assistente Imova (30/12/2026).
--
-- Doze clientes INVENTADOS, com conversa, resumo, temperatura, imóvel e negócio no Funil, para
-- usar e fotografar o Assistente no computador. NÃO É SEED DE PRODUTO e nunca vai para
-- produção: a trava abaixo recusa um banco que tenha qualquer cliente de verdade.
--
-- Antes: criar os usuários de teste (gestor.teste@teste.local como admin). Uso:
--   docker exec -i supabase_db_<banco> psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < scripts/seed-assistente-imova.sql
-- =====================================================================
set client_encoding = 'UTF8';
begin;

do $$
begin
  if (select i.empresa from app.identidade i) <> 'imova' then
    raise exception 'esta carga é do banco local da Imova';
  end if;
  if exists (select 1 from public.conversations where peer_phone_e164 not like '+55849000000%') then
    raise exception 'este banco tem conversa que não é desta carga: nada foi feito';
  end if;
  if not exists (select 1 from public.profiles where full_name = 'Ana Admin' and role = 'admin') then
    raise exception 'crie antes o usuário de teste Ana Admin (gestor.teste@teste.local, papel admin)';
  end if;
end $$;

-- As rotinas do banco e as respostas automáticas ficam quietas: aqui só se testa o assistente.
select count(cron.alter_job(jobid, active => false)) as rotinas_paradas from cron.job;
update public.app_settings set value = jsonb_set(value, '{numero_padrao}', '"+5584900000000"') where key = 'whatsapp.envio';
update public.app_settings
   set value = value || '{"introducao_ativa": false, "lead_automatico": false, "distribuicao_automatica": false,
                          "ausencia_ativa": false, "cumprimento_automatico": false}'::jsonb
 where key = 'atendimento';
update public.app_settings set value = jsonb_set(value, '{ativo}', 'false') where key = 'whatsapp.bot_de_entrada';
update public.app_settings set value = value || '{"ligada": true, "modo": "clientes"}'::jsonb where key = 'ia.atendente';
update public.message_templates set meta_status = 'approved' where template_code like 'GEN-ABR-OLA-%';

delete from public.assistente_conversas;
delete from public.conversations where peer_phone_e164 like '+55849000000%';
delete from public.organizations where phone_e164 like '+55849000000%';
delete from public.ia_caderno where texto like '[teste]%';
delete from public.anuncios where codigo in ('TE9001', 'SA9002');

insert into public.anuncios (codigo, titulo, tipo, negocio, bairro, cidade, estado, area_total, area_util, preco_venda, preco_aluguel, situacao, descricao) values
  ('TE9001', 'Terreno em Pipa', 'terreno', 'venda', 'Pipa', 'Tibau do Sul', 'RN', 300, null, 90000, null, 'rascunho',
   'Terreno plano de 300 m² em Pipa, a poucos minutos da praia. Aceita parcelamento em até 36 vezes. Água e energia na rua.'),
  ('SA9002', 'Sala no Brisa Mall', 'sala_comercial', 'aluguel', 'Capim Macio', 'Natal', 'RN', null, 17, null, 1600, 'rascunho',
   'Sala comercial de 17 m² no primeiro andar, com estacionamento. Banheiro no andar.');
insert into public.ia_caderno (texto, origem, criado_por)
select t, 'tela', (select id from public.profiles where full_name = 'Ana Admin')
  from unnest(array[
    '[teste] Escritura do terreno em Pipa: o documento hoje é o contrato de posse. A escritura vem depois do usucapião, e a gente explica o passo a passo ao cliente.',
    '[teste] Parcelamento do terreno em Pipa: até 36 vezes direto no contrato, com entrada combinada.']) t;

create function pg_temp.cliente(p_n int, p_nome text, p_temperatura text, p_imovel text, p_resumo text, p_proxima text,
                                p_falas jsonb, p_ultima interval, p_etapa text default 'respondeu')
returns void language plpgsql as $$
declare
  v_ana  uuid := (select id from public.profiles where full_name = 'Ana Admin');
  v_tel  text := '+55849000000' || lpad(p_n::text, 2, '0');
  v_org  uuid := gen_random_uuid();
  v_conv uuid;
  v_fala jsonb;
  v_i    int := 0;
  v_total int := jsonb_array_length(p_falas);
  v_em   timestamptz;
  v_do_cliente timestamptz;
  v_nossa timestamptz;
  v_deal uuid;
begin
  insert into public.organizations (id, name, phone_e164, source_id, owner_id)
  values (v_org, p_nome, v_tel, (select id from public.sources where slug = 'captura_campo'), v_ana);
  insert into public.conversations (channel, business_number, peer_phone_e164, peer_nome, organization_id, assignee_id, status)
  values ('whatsapp', '+5584900000000', v_tel, p_nome, v_org, v_ana, 'aguardando_nos') returning id into v_conv;
  for v_fala in select * from jsonb_array_elements(p_falas) loop
    v_i := v_i + 1;
    v_em := now() - p_ultima - make_interval(mins => (v_total - v_i) * 7);
    insert into public.messages (conversation_id, organization_id, direction, type, status, body, author_kind, origin, created_at, sent_at)
    values (v_conv, v_org, case when v_fala ->> 0 = 'c' then 'in' else 'out' end::app.msg_direction, 'text',
            case when v_fala ->> 0 = 'c' then 'received' else 'queued' end::app.msg_status, v_fala ->> 1,
            case when v_fala ->> 0 = 'c' then 'system' else 'bot_ai' end, 'crm', v_em, null);
    if v_fala ->> 0 = 'c' then v_do_cliente := v_em; else v_nossa := v_em; end if;
  end loop;
  update public.conversations
     set last_inbound_at = v_do_cliente, last_outbound_at = v_nossa, last_message_at = greatest(v_do_cliente, v_nossa),
         window_expires_at = v_do_cliente + interval '24 hours', created_at = v_do_cliente - interval '2 days',
         ia_pendente_desde = null, unread_count = case when v_do_cliente > v_nossa then 1 else 0 end
   where id = v_conv;
  insert into public.funil_clientes (conversation_id, temperatura, pontos, desde)
  values (v_conv, p_temperatura, 10, now()) on conflict (conversation_id) do update set temperatura = excluded.temperatura;
  insert into public.interesse_no_imovel (conversation_id, codigo, nivel) values (v_conv, p_imovel, 'interessado')
  on conflict do nothing;
  insert into public.ficha_da_conversa (conversation_id, organization_id, resumo, proxima_acao)
  values (v_conv, v_org, p_resumo, p_proxima)
  on conflict (conversation_id) do update set resumo = excluded.resumo, proxima_acao = excluded.proxima_acao;
  -- O negócio no Funil, na etapa em que a conversa está.
  select d.id into v_deal from public.deals d where d.organization_id = v_org limit 1;
  if v_deal is null then
    insert into public.deals (organization_id, pipeline_id, stage_id, owner_id)
    select v_org, s.pipeline_id, s.id, v_ana from public.stages s join public.pipelines p on p.id = s.pipeline_id
     where p.slug = 'produtor' and s.slug = p_etapa;
  else
    update public.deals d set stage_id = s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id
     where d.id = v_deal and p.slug = 'produtor' and s.slug = p_etapa and s.pipeline_id = d.pipeline_id;
  end if;
end $$;

-- A porteira vale para a carga também: a mensagem nossa só entra com a janela aberta.
alter table public.messages disable trigger user;
alter table public.deals disable trigger user;
select pg_temp.cliente(1, 'Marina Costa', 'quente', 'TE9001',
  'Quer o terreno em Pipa para construir. Gostou do parcelamento e ficou de conversar com o marido.',
  'Perguntar se conversou com o marido',
  '[["c","Oi, vi o anúncio do terreno em Pipa"],["n","Oi, Marina! O terreno tem 300 m² e sai por R$ 90 mil. Você pensa em construir?"],["c","Sim, uma casa pequena. Parcela?"],["n","Parcela sim, em até 36 vezes. Quer que eu te explique como fica?"],["c","Quero. Mas preciso conversar com meu marido antes"],["n","Claro, sem pressa. Fico por aqui."],["c","Obrigada! Falo com ele hoje"]]',
  interval '3 hours');
select pg_temp.cliente(2, 'Marcelo Andrade', 'quente', 'TE9001',
  'Quer visitar o terreno em Pipa no fim de semana.', 'Combinar o dia da visita',
  '[["c","O terreno de Pipa ainda está disponível?"],["n","Oi, Marcelo! Está sim. Quer conhecer pessoalmente?"],["c","Quero. Consigo no fim de semana"]]',
  interval '5 hours');
select pg_temp.cliente(3, 'Marcelo Lima', 'morno', 'SA9002',
  'Procura sala pequena para consultório. Perguntou se tem banheiro dentro.', 'Dizer onde fica o banheiro',
  '[["c","Boa tarde, a sala do Brisa Mall ainda está para alugar?"],["n","Boa tarde, Marcelo! Está sim, por R$ 1.600 por mês. É para qual atividade?"],["c","Consultório. Tem banheiro dentro?"]]',
  interval '30 hours');
select pg_temp.cliente(4, 'Renata Alves', 'quente', 'TE9001',
  'Quer o terreno para investir. Perguntou sobre a escritura.', 'Explicar a documentação',
  '[["c","Esse terreno em Pipa tem escritura?"],["n","Oi, Renata! Vou te explicar direitinho como está a documentação."],["c","Fico no aguardo"]]',
  interval '1 hour');
select pg_temp.cliente(5, 'Tiago Moura', 'morno', 'TE9001',
  'Achou o terreno interessante e disse que ia pensar. Não respondeu mais.', 'Retomar a conversa',
  '[["c","Quanto é a entrada?"],["n","Oi, Tiago! A entrada a gente combina com você. Quanto você pensa em dar?"],["c","Vou pensar e te falo"],["n","Combinado! Qualquer dúvida, me chama."]]',
  interval '6 days');
select pg_temp.cliente(6, 'Helena Duarte', 'morno', 'SA9002',
  'Visitou a sala e achou pequena. Quer uma maior.', 'Oferecer uma sala maior quando houver',
  '[["c","A sala é bonita, mas achei pequena"],["n","Entendi, Helena! Qual tamanho ficaria bom para você?"],["c","Uns 30 m²"],["n","Anotado. Assim que aparecer uma, te falo."]]',
  interval '9 days');
select pg_temp.cliente(7, 'Rui Campos', 'frio', 'TE9001',
  'Só perguntou o preço e não continuou.', 'Sem ação por enquanto',
  '[["c","Valor?"],["n","Oi, Rui! O terreno em Pipa sai por R$ 90 mil. Quer ver as fotos?"]]',
  interval '14 days');
select pg_temp.cliente(8, 'Denise Rocha', 'quente', 'SA9002',
  'Vai abrir um estúdio de unhas e quer ver a sala na semana que vem.', 'Marcar a visita',
  '[["c","Oi! Quero alugar uma sala para meu estúdio"],["n","Oi, Denise! Tem uma de 17 m² no Brisa Mall, por R$ 1.600. Quer conhecer?"],["c","Quero, na semana que vem"],["n","Ótimo! Prefere de manhã ou à tarde?"]]',
  interval '20 hours');
select pg_temp.cliente(9, 'Paulo Nunes', 'morno', 'SA9002',
  'Contador, procura sala para atender dois dias por semana. Pediu para conhecer a sala de manhã.', 'Combinar a visita',
  '[["c","Bom dia, vi a placa da sala no Brisa Mall"],["n","Bom dia, Paulo! Ela tem 17 m² e fica no primeiro andar, por R$ 1.600. É para qual atividade?"],["c","Escritório de contabilidade, uso só 2 dias"],["n","Cabe bem. Quer passar lá para conhecer?"],["c","Quero sim, mas só posso de manhã cedo"]]',
  interval '2 hours');
select pg_temp.cliente(10, 'Camila Freitas', 'morno', 'SA9002',
  'Psicóloga. Perguntou sobre o condomínio da sala e se pode visitar no sábado.', 'Responder sobre o condomínio',
  '[["c","Oi, a sala do shopping já tem condomínio incluso no valor?"],["n","Oi, Camila! Vou confirmar o condomínio e já te falo."],["c","Tá bom. E dá pra ver a sala no sábado?"]]',
  interval '4 hours');
select pg_temp.cliente(11, 'Otávio Reis', 'frio', 'SA9002',
  'Perguntou o preço da sala e achou caro.', 'Sem ação por enquanto',
  '[["c","Quanto é a sala do Brisa Mall?"],["n","Oi, Otávio! Sai por R$ 1.600 por mês. É para qual atividade?"],["c","Nossa, tá caro pra mim agora. Obrigado"]]',
  interval '5 days', 'contatado');
select pg_temp.cliente(12, 'Lívia Prado', 'quente', 'TE9001',
  'Quer comprar um terreno em Pipa e já tem a entrada. Pediu para visitar em janeiro.', 'Combinar a visita em janeiro',
  '[["c","Vocês têm terreno em Pipa parcelado?"],["n","Oi, Lívia! Temos um de 300 m² por R$ 90 mil, em até 36 vezes. Quer conhecer?"],["c","Quero, mas só em janeiro. Já tenho 20 mil de entrada"],["n","Perfeito! Em janeiro a gente combina o melhor dia."]]',
  interval '2 days');
update public.messages set status = 'read', sent_at = created_at, delivered_at = created_at, read_at = created_at
 where direction = 'out' and status = 'queued';
alter table public.messages enable trigger user;
alter table public.deals enable trigger user;
commit;

-- A etiqueta da ficha mostra a mesma temperatura do Funil.
begin;
alter table public.organizations disable trigger user;
update public.organizations o set temperature = f.temperatura::app.temperature
  from public.conversations c join public.funil_clientes f on f.conversation_id = c.id
 where o.id = c.organization_id and f.temperatura in ('quente', 'morno', 'frio');
alter table public.organizations enable trigger user;
commit;

select pgmq.purge_queue('ai_jobs'), pgmq.purge_queue('assistente_jobs');
select count(*) as clientes_inventados from public.conversations;
