-- =====================================================================
-- A IA que atende manda as fotos do imóvel quando o cliente pede (Imova, 08/12/2026)
--
-- Pedido do dono (08/12/2026), vendo o Ladik pedir "fotos e valores" do terreno de
-- Pipa e a IA passar a conversa para o Rafael: "Quando algum cliente pedir as fotos do
-- terreno da pipa a IA deve mandar as fotos que estão cadastradas no CRM. Pode enviar
-- para todos os clientes que pedirem a partir de agora." E, na resposta seguinte: "a
-- única coisa que diferencia o TE0007 do TE0008 é o tamanho do m² do terreno, mas é o
-- mesmo terreno, então a gente pode usar a imagem de um único anúncio desses ao invés de
-- mandar um de cada. Caso a gente mande as imagens de algum desses terrenos e o cliente
-- pedir o do outro terreno (que só muda a metragem), a IA deve falar que as fotos são as
-- mesmas, só muda a metragem do terreno."
--
-- Até aqui a IA mandava uma foto só: a de capa, para o cliente confirmar o imóvel
-- (20261124170000). Pedido de mais fotos ia para a equipe (nota 2 f do caderno).
--
-- O CAMINHO: a IA (`atendente-imova@v13`) devolve, junto do texto, o código do imóvel
-- cujas fotos o cliente pediu (`fotosDoImovel`). O worker manda o texto pela porta de
-- sempre, copia as fotos do anúncio do balde `anuncios` para o balde `mensagens`
-- (`ia/<conversa>/...`) e chama `ia_atendente_mandar_fotos`, que põe as fotos na fila,
-- uma por mensagem, sem legenda, logo depois do texto. O worker-wa manda na ordem da
-- fila, que é a ordem do anúncio.
--
-- O QUE MUDA (só na Imova):
--   * `app_settings` 'ia.fotos_do_imovel': de quais imóveis a IA pode mandar as fotos e
--     as fotos de qual anúncio vão. Começa com o terreno de Pipa: TE0007 e TE0008 mandam
--     as do TE0007 (o mesmo terreno; o dono pediu um conjunto só).
--   * `public.ia_atendente_fotos_que_manda()`: a lista para o worker pôr nas instruções.
--   * `public.ia_atendente_fotos_do_imovel(codigo, conversa)`: as fotos (até 10, na ordem
--     do anúncio) de um imóvel liberado, para o worker copiar, e se já foram na conversa.
--   * `public.ia_atendente_mandar_fotos(...)`: a única porta das fotos. As travas são as
--     da foto de capa (a IA atende, não chegou mensagem nova, o texto já saiu, teto por
--     hora) e mais: o imóvel está liberado, cada arquivo está no balde `mensagens` sob
--     `ia/<conversa>/`, e as fotos daquele anúncio ainda não foram mandadas nesta
--     conversa. Ou saem todas, ou nenhuma. Cada foto ganha a sua linha em `ia_respostas`
--     (detalhes.foto = o código, detalhes.album = {de, pedido, n, total}), que é o que tira
--     a foto do teto de falas do robô (`app.wa_bot_falas`).
--   * `app.ia_atendente_autoriza`: a foto do álbum sai sem legenda (corpo nulo), então
--     ela é autorizada pela linha do álbum criada na mesma transação.
--   * O teto por hora da IA (`app.ia_atendente_dizer`, `public.ia_atendente_mostrar_foto`
--     e a porta nova) conta o álbum como UMA fala: 9 fotos não podem calar a IA pelo resto
--     da hora.
--
-- O que a IA lê na conversa não muda de forma: cada foto que ela mandou aparece como
-- "[foto do anúncio TE0007 que você mandou]" (o ramo de 20261124170000).
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER (na Imova):
--   delete from public.app_settings where key = 'ia.fotos_do_imovel';   -- a IA para de
--     ver a lista e nenhuma foto passa pela porta (fotos_nao_liberadas);
--   drop function public.ia_atendente_mandar_fotos(uuid, uuid, text, text[], jsonb, bigint, text);
--   drop function public.ia_atendente_fotos_do_imovel(text, uuid);
--   drop function public.ia_atendente_fotos_que_manda();
--   reaplicar `app.ia_atendente_autoriza` de 20261106170000 e tirar a linha
--   "and coalesce((r.detalhes -> 'album' ->> 'n')::int, 1) = 1" do teto de
--   `app.ia_atendente_dizer` e de `public.ia_atendente_mostrar_foto`.
--   O worker volta à v12 sozinho quando `ia_atendente_fotos_que_manda` não existe.
-- =====================================================================

do $imova$
declare
  v_teto_antes  text := E'  select count(*) into v_hora from public.ia_respostas r\n'
                     || E'   where r.conversation_id = p_conversation_id and r.message_id is not null\n'
                     || E'     and r.criada_em > now() - interval ''1 hour'';';
  v_teto_depois text := E'  select count(*) into v_hora from public.ia_respostas r\n'
                     || E'   where r.conversation_id = p_conversation_id and r.message_id is not null\n'
                     || E'     and r.criada_em > now() - interval ''1 hour''\n'
                     || E'     -- O álbum de fotos conta como uma fala (08/12/2026).\n'
                     || E'     and coalesce((r.detalhes -> ''album'' ->> ''n'')::int, 1) = 1;';
  v_funcao text;
  v_def    text;
  v_vezes  int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. De quais imóveis a IA manda as fotos
  -- -------------------------------------------------------------------
  insert into public.app_settings (key, value, description)
  values ('ia.fotos_do_imovel',
          '{"TE0007": "TE0007", "TE0008": "TE0007"}'::jsonb,
          'A IA que atende manda as fotos destes imóveis quando o cliente pede (Imova, 08/12/2026). '
          || 'Cada chave é o código que o cliente pede; o valor é o código do anúncio cujas fotos vão. '
          || 'TE0007 e TE0008 são o mesmo terreno de Pipa (só muda o m²): vão as fotos do TE0007, '
          || 'pedido do dono. Tirar um código daqui faz a IA voltar a passar o pedido de fotos para a equipe.')
  on conflict (key) do nothing;

  -- -------------------------------------------------------------------
  -- 2. As fotos de um imóvel liberado
  -- -------------------------------------------------------------------
  execute $ddl$
drop function if exists public.ia_atendente_fotos_do_imovel(text);
create or replace function public.ia_atendente_fotos_do_imovel(p_codigo text,
                                                               p_conversation_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg     jsonb := coalesce((select s.value from public.app_settings s
                                where s.key = 'ia.fotos_do_imovel'), '{}'::jsonb);
  v_pedido  text;
  v_de      text;
  v_anuncio uuid;
  v_codigo  text;
  v_cam     text[];
begin
  if jsonb_typeof(v_cfg) <> 'object' or nullif(btrim(coalesce(p_codigo, '')), '') is null then
    return null;
  end if;
  select e.key, e.value into v_pedido, v_de
    from jsonb_each_text(v_cfg) e
   where upper(btrim(e.key)) = upper(btrim(p_codigo))
   limit 1;
  if v_pedido is null then
    return null;
  end if;
  -- O imóvel pedido tem de existir (e não estar excluído), e o das fotos também.
  if app.agenda_anuncio_do_codigo(v_pedido) is null then
    return null;
  end if;
  v_anuncio := app.agenda_anuncio_do_codigo(v_de);
  if v_anuncio is null then
    return null;
  end if;
  select a.codigo into v_codigo from public.anuncios a where a.id = v_anuncio;
  select array_agg(x.caminho order by x.posicao, x.criada_em, x.id) into v_cam
    from (select f.caminho, f.posicao, f.criada_em, f.id
            from public.anuncio_fotos f
           where f.anuncio_id = v_anuncio
           order by f.posicao, f.criada_em, f.id
           limit 10) x;
  if coalesce(cardinality(v_cam), 0) = 0 then
    return null;
  end if;
  return jsonb_build_object(
    'codigo', (select a.codigo from public.anuncios a where a.id = app.agenda_anuncio_do_codigo(v_pedido)),
    'fotos_de', v_codigo,
    'anuncio_id', v_anuncio,
    'caminhos', to_jsonb(v_cam))
    -- Com a conversa: as fotos deste anúncio já foram nela? (o worker nem copia)
    || case when p_conversation_id is null then '{}'::jsonb
            else jsonb_build_object('ja_mandadas', exists (
                   select 1 from public.ia_respostas r
                    where r.conversation_id = p_conversation_id and r.message_id is not null
                      and r.detalhes -> 'album' ->> 'de' = v_codigo)) end;
end $$;
comment on function public.ia_atendente_fotos_do_imovel(text, uuid) is
  'Porta do worker de IA (Imova, 08/12/2026): as fotos (até 10, na ordem do anúncio, no balde anuncios) que a IA pode mandar quando o cliente pede as fotos deste imóvel, segundo app_settings ia.fotos_do_imovel; com a conversa, diz também se elas já foram nela (ja_mandadas). Nulo: imóvel não liberado, desconhecido ou sem foto.';
revoke all on function public.ia_atendente_fotos_do_imovel(text, uuid) from public, anon, authenticated;
grant execute on function public.ia_atendente_fotos_do_imovel(text, uuid) to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A lista para as instruções da IA
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_atendente_fotos_que_manda()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'codigo', f ->> 'codigo',
           'fotos_de', f ->> 'fotos_de',
           'quantas', jsonb_array_length(f -> 'caminhos'))
           order by f ->> 'codigo'), '[]'::jsonb)
    from (select public.ia_atendente_fotos_do_imovel(e.key) as f
            from jsonb_each_text(coalesce((select s.value from public.app_settings s
                                            where s.key = 'ia.fotos_do_imovel'
                                              and jsonb_typeof(s.value) = 'object'), '{}'::jsonb)) e) x
   where x.f is not null
$$;
comment on function public.ia_atendente_fotos_que_manda() is
  'Porta do worker de IA (Imova, 08/12/2026): os imóveis cujas fotos a IA pode mandar ([{codigo, fotos_de, quantas}]), para entrar nas instruções dela. Só os que existem e têm foto.';
revoke all on function public.ia_atendente_fotos_que_manda() from public, anon, authenticated;
grant execute on function public.ia_atendente_fotos_que_manda() to service_role;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. A foto do álbum sai sem legenda
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_atendente_autoriza(p_conversation_id uuid, p_body text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (
            select 1 from public.ia_respostas r
             where r.conversation_id = p_conversation_id
               and r.message_id is null
               and r.acao <> 'nao_respondeu'
               and r.corpo = p_body
               and r.criada_em = now())
          -- A foto do álbum (08/12/2026): sem legenda, autorizada pela linha dela,
          -- criada nesta mesma transação por public.ia_atendente_mandar_fotos.
          or (p_body is null and exists (
            select 1 from public.ia_respostas r
             where r.conversation_id = p_conversation_id
               and r.message_id is null
               and r.acao = 'respondeu'
               and r.detalhes ? 'album'
               and r.criada_em = now())))
     and app.ia_atende(p_conversation_id)
$$;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O álbum conta como uma fala no teto por hora
  -- -------------------------------------------------------------------
  foreach v_funcao in array array['app.ia_atendente_dizer', 'public.ia_atendente_mostrar_foto'] loop
    v_def := pg_get_functiondef(v_funcao::regproc);
    if position('-- O álbum de fotos conta como uma fala' in v_def) > 0 then
      raise notice '% já conta o álbum como uma fala: nada a trocar.', v_funcao;
      continue;
    end if;
    v_vezes := (char_length(v_def) - char_length(replace(v_def, v_teto_antes, ''))) / char_length(v_teto_antes);
    if v_vezes <> 1 then
      raise exception '% não tem o teto por hora exatamente uma vez (achei %): nada foi trocado.', v_funcao, v_vezes;
    end if;
    execute replace(v_def, v_teto_antes, v_teto_depois);
  end loop;

  -- -------------------------------------------------------------------
  -- 6. A porta das fotos
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_atendente_mandar_fotos(
  p_conversation_id uuid, p_em_resposta_a uuid, p_imovel_codigo text, p_caminhos text[],
  p_detalhes jsonb default '{}'::jsonb, p_ai_run_id bigint default null,
  p_prompt_version text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg     jsonb := app.ia_atendente_config();
  v_teto    int := greatest(coalesce((v_cfg ->> 'teto_por_hora')::int, 20), 1);
  v_fotos   jsonb;
  v_de      text;
  v_pedido  text;
  v_anuncio uuid;
  v_total   int := coalesce(cardinality(p_caminhos), 0);
  v_ultima  uuid;
  v_hora    int;
  v_i       int;
  v_resp    uuid;
  v_msg     uuid;
  v_quando  timestamptz;
  v_msgs    uuid[] := '{}';
begin
  perform 1 from public.conversations where id = p_conversation_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'conversa_nao_existe');
  end if;
  if not app.ia_atende(p_conversation_id) then
    return jsonb_build_object('ok', false, 'motivo', 'ia_nao_atende');
  end if;

  v_fotos := public.ia_atendente_fotos_do_imovel(p_imovel_codigo);
  if v_fotos is null then
    return jsonb_build_object('ok', false, 'motivo', 'fotos_nao_liberadas');
  end if;
  v_de := v_fotos ->> 'fotos_de';
  v_pedido := v_fotos ->> 'codigo';
  v_anuncio := (v_fotos ->> 'anuncio_id')::uuid;

  if v_total = 0 then
    return jsonb_build_object('ok', false, 'motivo', 'sem_fotos');
  end if;
  if v_total > 10 then
    return jsonb_build_object('ok', false, 'motivo', 'fotos_demais');
  end if;
  if (select count(distinct c) from unnest(p_caminhos) c) <> v_total then
    return jsonb_build_object('ok', false, 'motivo', 'arquivo_repetido');
  end if;
  -- Cada arquivo é uma cópia que o worker pôs no balde das mensagens, na pasta da conversa.
  if exists (select 1 from unnest(p_caminhos) c
              where c is null
                 or c not like 'ia/' || p_conversation_id::text || '/%'
                 or not exists (select 1 from storage.objects o
                                 where o.bucket_id = 'mensagens' and o.name = c)) then
    return jsonb_build_object('ok', false, 'motivo', 'arquivo_nao_existe');
  end if;

  -- Chegou mensagem do cliente depois da que ela leu? As fotos estão velhas.
  select m.id into v_ultima from public.messages m
   where m.conversation_id = p_conversation_id
     and m.direction = 'in'::app.msg_direction
     and m.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
   order by m.created_at desc, m.id desc
   limit 1;
  if p_em_resposta_a is null or v_ultima is distinct from p_em_resposta_a then
    return jsonb_build_object('ok', false, 'motivo', 'chegou_mensagem_nova');
  end if;

  -- As fotos vêm depois do texto daquela resposta, e nenhuma outra foto saiu nela.
  if not exists (select 1 from public.ia_respostas r
                  where r.em_resposta_a = p_em_resposta_a and r.message_id is not null
                    and not (r.detalhes ? 'foto')) then
    return jsonb_build_object('ok', false, 'motivo', 'sem_texto_antes');
  end if;
  if exists (select 1 from public.ia_respostas r
              where r.em_resposta_a = p_em_resposta_a and r.message_id is not null
                and r.detalhes ? 'foto') then
    return jsonb_build_object('ok', false, 'motivo', 'foto_ja_mandada');
  end if;
  -- As fotos deste anúncio já foram nesta conversa: não vão de novo (o mesmo terreno
  -- pedido pelo outro código também cai aqui).
  if exists (select 1 from public.ia_respostas r
              where r.conversation_id = p_conversation_id and r.message_id is not null
                and r.detalhes -> 'album' ->> 'de' = v_de) then
    return jsonb_build_object('ok', false, 'motivo', 'fotos_ja_mandadas');
  end if;

  select count(*) into v_hora from public.ia_respostas r
   where r.conversation_id = p_conversation_id and r.message_id is not null
     and r.criada_em > now() - interval '1 hour'
     and coalesce((r.detalhes -> 'album' ->> 'n')::int, 1) = 1;
  if v_hora >= v_teto then
    return jsonb_build_object('ok', false, 'motivo', 'teto_por_hora');
  end if;

  -- Todas ou nenhuma: a recusa da porteira numa foto desfaz as anteriores.
  begin
    for v_i in 1 .. v_total loop
      insert into public.ia_respostas (conversation_id, em_resposta_a, corpo, acao, detalhes,
                                       ai_run_id, prompt_version)
      values (p_conversation_id, p_em_resposta_a,
              '[foto ' || v_i || ' de ' || v_total || ' do anúncio ' || v_de || ']', 'respondeu',
              coalesce(p_detalhes, '{}'::jsonb)
                || jsonb_build_object('foto', v_de, 'anuncio_id', v_anuncio,
                                      'album', jsonb_build_object('de', v_de, 'pedido', v_pedido,
                                                                  'n', v_i, 'total', v_total)),
              p_ai_run_id, p_prompt_version)
      returning id into v_resp;

      -- A hora de cada foto, crescente: com o `now()` da transação as nove teriam a mesma, e
      -- a conversa no CRM (que ordena pela hora) as mostraria fora da ordem do anúncio.
      v_quando := greatest(clock_timestamp(), coalesce(v_quando, now()) + interval '1 millisecond');
      insert into public.messages (conversation_id, direction, type, status, body,
                                   media_path, media_mime, author_kind, origin, created_at)
      values (p_conversation_id, 'out'::app.msg_direction, 'image'::app.msg_type,
              'queued'::app.msg_status, null, p_caminhos[v_i], 'image/jpeg', 'bot_ai', 'crm', v_quando)
      returning id into v_msg;

      update public.ia_respostas set message_id = v_msg where id = v_resp;
      v_msgs := v_msgs || v_msg;
    end loop;
  exception when others then
    -- A porteira recusou (contato suprimido, janela fechada, teto...): nenhuma foto
    -- sai, e fica o registro do porquê.
    insert into public.ia_respostas (conversation_id, em_resposta_a, corpo, acao, detalhes,
                                     ai_run_id, prompt_version)
    values (p_conversation_id, p_em_resposta_a,
            '[' || v_total || ' fotos do anúncio ' || v_de || ']', 'nao_respondeu',
            coalesce(p_detalhes, '{}'::jsonb)
              || jsonb_build_object('quis', 'fotos', 'fotos_de', v_de, 'pedido', v_pedido,
                                    'motivo', 'porteira', 'erro', left(sqlerrm, 300)),
            p_ai_run_id, p_prompt_version);
    return jsonb_build_object('ok', false, 'motivo', 'porteira', 'erro', sqlerrm);
  end;

  return jsonb_build_object('ok', true, 'codigo', v_pedido, 'fotos_de', v_de,
                            'mensagens', to_jsonb(v_msgs), 'total', v_total);
end $$;
comment on function public.ia_atendente_mandar_fotos(uuid, uuid, text, text[], jsonb, bigint, text) is
  'Porta do worker de IA (Imova, 08/12/2026): as fotos do imóvel que o cliente pediu, uma por mensagem, sem legenda, logo depois do texto da mesma resposta. Confere o que a foto de capa confere (a IA atende, não chegou mensagem nova, o texto já saiu, teto por hora; o álbum conta como uma fala) e mais: o imóvel está em app_settings ia.fotos_do_imovel, cada arquivo está no balde mensagens sob ia/<conversa>/, e as fotos daquele anúncio ainda não foram nesta conversa. Todas ou nenhuma. Cada foto registra a sua linha em ia_respostas (detalhes.foto e detalhes.album).';
revoke all on function public.ia_atendente_mandar_fotos(uuid, uuid, text, text[], jsonb, bigint, text) from public, anon, authenticated;
grant execute on function public.ia_atendente_mandar_fotos(uuid, uuid, text, text[], jsonb, bigint, text) to service_role;
  $ddl$;
end $imova$;
