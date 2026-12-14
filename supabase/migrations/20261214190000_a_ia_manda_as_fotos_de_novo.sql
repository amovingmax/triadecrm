-- =====================================================================
-- A IA manda as fotos do imóvel de novo quando o cliente pede de novo (Imova, 14/12/2026)
--
-- Primeira resposta real depois do tom novo (14/12/2026 17h12): um cliente que recebeu as
-- fotos do terreno de Pipa no dia 10 voltou pelo anúncio com "Quero ver fotos e valores", e
-- a IA respondeu "As fotos você já recebeu no dia 10". O dono pediu: quando o cliente pedir
-- as fotos de novo, a IA manda de novo, mesmo que já tenham ido antes.
--
-- Até aqui as fotos de um anúncio iam uma vez só por conversa, em três lugares: o caderno
-- (FICHA 4 b), as instruções da IA (AS FOTOS DO IMÓVEL da `atendente-imova@v13`) e esta
-- trava no banco (20261208210000). Esta migração tira a trava do banco; a v14 e o caderno
-- mudam junto.
--
-- O QUE MUDA (só na Imova):
--   * `public.ia_atendente_mandar_fotos`: sai a recusa `fotos_ja_mandadas`. Continuam todas
--     as outras travas, entre elas um álbum por mensagem do cliente (`foto_ja_mandada`) e o
--     teto por hora (o álbum conta como uma fala).
--   * `public.ia_atendente_fotos_do_imovel`: `ja_mandadas` passa a ser sempre false (o worker
--     deixava de copiar as fotos quando era true).
--   O que dizer quando ele pede as do outro terreno, que usa as mesmas fotos (são as mesmas,
--   só muda a metragem), continua com a IA, pelo caderno.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER (na Imova): reaplicar as duas funções como estão em 20261208210000 (seções
-- 2 e 6), ou trocar de volta os dois trechos abaixo (v_*_depois → v_*_antes).
-- =====================================================================

do $imova$
declare
  v_trava_antes  text := E'  -- As fotos deste anúncio já foram nesta conversa: não vão de novo (o mesmo terreno\n'
                      || E'  -- pedido pelo outro código também cai aqui).\n'
                      || E'  if exists (select 1 from public.ia_respostas r\n'
                      || E'              where r.conversation_id = p_conversation_id and r.message_id is not null\n'
                      || E'                and r.detalhes -> ''album'' ->> ''de'' = v_de) then\n'
                      || E'    return jsonb_build_object(''ok'', false, ''motivo'', ''fotos_ja_mandadas'');\n'
                      || E'  end if;\n';
  v_trava_depois text := E'  -- As fotos do mesmo anúncio vão de novo quando o cliente pede de novo (14/12/2026):\n'
                      || E'  -- quem decide é a IA, pelo caderno. Aqui fica um álbum por mensagem do cliente.\n';
  v_campo_antes  text := E'            else jsonb_build_object(''ja_mandadas'', exists (\n'
                      || E'                   select 1 from public.ia_respostas r\n'
                      || E'                    where r.conversation_id = p_conversation_id and r.message_id is not null\n'
                      || E'                      and r.detalhes -> ''album'' ->> ''de'' = v_codigo)) end;';
  v_campo_depois text := E'            -- Desde 14/12/2026 as fotos podem ir de novo: nunca constam como já mandadas.\n'
                      || E'            else jsonb_build_object(''ja_mandadas'', false) end;';
  v_alvo   text;
  v_antes  text;
  v_depois text;
  v_def    text;
  v_vezes  int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A IA que atende é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  foreach v_alvo in array array[
    'public.ia_atendente_mandar_fotos(uuid,uuid,text,text[],jsonb,bigint,text)',
    'public.ia_atendente_fotos_do_imovel(text,uuid)'] loop
    if v_alvo like 'public.ia_atendente_mandar_fotos%' then
      v_antes := v_trava_antes;  v_depois := v_trava_depois;
    else
      v_antes := v_campo_antes;  v_depois := v_campo_depois;
    end if;
    v_def := pg_get_functiondef(v_alvo::regprocedure);
    if position(v_depois in v_def) > 0 then
      raise notice '% já manda as fotos de novo: nada a trocar.', v_alvo;
      continue;
    end if;
    v_vezes := (char_length(v_def) - char_length(replace(v_def, v_antes, ''))) / char_length(v_antes);
    if v_vezes <> 1 then
      raise exception '% não tem o trecho das fotos já mandadas exatamente uma vez (achei %): nada foi trocado.',
        v_alvo, v_vezes;
    end if;
    execute replace(v_def, v_antes, v_depois);
  end loop;

  comment on function public.ia_atendente_fotos_do_imovel(text, uuid) is
    'Porta do worker de IA (Imova, 08/12/2026): as fotos (até 10, na ordem do anúncio, no balde anuncios) que a IA pode mandar quando o cliente pede as fotos deste imóvel, segundo app_settings ia.fotos_do_imovel. Desde 14/12/2026 as fotos podem ir de novo na mesma conversa: com a conversa, ja_mandadas vem sempre false. Nulo: imóvel não liberado, desconhecido ou sem foto.';
  comment on function public.ia_atendente_mandar_fotos(uuid, uuid, text, text[], jsonb, bigint, text) is
    'Porta do worker de IA (Imova, 08/12/2026): as fotos do imóvel que o cliente pediu, uma por mensagem, sem legenda, logo depois do texto da mesma resposta. Confere o que a foto de capa confere (a IA atende, não chegou mensagem nova, o texto já saiu, teto por hora; o álbum conta como uma fala) e mais: o imóvel está em app_settings ia.fotos_do_imovel e cada arquivo está no balde mensagens sob ia/<conversa>/. Um álbum por mensagem do cliente; desde 14/12/2026 as fotos do mesmo anúncio podem ir de novo quando ele pede de novo. Todas ou nenhuma. Cada foto registra a sua linha em ia_respostas (detalhes.foto e detalhes.album).';
end $imova$;
