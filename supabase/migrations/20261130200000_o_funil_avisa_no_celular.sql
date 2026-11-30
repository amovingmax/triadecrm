-- =====================================================================
-- O Funil, parte 3: o aviso no celular quando o cliente fica quente
-- (Imova, 30/11/2026)
-- =====================================================================
-- Etapa 1 do Funil, aprovada pelo dono em 30/11/2026: "Avisa os administradores
-- no celular quando alguém fica quente, no máximo uma vez por dia por cliente.
-- Conversa concluída só gera aviso se o cliente voltar a escrever."
--
-- QUANDO AVISA (cada admin ativo, com o nome do cliente e o motivo):
--   1. o cliente FICOU QUENTE no Funil (a última linha de `funil_mudancas`);
--   2. o cliente JÁ ESTAVA QUENTE, a conversa foi concluída e ele VOLTOU A
--      ESCREVER. Aqui a temperatura não muda: sem esta regra, o aviso aprovado
--      nunca sairia. A conclusão vem do `audit_log`, como em
--      `app.esperas_de_resposta`, porque a mensagem do cliente limpa
--      `arquivada_em`.
-- Só vale o que aconteceu nos últimos 30 minutos: uma parada curta da rotina não
-- perde o aviso, e nada antigo vira aviso ao publicar.
--
-- QUANDO NÃO AVISA:
--   * já saiu um para o mesmo cliente nas 24 horas antes (pela ficha: quem tem
--     duas conversas continua sendo um cliente só);
--   * a conversa está concluída ou bloqueada, ou o contato pediu para sair;
--   * foi a equipe que marcou a temperatura: ninguém precisa avisar a equipe;
--   * o admin acabou de receber "Pedido de visita" ou a proposta em "Decisão
--     para a IA" da mesma conversa: seria o mesmo fato duas vezes. Quem desligou
--     aquele aviso recebe este. A pergunta à equipe não conta: é outro fato;
--   * o admin silenciou a conversa.
--
-- COMO SAI: pela fila que já existe (`app.push_fila`). Quem manda continua sendo
-- `app.avisos_push_enviar`, que NÃO muda: toca das 8h às 20h, fora disso chega sem
-- som, e cada pessoa pode desligar o tipo novo, `cliente_quente`, em "Avisos no
-- celular". Quem põe na fila é `app.funil_rodar`, no fim da rodada (a temperatura
-- só muda ali), num bloco à parte: se o aviso falhar, a temperatura fica salva.
--
-- O TEXTO não leva mensagem, valor nem telefone, só o nome e o motivo. As frases
-- são as da tela da conversa (`funil-regra.ts`), e um teste do site compara as
-- duas listas.
--
-- Nada aqui fala com o cliente, chama a IA ou muda a temperatura.
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.funil_rodar` da 20261130180000; drop das funções
-- `app.funil_avisar`, `app.funil_aviso_texto` e `app.funil_aviso_motivos`; apagar
-- as linhas 'cliente_quente' de `app.push_fila` e de `public.avisos_desligados`; e
-- reaplicar `app.avisos_catalogo` e a restrição `push_fila_tipo_check` da
-- 20261125200000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O aviso do Funil é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O tipo novo, que cada pessoa pode desligar
  -- -------------------------------------------------------------------
  execute $ddl$
alter table app.push_fila drop constraint if exists push_fila_tipo_check;
alter table app.push_fila add constraint push_fila_tipo_check check (tipo = any (array[
  'mensagem', 'transferencia', 'compromisso', 'lembrete', 'atrasada', 'resumo', 'lote',
  'reuniao_robo', 'publicado', 'ligando', 'ligacao_perdida', 'lead_portal', 'espera',
  'espera_gestao', 'visita_pedida', 'decisao_pedida', 'cliente_quente']));
  $ddl$;

  execute $ddl$
create or replace function app.avisos_catalogo()
returns table (tipo text, nome text, descricao text, ordem integer)
language sql
stable
set search_path = ''
as $$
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
      ('cliente_quente',  'Cliente quente',             'Para admin: quando um cliente fica quente no Funil, ou volta a escrever depois de a conversa ser concluída. No máximo um por dia para cada cliente.', 17, 'imova')
    ) as v (tipo, nome, descricao, ordem, empresa)
   where v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1);
$$;
revoke all on function app.avisos_catalogo() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. O texto do aviso
  -- -------------------------------------------------------------------
  execute $ddl$
-- Os motivos que esquentam, na ordem e com as palavras da tela da conversa
-- (`MOTIVOS`, em funil-regra.ts). Mudou lá, muda aqui: o funil.test.ts confere.
create or replace function app.funil_aviso_motivos()
returns table (codigo text, ordem integer, na_hora boolean, texto text)
language sql
immutable
set search_path = ''
as $$
  values
    ('pronto_para_fechar',              1, true,  'quer fechar'),
    ('fez_proposta',                    2, true,  'fez proposta'),
    ('pediu_proposta',                  3, true,  'pediu proposta'),
    ('marcou_visita',                   4, true,  'tem visita ou reunião marcada'),
    ('confirmou_visita',                5, true,  'confirmou a visita'),
    ('pediu_visita',                    6, true,  'pediu visita'),
    ('insinuou_visita_ou_proposta',     7, false, 'deu a entender que quer visita ou proposta'),
    ('quer_comprar_alugar_ou_negociar', 8, false, 'quer comprar, alugar ou negociar'),
    ('pagamento',                       9, false, 'falou de financiamento, entrada ou crédito'),
    ('orcamento',                      10, false, 'informou o orçamento'),
    ('prazo',                          11, false, 'informou o prazo'),
    ('pressa',                         12, false, 'tem pressa'),
    ('quem_decide',                    13, false, 'chamou quem decide'),
    ('voltou_em_outro_dia',            14, false, 'escreveu em mais de um dia'),
    ('bairro',                         15, false, 'informou o bairro'),
    ('tipo_e_tamanho',                 16, false, 'informou o tipo e o tamanho'),
    ('preco',                          17, false, 'perguntou o preço'),
    ('mandou_5_mensagens',             18, false, 'mandou 5 mensagens ou mais')
$$;
revoke all on function app.funil_aviso_motivos() from public, anon, authenticated;

-- "Cliente quente: Ana · pediu visita". Para quem voltou a escrever, só o que já
-- se sabia antes: "Cliente quente voltou a escrever: Ana · antes: pediu visita".
create or replace function app.funil_aviso_texto(p_nome text, p_motivos text[], p_antes text[], p_voltou boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  with k as (
    select m.codigo, m.ordem, m.na_hora, m.texto, m.codigo = any (coalesce(p_antes, '{}')) as ja_tinha
      from app.funil_aviso_motivos() m
     where m.codigo = any (p_motivos)
       and (not p_voltou
            or (m.codigo = any (coalesce(p_antes, '{}'))
                -- Escrever de novo já muda estes dois: não servem de "antes".
                and m.codigo not in ('voltou_em_outro_dia', 'mandou_5_mensagens')))
  ),
  -- O que deixa quente na hora decide sozinho: o que é novo, se houver. Sem ele,
  -- os três que mais pesam, como na tela.
  escolhidos as (
    select k.ordem, k.texto from k
     where k.na_hora
       and (p_voltou or not k.ja_tinha or not exists (select 1 from k n where n.na_hora and not n.ja_tinha))
    union all
    (select k.ordem, k.texto from k
      where not k.na_hora and not exists (select 1 from k n where n.na_hora)
      order by k.ordem limit 3)
  ),
  -- O que ele informou fica junto, para o verbo não se repetir.
  informou as (
    select min(e.ordem) as ordem, array_agg(substr(e.texto, length('informou ') + 1) order by e.ordem) as itens
      from escolhidos e where e.texto like 'informou %'
  ),
  partes as (
    select e.ordem, e.texto from escolhidos e where e.texto not like 'informou %'
    union all
    select i.ordem, 'informou ' || concat_ws(' e ', nullif(array_to_string(i.itens[:cardinality(i.itens) - 1], ', '), ''),
                                             i.itens[cardinality(i.itens)])
      from informou i where i.ordem is not null
  ),
  lista as (select array_agg(p.texto order by p.ordem) as itens from partes p),
  frase as (
    select concat_ws(' e ', nullif(array_to_string(l.itens[:cardinality(l.itens) - 1], ', '), ''),
                     l.itens[cardinality(l.itens)]) as texto
      from lista l
  )
  select left(case when p_voltou then 'Cliente quente voltou a escrever: ' else 'Cliente quente: ' end
              || coalesce(nullif(btrim(p_nome), ''), 'um cliente')
              || coalesce(' · ' || case when p_voltou then 'antes: ' else '' end || nullif(f.texto, ''), ''), 240)
    from frase f
$$;
revoke all on function app.funil_aviso_texto(text, text[], text[], boolean) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. Quem avisa
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.funil_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_janela constant interval := interval '30 minutes';
  v_n      integer;
begin
  if not app.avisos_push_ligados() then
    return 0;
  end if;

  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, conversa_id)
  with quentes as (
    select f.conversation_id, f.motivos, c.last_inbound_at, coalesce(c.organization_id, c.id) as cliente
      from public.funil_clientes f
      join public.conversations c on c.id = f.conversation_id
     where f.temperatura = 'quente'
       and not ('marcado_pela_equipe' = any (f.motivos))
       and c.arquivada_em is null
       and c.bloqueada_em is null
       and app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is null
  ),
  eventos as (
    -- 1. Ficou quente. Se só voltou depois de um tempo parado, sem nada novo que
    --    deixe quente na hora, o aviso diz que ele voltou.
    select q.conversation_id, q.cliente, 1 as ordem, u.em, u.motivos, a.motivos as antes,
           coalesce(exists (select 1 from unnest(a.motivos) x (codigo)
                             where x.codigo in ('mais_de_14_dias_sem_escrever', 'mais_de_28_dias_sem_escrever'))
                    and not exists (select 1 from app.funil_aviso_motivos() k
                                     where k.na_hora and k.codigo = any (u.motivos)
                                       and not (k.codigo = any (a.motivos))), false) as voltou
      from quentes q
     cross join lateral (
       select m.id, m.para, m.em, m.motivos from public.funil_mudancas m
        where m.conversation_id = q.conversation_id
        order by m.em desc, m.id desc limit 1
     ) u
      left join lateral (
       select m.motivos from public.funil_mudancas m
        where m.conversation_id = q.conversation_id and (m.em, m.id) < (u.em, u.id)
        order by m.em desc, m.id desc limit 1
     ) a on true
     where u.para = 'quente' and u.em > p_agora - v_janela and u.em <= p_agora
    union all
    -- 2. Já estava quente, a conversa foi concluída e ele voltou a escrever: vale a
    --    primeira mensagem depois da última conclusão.
    select q.conversation_id, q.cliente, 2, v.em, q.motivos, q.motivos, true
      from quentes q
     cross join lateral (
       select max((l.new_data ->> 'arquivada_em')::timestamptz) as em
         from public.audit_log l
        where q.last_inbound_at > p_agora - v_janela
          and l.table_name = 'conversations' and l.row_id = q.conversation_id::text
          and l.new_data ->> 'arquivada_em' is not null
     ) concl
     cross join lateral (
       select min(m.created_at) as em
         from public.messages m
        where m.conversation_id = q.conversation_id
          and m.direction = 'in'::app.msg_direction
          and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
          and coalesce(m.tipo_na_meta, '') <> 'request_welcome'
          and m.created_at > concl.em and m.created_at <= p_agora
     ) v
     where v.em > p_agora - v_janela
  )
  select distinct on (t.id, e.cliente)
         t.id, 'cliente_quente',
         'cliente_quente:' || e.conversation_id || ':' || extract(epoch from e.em)::bigint || ':' || t.id,
         app.funil_aviso_texto(app.nome_da_conversa(e.conversation_id), e.motivos, e.antes, e.voltou),
         app.caminho_da_conversa(e.conversation_id),
         e.conversation_id
    from eventos e
   cross join public.team_directory t
   where t.is_active and t.role = 'admin'
     -- No máximo um por dia para cada cliente.
     and not exists (
           select 1 from app.push_fila p
             join public.conversations c on c.id = p.conversa_id
            where p.pessoa_id = t.id and p.tipo = 'cliente_quente'
              and coalesce(c.organization_id, c.id) = e.cliente
              and p.criado_em > e.em - interval '24 hours')
     -- O pedido de visita e a proposta já têm aviso próprio. A conta é pelo fato,
     -- não pela fila: o Funil pode rodar segundos antes de aquele aviso entrar nela.
     and not exists (
           select 1
             from (select 'visita_pedida' as tipo from public.visita_pedidos v
                    where v.conversation_id = e.conversation_id and v.criado_em > e.em - v_janela
                   union all
                   select 'decisao_pedida' from public.ia_decisoes d
                    where d.conversation_id = e.conversation_id and d.tipo = 'proposta'
                      and d.criado_em > e.em - v_janela) ja
            where not exists (select 1 from public.avisos_desligados o
                               where o.pessoa_id = t.id and o.tipo = ja.tipo))
     and not exists (
           select 1 from public.conversa_preferencias cp
            where cp.profile_id = t.id and cp.conversation_id = e.conversation_id
              and cp.silenciada_ate > p_agora)
   order by t.id, e.cliente, e.ordem, e.em desc
  on conflict (chave) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function app.funil_avisar(timestamptz) is
  'O aviso do Funil (Imova, 30/11/2026): põe em app.push_fila, para cada admin ativo, o cliente que ficou quente ou que já estava quente e voltou a escrever depois de a conversa ser concluída, nos 30 minutos até p_agora. No máximo um por cliente em 24 horas. Chamada por app.funil_rodar, e não por app.avisos_push_rodar. Não fala com o cliente.';
revoke all on function app.funil_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O relógio do Funil chama o aviso no fim da rodada
  -- -------------------------------------------------------------------
  -- O corpo é o da 20261130180000, com o bloco do aviso e a chave `avisos`.
  execute $ddl$
create or replace function app.funil_rodar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_leituras int := 0;
  v_mudancas int := 0;
  v_avisos   int := 0;
  v_erros    int := 0;
  r          record;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    return jsonb_build_object('ligado', false);
  end if;
  -- Uma rodada de cada vez: a que chegar no meio de outra sai sem fazer nada.
  if not pg_try_advisory_xact_lock(hashtextextended('app.funil_rodar', 0)) then
    return jsonb_build_object('ocupado', true);
  end if;
  begin
    v_leituras := app.funil_guardar_leituras();
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_guardar_leituras: % (%)', sqlerrm, sqlstate;
  end;

  for r in
    select c.id, f.conversation_id is null as nova
      from public.conversations c
      left join public.funil_clientes f on f.conversation_id = c.id
     where (c.last_inbound_at > now() - interval '35 days' and (f.conversation_id is not null or app.diario_com_quem(c.id) = 'cliente'))
        or f.temperatura in ('morno', 'quente')
        or (f.conversation_id is not null
            and exists (select 1 from public.organizations o
                         where o.id = c.organization_id and o.temperature_override is not null))
        or (f.conversation_id is null and exists (select 1 from public.funil_leituras l where l.conversation_id = c.id))
     order by c.last_inbound_at desc nulls last
     limit 1000
  loop
    -- Uma conversa com problema não segura as outras.
    begin
      if r.nova then
        v_mudancas := v_mudancas + app.funil_refazer(r.id);
      end if;
      if app.funil_anotar(r.id, now(), 'funil') then
        v_mudancas := v_mudancas + 1;
      end if;
    exception when others then
      v_erros := v_erros + 1;
      raise warning 'funil_rodar (%): % (%)', r.id, sqlerrm, sqlstate;
    end;
  end loop;

  -- O aviso com problema não desfaz a temperatura. Na próxima rodada ele tenta de novo.
  begin
    v_avisos := app.funil_avisar(now());
  exception when others then
    v_erros := v_erros + 1;
    raise warning 'funil_avisar: % (%)', sqlerrm, sqlstate;
  end;
  return jsonb_build_object('leituras', v_leituras, 'mudancas', v_mudancas,
                            'avisos', v_avisos, 'erros', v_erros);
end $$;
comment on function app.funil_rodar() is
  'O relógio do Funil (Imova, 30/11/2026, pg_cron a cada minuto): guarda as leituras novas, refaz a temperatura das conversas de clientes com mensagem nos últimos 35 dias, ainda mornas ou quentes, ou marcadas pela equipe, e põe na fila o aviso de cliente quente aos admins (app.funil_avisar). Não muda deals, não manda mensagem ao cliente e não chama a IA.';
revoke all on function app.funil_rodar() from public, anon, authenticated;
  $ddl$;
end
$imova$;
