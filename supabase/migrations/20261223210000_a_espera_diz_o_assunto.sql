-- =====================================================================
-- A mensagem de espera diz o assunto (Imova, 23/12/2026)
-- =====================================================================
-- Pedido do dono (23/12): respostas mais humanas quando a IA ainda não tem a
-- resposta. Com 2 h de expediente sem decisão, todo cliente recebia a mesma
-- frase ("Paula, ainda estou verificando. Assim que eu tiver a resposta, te
-- retorno por aqui."), e um deles foi chamado de "Cliente" (17/12, ficha sem
-- nome de gente).
--
-- O que muda:
--   1. `app.ia_decisao_assunto`: o assunto da pergunta, por palavra-chave, sem
--      IA e sem custo. Dois assuntos ou nenhum: nulo (a frase fica sem ele, em
--      vez de arriscar o errado).
--   2. `app.ia_decisao_texto_da_espera`: "Paula, não esqueci da sua pergunta
--      sobre o desconto. Ainda estou verificando e te retorno por aqui."
--      Continua com "estou verificando" e "te retorno": é por elas que
--      `app.ia_texto_promete` sabe que há um retorno devido.
--   3. `app.ia_decisao_primeiro_nome`: "Cliente", "Lead", "Terreno" e sigla
--      sem vogal ("MCF") não são nome. Vale também para a resposta da decisão.
--
-- Não muda quando a mensagem sai, para quem nem quantas vezes.
-- Na KOMUNE não faz nada (o aviso de decisão é da Imova).
--
-- COMO DESFAZER: reaplicar `app.ia_decisao_primeiro_nome` de 20261125200000 e
-- `app.ia_decisao_texto_da_espera(text)` e `app.ia_decisoes_avisar_espera` de
-- 20261130140000, e então apagar `app.ia_decisao_texto_da_espera(text, text,
-- text)` e `app.ia_decisao_assunto(text)`.
-- =====================================================================

do $x$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A mensagem de espera da IA é da Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. O assunto da pergunta
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_assunto(p_pergunta text) returns text
language sql
immutable
set search_path = ''
as $$
  -- Um assunto só, ou nenhum: na dúvida, a mensagem fala da pergunta sem dizer qual.
  select case when count(*) = 1 then min(t.assunto) end
    from (values
      ('o desconto',       '\mdescontos?\M'),
      ('o financiamento',  '\mfinanci|\mfgts\M'),
      ('o pagamento',      '\mpagamentos?\M|\mparcel|\mpermuta'),
      ('a localização',    '\mmapas?\M|\mlocaliza[cç]|\monde fica\M|\msat[eé]lite'),
      ('a documentação',   '\mescritura|\mmatr[ií]cula|\mcertid|\mdocument|\mregistro\M'),
      ('a construção',     '\mconstru[cçií]|\medific'),
      ('o condomínio',     '\mcondom[ií]nio'),
      ('o IPTU',           '\miptu\M'),
      ('a energia',        '\menergia\M'),
      ('as fotos',         '\mfotos\M|\mimagens\M|\mv[ií]deos?\M')
    ) as t(assunto, busca)
   where coalesce(p_pergunta, '') ~* t.busca
$$;
  $ddl$;
  execute $c$comment on function app.ia_decisao_assunto(text) is
    'O assunto da pergunta que espera decisão ("o desconto"), por palavra-chave, sem IA (Imova, 23/12/2026). Dois assuntos ou nenhum: nulo.'$c$;
  revoke all on function app.ia_decisao_assunto(text) from public, anon, authenticated;

  -- -------------------------------------------------------------------
  -- 2. A mensagem de espera
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_texto_da_espera(p_nome text, p_tipo text, p_pergunta text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_nome), '') || ', não', 'Não') || ' esqueci da sua '
         || case when p_tipo = 'proposta' then 'proposta'
                 else 'pergunta' || coalesce(' sobre ' || app.ia_decisao_assunto(p_pergunta), '') end
         || '. Ainda estou verificando e te retorno por aqui.'
$$;
  $ddl$;
  execute $c$comment on function app.ia_decisao_texto_da_espera(text, text, text) is
    'O que o cliente ouve quando a decisão demora (Imova, 23/12/2026): o nome, a proposta ou o assunto da pergunta, e que o retorno vem por aqui.'$c$;
  revoke all on function app.ia_decisao_texto_da_espera(text, text, text) from public, anon, authenticated;

  -- -------------------------------------------------------------------
  -- 3. O primeiro nome, só quando é nome de gente
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_primeiro_nome(p_conversa uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when x ~ '^[[:alpha:]][[:alpha:]''-]{1,19}$'
               -- 23/12/2026: sigla ("MCF") e palavra de cadastro ("Cliente") não são nome.
               and x ~* '[aeiouyáàâãéêíóôõúü]'
               and lower(x) not in ('cliente', 'clientes', 'lead', 'contato', 'interessado', 'interessada',
                                    'comprador', 'compradora', 'vendedor', 'vendedora', 'corretor', 'corretora',
                                    'proprietário', 'proprietario', 'proprietária', 'proprietaria',
                                    'inquilino', 'inquilina', 'parceiro', 'parceira', 'fornecedor',
                                    'imobiliária', 'imobiliaria', 'construtora', 'empresa', 'loja', 'casa',
                                    'terreno', 'apartamento', 'sala', 'imóvel', 'imovel', 'placa', 'anúncio',
                                    'anuncio', 'whatsapp', 'teste', 'sem', 'novo', 'nova')
              then upper(substr(x, 1, 1)) || lower(substr(x, 2)) end
    from (select split_part(btrim(coalesce(
                   (select coalesce(nullif(btrim(o.name), ''), nullif(btrim(c.peer_nome), ''))
                      from public.conversations c
                      left join public.organizations o on o.id = c.organization_id
                     where c.id = p_conversa), '')), ' ', 1) as x) s
$$;
  $ddl$;
  revoke all on function app.ia_decisao_primeiro_nome(uuid) from public, anon, authenticated;

  -- -------------------------------------------------------------------
  -- 4. Quem manda a mensagem passa o assunto (o resto é igual a 20261130140000)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisoes_avisar_espera(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_min numeric := greatest(coalesce((app.ia_decisao_lembrete_config() ->> 'cliente_min')::numeric, 120), 1);
  d     record;
  v_r   jsonb;
  v_ok  boolean;
  v_n   integer := 0;
begin
  if app.minutos_no_expediente(p_agora - interval '1 minute', p_agora) <= 0 then
    return 0;
  end if;
  for d in
    select x.id, x.conversation_id, x.tipo, x.pergunta
      from public.ia_decisoes x
      join app.ia_decisoes_esperando(p_agora) e on e.id = x.id
     where x.espera_em is null
       and e.minutos_sem_fala >= v_min
       -- Uma por dia na conversa, mesmo que a pergunta nova substitua a anterior.
       and not exists (select 1 from public.ia_decisoes o
                        where o.conversation_id = x.conversation_id
                          and o.espera_em > p_agora - interval '24 hours')
       -- O cliente acabou de escrever: a IA está respondendo, e as duas falas se cruzariam.
       and not exists (select 1 from public.messages m
                        where m.conversation_id = x.conversation_id
                          and m.direction = 'in'::app.msg_direction
                          and m.created_at > p_agora - interval '5 minutes'
                          and m.created_at <= p_agora)
     order by x.criado_em
       for update of x skip locked
  loop
    begin
      v_r := app.ia_decisao_falar(d.conversation_id,
                                  app.ia_decisao_texto_da_espera(app.ia_decisao_primeiro_nome(d.conversation_id),
                                                                 d.tipo, d.pergunta),
                                  null, jsonb_build_object('decisao', d.id, 'espera', true),
                                  null, 'espera-da-decisao');
    exception when others then
      v_r := jsonb_build_object('ok', false, 'erro', sqlerrm);
    end;
    v_ok := coalesce((v_r ->> 'ok')::boolean, false);
    update public.ia_decisoes
       set espera_em = p_agora,
           espera_mensagem_id = case when v_ok then (v_r ->> 'message_id')::uuid end,
           espera_motivo = case when not v_ok
                                then left(coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'), 300) end
     where id = d.id;
    if v_ok then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;
  $ddl$;
  revoke all on function app.ia_decisoes_avisar_espera(timestamptz) from public, anon, authenticated;

  -- A versão de um argumento só não tem mais quem a chame.
  drop function if exists app.ia_decisao_texto_da_espera(text);
end $x$;
