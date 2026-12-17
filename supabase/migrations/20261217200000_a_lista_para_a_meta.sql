-- =====================================================================
-- A lista para a Meta: os melhores leads, para o público semelhante (Imova, 17/12/2026)
--
-- Pedido do dono (17/12/2026): "A unica coisa que a gente deve fazer mesmo que é
-- extremamente importante é guardar o nome e numero daquele lead no crm e entregar
-- a meta uma forma de mostrar para os melhores leads o nosso anuncio" e, depois da
-- explicação do público personalizado e do público semelhante: "Faça isso!".
--
-- Como a Meta usa: no Gerenciador de Anúncios, Públicos → Público personalizado →
-- Lista de clientes (o arquivo que a tela baixa); depois Público semelhante com essa
-- lista de origem. A Meta pede pelo menos 100 pessoas encontradas para o semelhante.
--
-- O que esta migração faz:
--   1. `app.lista_para_a_meta_pessoas()`: uma linha por número, com o nome e se é
--      dos "melhores". Entra quem é cliente no Funil (`funil_clientes`, menos
--      'fora') e quem chegou por anúncio da Meta não marcado "de fora". Melhores =
--      temperatura quente, ou negócio de cliente em Visita marcada, Visita
--      realizada, Proposta ou Negócio fechado. Fora: conversa do treino da IA,
--      número suprimido (opt-out, LGPD), ficha "não contatar" ou excluída,
--      conversa bloqueada, número que não é E.164.
--   2. `public.lista_para_a_meta_previa()`: só as contas (sem número), para a tela.
--   3. `public.lista_para_a_meta(p_quais)`: 'melhores' ou 'todos', com número e
--      nome; cada pedido fica em `pii_access_log` ('export_csv', destino meta).
--   Mesmo acesso da tela Anúncios da Meta (quem vê tudo).
--
-- O WhatsApp não é tocado. Nada sai do CRM sozinho: quem sobe o arquivo na Meta é
-- a pessoa, no Gerenciador de Anúncios.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: drop function public.lista_para_a_meta(text),
--   public.lista_para_a_meta_previa(), app.lista_para_a_meta_pessoas();
-- =====================================================================

do $lista$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A lista para a Meta é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

create or replace function app.lista_para_a_meta_pessoas()
returns table (telefone text, nome text, melhor boolean, conversation_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select f.conversation_id from public.funil_clientes f where f.temperatura <> 'fora'
    union
    select ap.conversation_id
      from public.anuncio_da_meta_pessoas ap
      join public.anuncios_da_meta a on a.anuncio_id = ap.anuncio_id
     where a.da_imova is not false
  ),
  linhas as (
    select c.id as conversation_id,
           c.peer_phone_e164 as telefone,
           coalesce(nullif(trim(o.name), ''), nullif(trim(c.peer_nome), '')) as nome,
           c.last_message_at,
           coalesce(f.temperatura = 'quente', false)
           or exists (
             select 1
               from public.deals d
               join public.stages s on s.id = d.stage_id
               join public.pipelines p on p.id = s.pipeline_id
              where (d.id = c.deal_id or (c.organization_id is not null and d.organization_id = c.organization_id))
                and p.slug = 'produtor'
                and d.status <> 'lost'
                and (s.is_won or s.slug in ('demonstracao_marcada', 'demonstracao_realizada', 'parceria_aceita'))
           ) as melhor
      from base b
      join public.conversations c on c.id = b.conversation_id
      left join public.funil_clientes f on f.conversation_id = c.id
      left join public.organizations o on o.id = c.organization_id
     where c.id is distinct from app.ia_conversa_de_treino()
       and coalesce(f.temperatura, '') <> 'fora'
       and c.peer_phone_e164 ~ '^\+[1-9][0-9]{7,14}$'
       and c.bloqueada_em is null
       and o.deleted_at is null
       and not coalesce(o.do_not_contact, false)
       and not app.is_suppressed(c.peer_phone_e164)
  )
  -- Um número, uma linha: o nome da conversa mais recente; melhor se qualquer uma for.
  select distinct on (l.telefone)
         l.telefone, l.nome,
         bool_or(l.melhor) over (partition by l.telefone) as melhor,
         l.conversation_id
    from linhas l
   order by l.telefone, l.last_message_at desc nulls last
$$;
revoke all on function app.lista_para_a_meta_pessoas() from public, anon, authenticated;
comment on function app.lista_para_a_meta_pessoas() is
  'Quem pode ir na lista de clientes da Meta (Imova, 17/12/2026): clientes do Funil e quem veio por anúncio, um por número, com o nome e se é dos melhores (quente, ou de Visita marcada a Negócio fechado). Sem suprimidos, não contatar, excluídos, bloqueados e a conversa do treino.';

create or replace function public.lista_para_a_meta_previa()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.relatorio_imova_porteira();
  return (select jsonb_build_object(
                   'melhores', count(*) filter (where l.melhor)::int,
                   'todos',    count(*)::int)
            from app.lista_para_a_meta_pessoas() l);
end $$;
revoke all on function public.lista_para_a_meta_previa() from public, anon;
grant execute on function public.lista_para_a_meta_previa() to authenticated;
comment on function public.lista_para_a_meta_previa() is
  'Quantas pessoas iriam na lista para a Meta: os melhores e todos (Imova, 17/12/2026). Só as contas, sem número.';

create or replace function public.lista_para_a_meta(p_quais text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_pessoas jsonb;
begin
  perform app.relatorio_imova_porteira();
  if p_quais is null or p_quais not in ('melhores', 'todos') then
    raise exception 'Escolha "melhores" ou "todos"' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('telefone', l.telefone, 'nome', l.nome)
                            order by l.telefone), '[]'::jsonb)
    into v_pessoas
    from app.lista_para_a_meta_pessoas() l
   where p_quais = 'todos' or l.melhor;

  insert into public.pii_access_log (actor_id, actor_role, action, entity_type, scope)
  values (auth.uid(), app.role()::text, 'export_csv', 'lista_para_a_meta',
          jsonb_build_object('destino', 'meta', 'quais', p_quais, 'quantos', jsonb_array_length(v_pessoas)));

  return jsonb_build_object('quais', p_quais, 'pessoas', v_pessoas);
end $$;
revoke all on function public.lista_para_a_meta(text) from public, anon;
grant execute on function public.lista_para_a_meta(text) to authenticated;
comment on function public.lista_para_a_meta(text) is
  'A lista de clientes para subir no Gerenciador de Anúncios da Meta (Imova, 17/12/2026): "melhores" ou "todos", número inteiro e nome. Cada pedido fica em pii_access_log (export_csv, destino meta).';

  $ddl$;
end $lista$;
