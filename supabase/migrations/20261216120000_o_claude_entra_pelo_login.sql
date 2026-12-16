-- =============================================================================
-- TRIADE — O Claude entra pelo login (16/12/2026), nas duas empresas
--
-- O conector MCP (`supabase/functions/mcp`, no ar desde 16/12) entrava só com
-- uma chave da API colada no Claude. Agora a pessoa também pode só adicionar o
-- endereço no Claude e clicar em "Conectar": o Claude abre o login do Tríade
-- (o servidor OAuth 2.1 do Supabase Auth), ela entra com a conta de sempre, vê
-- a tela `/oauth/consent` do site, escolhe o que o Claude pode e permite.
--
-- Decisões do dono (16/12/2026): só admin e gestor conectam (o SDR vê o
-- telefone mascarado e a API entrega o número inteiro); a pessoa escolhe as
-- permissões na tela.
--
-- O desenho reaproveita a API inteira: cada conexão autorizada vira uma linha
-- em `app.api_chaves`, em nome de quem autorizou, com `conexao_cliente` (o
-- client_id que o Supabase deu ao Claude) e um `resumo` que não vem de chave
-- nenhuma: o SHA-256 de 'oauth:<usuário>:<cliente>'. A função `mcp` confere o
-- token do login com o Supabase, calcula o mesmo resumo e chama
-- `public.api_atender` como sempre. Escopos, limite por minuto, registro das
-- chamadas, "em nome de", dono que perdeu o acesso e o botão Revogar de
-- Ajustes → Integrações valem sem uma linha nova na porta.
--
-- Ninguém chega a esse resumo sem o token: ele não é o SHA-256 de uma chave
-- `trd_…` (achar uma chave com esse resumo é quebrar o SHA-256), e só a função
-- `mcp`, depois de o Supabase validar o token, o calcula.
-- =============================================================================

alter table app.api_chaves
  add column if not exists conexao_cliente text,
  add column if not exists conexao_cliente_nome text;

comment on column app.api_chaves.conexao_cliente is
  'Preenchida quando a linha é uma conexão do Claude pelo login (OAuth): o client_id que o Supabase Auth deu ao aplicativo. Vazia nas chaves criadas em Ajustes → Integrações.';
comment on column app.api_chaves.conexao_cliente_nome is
  'O nome que o aplicativo deu a si mesmo ao se registrar (ex.: "Claude"), para a tela.';

create unique index if not exists api_chaves_conexao_un
  on app.api_chaves (em_nome_de, conexao_cliente) where conexao_cliente is not null;

-- ---------------------------------------------------------------------------
-- O resumo de uma conexão. A função `mcp` calcula o mesmo em TypeScript
-- (`resumoDaConexao`); o teste pgTAP confere os dois com o mesmo exemplo.
-- ---------------------------------------------------------------------------
create or replace function app.mcp_resumo_da_conexao(p_usuario uuid, p_cliente text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest('oauth:' || p_usuario::text || ':' || p_cliente, 'sha256'), 'hex')
$$;
comment on function app.mcp_resumo_da_conexao(uuid, text) is
  'SHA-256 de oauth:<usuário>:<cliente>: a "chave" de uma conexão do Claude pelo login em app.api_chaves.resumo.';

-- Os escopos que uma conexão pode ter: os da API menos os webhooks (o conector
-- não tem ferramenta para eles); "ler o sistema inteiro" só para admin, como na chave.
create or replace function app.mcp_escopos_permitidos(p_papel text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['fichas:ler', 'fichas:escrever', 'funil:ler', 'funil:escrever',
               'conversas:ler', 'mensagens:enviar']::text[]
         || case when p_papel = 'admin' then array['sistema:ler']::text[] else '{}'::text[] end
$$;

-- ---------------------------------------------------------------------------
-- A tela de autorização: quem está entrando, se pode conectar e o que escolher.
-- ---------------------------------------------------------------------------
create or replace function public.mcp_conexao_opcoes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_papel text;
  v_nome  text;
  v_perm  text[];
begin
  if v_uid is null then
    raise exception 'Entre no CRM para autorizar o Claude' using errcode = '42501';
  end if;
  select p.role::text, p.full_name into v_papel, v_nome
    from public.profiles p where p.id = v_uid and p.is_active;
  v_perm := app.mcp_escopos_permitidos(v_papel);
  return jsonb_build_object(
    'empresa', public.empresa_do_banco(),
    'nome', v_nome,
    'papel', v_papel,
    'pode_conectar', coalesce(v_papel in ('admin', 'gestor'), false),
    'escopos', coalesce((select jsonb_agg(e order by ord)
                           from jsonb_array_elements(app.api_escopos()) with ordinality as t(e, ord)
                          where e ->> 'id' = any (v_perm)), '[]'::jsonb));
end $$;
comment on function public.mcp_conexao_opcoes() is
  'Tela /oauth/consent: quem está entrando, se pode conectar o Claude (só admin e gestor) e as permissões que pode dar.';

-- ---------------------------------------------------------------------------
-- A pessoa permitiu: grava (ou renova) a conexão em nome dela.
-- ---------------------------------------------------------------------------
create or replace function public.mcp_conexao_autorizar(p_cliente text, p_cliente_nome text, p_escopos text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_papel   text;
  v_cliente text := btrim(coalesce(p_cliente, ''));
  v_rotulo  text := left(btrim(regexp_replace(coalesce(p_cliente_nome, ''), '\s+', ' ', 'g')), 60);
  v_escopos text[];
  v_id      uuid;
begin
  if v_uid is null then
    raise exception 'Entre no CRM para autorizar o Claude' using errcode = '42501';
  end if;
  select p.role::text into v_papel from public.profiles p where p.id = v_uid and p.is_active;
  if v_papel is null or v_papel not in ('admin', 'gestor') then
    return jsonb_build_object('ok', false, 'motivo', 'so_admin_e_gestor');
  end if;
  if v_cliente !~ '^[A-Za-z0-9._:-]{1,200}$' then
    return jsonb_build_object('ok', false, 'motivo', 'cliente_invalido');
  end if;
  select array_agg(distinct e order by e) into v_escopos from unnest(coalesce(p_escopos, '{}'::text[])) e;
  if v_escopos is null or not v_escopos <@ app.mcp_escopos_permitidos(v_papel) then
    return jsonb_build_object('ok', false, 'motivo', 'escopos_invalidos');
  end if;
  if char_length(v_rotulo) < 2 then v_rotulo := 'Conector MCP'; end if;

  insert into app.api_chaves (nome, prefixo, resumo, escopos, em_nome_de, criada_por,
                              conexao_cliente, conexao_cliente_nome)
  values (v_rotulo || ' (login)', 'login', app.mcp_resumo_da_conexao(v_uid, v_cliente), v_escopos,
          v_uid, v_uid, v_cliente, v_rotulo)
  on conflict (resumo) do update
     set escopos = excluded.escopos,
         nome = excluded.nome,
         conexao_cliente_nome = excluded.conexao_cliente_nome,
         -- Autorizar de novo pela tela reabre a conexão revogada (é a própria pessoa).
         revogada_em = null,
         revogada_por = null
  returning id into v_id;

  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
  values (v_uid, v_papel, 'INSERT', 'api_chaves', v_id::text,
          jsonb_build_object('conexao', 'oauth', 'cliente', v_rotulo, 'escopos', v_escopos,
                             'em_nome_de', v_uid));

  return jsonb_build_object('ok', true, 'id', v_id, 'escopos', to_jsonb(v_escopos));
end $$;
comment on function public.mcp_conexao_autorizar(text, text, text[]) is
  'A tela /oauth/consent grava a conexão do Claude pelo login em nome de quem está logado (só admin e gestor), com as permissões escolhidas. Chamar de novo renova e reabre a revogada.';

-- ---------------------------------------------------------------------------
-- Ajustes → Integrações: a mesma lista, agora dizendo quais linhas são conexões.
-- (Cópia de 20261117200000 com `login` e `cliente_nome` a mais.)
-- ---------------------------------------------------------------------------
create or replace function public.api_integracoes()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.admin_ou_gestor() then
    raise exception 'Só admin e gestor veem as integrações' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'empresa', public.empresa_do_banco(),
    'escopos', app.api_escopos(),
    'eventos', app.api_eventos(),
    'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.full_name, 'papel', p.role)
                                          order by p.full_name)
                           from public.profiles p
                          where p.is_active and p.role in ('admin', 'gestor')), '[]'::jsonb),
    'chaves', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', k.id, 'nome', k.nome, 'prefixo', k.prefixo, 'escopos', to_jsonb(k.escopos),
                                 'em_nome_de', app.api_pessoa(k.em_nome_de),
                                 'em_nome_de_tem_acesso', exists (select 1 from public.profiles p
                                                                   where p.id = k.em_nome_de and p.is_active
                                                                     and p.role in ('admin', 'gestor')),
                                 'criada_por', app.api_pessoa(k.criada_por),
                                 'criada_em', k.criada_em, 'usada_em', k.usada_em,
                                 'revogada_em', k.revogada_em, 'revogada_por', app.api_pessoa(k.revogada_por),
                                 'limite_por_minuto', k.limite_por_minuto,
                                 'login', k.conexao_cliente is not null,
                                 'cliente', k.conexao_cliente,
                                 'cliente_nome', k.conexao_cliente_nome,
                                 'chamadas_24h', (select count(*) from app.api_chamadas c
                                                   where c.chave_id = k.id and c.em > now() - interval '24 hours'),
                                 'erros_24h', (select count(*) from app.api_chamadas c
                                                where c.chave_id = k.id and c.em > now() - interval '24 hours'
                                                  and c.status >= 400))
                               order by (k.revogada_em is not null), k.criada_em desc)
                          from app.api_chaves k), '[]'::jsonb),
    'webhooks', coalesce((select jsonb_agg(app.api_webhook_json(w.id) order by w.criado_em desc)
                            from app.api_webhooks w), '[]'::jsonb));
end $$;
comment on function public.api_integracoes() is
  'Ajustes → Integrações: chaves da API (sem a chave, que não existe no banco) e conexões do Claude pelo login (login = true), webhooks, escopos, eventos e quem pode ser o "em nome de". Só admin e gestor.';

-- ---------------------------------------------------------------------------
-- Revogar (Ajustes → Integrações): numa conexão pelo login, desliga também o
-- consentimento e as sessões daquele aplicativo no Supabase Auth. Assim o
-- token e o refresh param na hora, e quem quiser voltar passa pela tela de
-- novo (sem o consentimento, o Supabase não aprova sozinho). A linha em
-- `app.api_chaves` é o que trava de verdade; o resto é para não sobrar nada.
-- (Cópia de 20261117200000 com o bloco da conexão.)
-- ---------------------------------------------------------------------------
create or replace function public.api_chave_revogar(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dono    uuid;
  v_cliente text;
  v_login   text := null;
begin
  if not app.admin_ou_gestor() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update app.api_chaves set revogada_em = now(), revogada_por = auth.uid()
   where id = p_id and revogada_em is null
  returning em_nome_de, conexao_cliente into v_dono, v_cliente;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'chave_inexistente');
  end if;

  if v_cliente is not null then
    begin
      update auth.oauth_consents set revoked_at = now()
       where user_id = v_dono and client_id::text = v_cliente and revoked_at is null;
      delete from auth.sessions where user_id = v_dono and oauth_client_id::text = v_cliente;
      v_login := 'desfeito';
    exception when others then
      -- Sem acesso ao esquema do Auth: a linha revogada já barra cada chamada.
      v_login := 'so_no_crm';
    end;
  end if;

  insert into public.audit_log (actor_id, actor_role, action, table_name, row_id, new_data)
  values (auth.uid(), app.role()::text, 'UPDATE', 'api_chaves', p_id::text,
          jsonb_strip_nulls(jsonb_build_object('revogada', true, 'login', v_login)));
  return jsonb_build_object('ok', true);
end $$;
comment on function public.api_chave_revogar(uuid) is
  'Revoga uma chave da API ou uma conexão do Claude pelo login: a próxima chamada recebe 401. Na conexão, desfaz também o consentimento e as sessões no Supabase Auth (a pessoa pode conectar de novo pela tela). Só admin e gestor.';

revoke all on function app.mcp_resumo_da_conexao(uuid, text) from public, anon, authenticated;
revoke all on function app.mcp_escopos_permitidos(text) from public, anon, authenticated;
revoke all on function public.mcp_conexao_opcoes() from public, anon;
revoke all on function public.mcp_conexao_autorizar(text, text, text[]) from public, anon;
grant execute on function public.mcp_conexao_opcoes() to authenticated;
grant execute on function public.mcp_conexao_autorizar(text, text, text[]) to authenticated;
