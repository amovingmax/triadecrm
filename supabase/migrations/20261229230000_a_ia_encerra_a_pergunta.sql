-- =====================================================================
-- "A IA encerra": a pergunta sem resposta não fica no ar (Imova, 29/12/2026)
-- =====================================================================
-- O caso (varredura das conversas, 29/12): de 6 avisos ignorados, 3 deixaram o
-- cliente esperando um "te retorno" que não veio. "Ignorar" (21/12) só tira o
-- aviso da tela. Decisão do dono (29/12): dois botões, "Já respondi" (só some,
-- como hoje) e "A IA encerra" (manda uma frase gentil e segue a conversa).
--
-- O QUE MUDA:
--   * `ia_decisoes.escolha` ganha 'encerrar'.
--   * `public.ia_decisao_encerrar(id)`: um admin encerra a PERGUNTA aberta. O
--     cliente recebe "Paula, sobre o desconto: não consegui confirmar isso para
--     você..." pela mesma porta das outras respostas do aviso
--     (`app.ia_decisao_falar`: a IA, ou o admin se alguém assumiu a conversa), e
--     a IA segue atendendo. O retorno prometido conta como dado.
--   * `public.ia_decisao_encerrar_previa(id)`: o texto exato, para a tela mostrar
--     antes de mandar. O assunto sai por palavra-chave (23/12), sem chamar a IA.
--
-- AS TRAVAS:
--   * só com a janela de 24 h aberta: fechada, não manda, não guarda, e o aviso
--     continua aberto ("janela_fechada"). Nunca manda modelo. É uma resposta comum,
--     como as outras do aviso (a Meta cobra as que passam de 1.000 no mês);
--   * alguém da equipe já escreveu ao cliente depois da pergunta: só fecha o
--     aviso (vira 'ignorada'), sem frase em cima da resposta da equipe;
--   * a porteira recusou: nada muda, o aviso continua aberto e a tela diz;
--   * proposta de valor não se encerra assim: para ela existe "Recusar".
--
-- `public.ia_decisao_ignorar` não muda. Na KOMUNE não faz nada.
--
-- COMO DESFAZER:
--   drop function public.ia_decisao_encerrar(uuid), public.ia_decisao_encerrar_previa(uuid);
--   drop function app.ia_decisao_texto_de_encerrar(text, text);
--   trocar as linhas de escolha 'encerrar' (por 'sugestao') e reaplicar o check
--   de `escolha` de 20261208150000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O aviso de decisão é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. A escolha nova
  -- -------------------------------------------------------------------
  execute $ddl$
alter table public.ia_decisoes drop constraint if exists ia_decisoes_escolha_check;
alter table public.ia_decisoes add constraint ia_decisoes_escolha_check
  check (escolha is null or escolha in
         ('aceitar', 'recusar', 'contraproposta', 'sugestao', 'escrita', 'caderno', 'encerrar'));
  $ddl$;

  -- -------------------------------------------------------------------
  -- 2. A frase
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.ia_decisao_texto_de_encerrar(p_nome text, p_pergunta text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Sem "te retorno" nem "vou verificar": é o fim da espera, não outra promessa.
  select coalesce(nullif(btrim(p_nome), '') || ', sobre ', 'Sobre ')
         || coalesce(app.ia_decisao_assunto(p_pergunta), 'a sua pergunta')
         || ': não consegui confirmar isso para você. Se tiver outra dúvida, é só me dizer, que sigo te ajudando por aqui.'
$$;
comment on function app.ia_decisao_texto_de_encerrar(text, text) is
  'O que o cliente recebe quando um admin toca em "A IA encerra" (Imova, 29/12/2026): o nome, o assunto da pergunta (por palavra-chave, sem IA) e que não deu para confirmar, sem prometer retorno.';
revoke all on function app.ia_decisao_texto_de_encerrar(text, text) from public, anon, authenticated;

create or replace function public.ia_decisao_encerrar_previa(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not app.is_admin() then
    return null;
  end if;
  return (select app.ia_decisao_texto_de_encerrar(app.ia_decisao_primeiro_nome(d.conversation_id), d.pergunta)
            from public.ia_decisoes d
           where d.id = p_id and d.tipo = 'pergunta');
end $$;
comment on function public.ia_decisao_encerrar_previa(uuid) is
  'O texto exato que "A IA encerra" manda ao cliente, para o admin ler antes (Imova, 29/12/2026). Nulo para quem não é admin e para proposta de valor.';
revoke all on function public.ia_decisao_encerrar_previa(uuid) from public, anon;
grant execute on function public.ia_decisao_encerrar_previa(uuid) to authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. A porta: encerrar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function public.ia_decisao_encerrar(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  d       public.ia_decisoes%rowtype;
  v_eu    uuid := auth.uid();
  v_texto text;
  v_r     jsonb;
begin
  if v_eu is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select * into d from public.ia_decisoes where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  -- Qualquer admin decide; o primeiro vale.
  if d.situacao not in ('aberta', 'consultando') then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidido', 'situacao', d.situacao,
                              'por', (select t.full_name from public.team_directory t where t.id = d.decidido_por));
  end if;
  if d.tipo <> 'pergunta' then
    return jsonb_build_object('ok', false, 'motivo', 'so_pergunta');
  end if;

  -- A equipe já respondeu por fora do aviso: a frase contradiria a resposta dela.
  if app.ia_decisao_time_escreveu(d.id) then
    update public.ia_decisoes
       set situacao = 'ignorada', decidido_por = v_eu, decidido_em = now()
     where id = d.id;
    return jsonb_build_object('ok', true, 'mensagem_saiu', false, 'motivo', 'time_ja_respondeu');
  end if;

  if not app.ia_decisao_janela_aberta(d.conversation_id) then
    return jsonb_build_object('ok', false, 'motivo', 'janela_fechada');
  end if;

  v_texto := app.ia_decisao_texto_de_encerrar(app.ia_decisao_primeiro_nome(d.conversation_id), d.pergunta);
  v_r := app.ia_decisao_falar(d.conversation_id, v_texto, v_eu,
                              jsonb_build_object('decisao', d.id, 'escolha', 'encerrar', 'decidido_por', v_eu));
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    -- Não saiu: o cliente continua sem a resposta, e o aviso continua aberto.
    return jsonb_build_object('ok', false, 'motivo', 'nao_saiu',
                              'erro_da_mensagem', coalesce(v_r ->> 'erro', v_r ->> 'motivo', 'recusada'));
  end if;

  -- Sem `texto_decidido`: não há resposta a guardar no caderno, e a IA não sugere nota.
  update public.ia_decisoes
     set situacao = 'respondida', escolha = 'encerrar', decidido_por = v_eu, decidido_em = now(),
         mensagem_id = (v_r ->> 'message_id')::uuid
   where id = d.id;
  return jsonb_build_object('ok', true, 'mensagem_saiu', true, 'como', v_r ->> 'como', 'mensagem', v_texto);
end $$;
comment on function public.ia_decisao_encerrar(uuid) is
  'Um admin encerra a pergunta que ninguém vai responder (Imova, 29/12/2026): o cliente recebe uma frase gentil dizendo que não deu para confirmar, e a IA segue a conversa. Só com a janela de 24 h aberta (senão janela_fechada, e o aviso continua). Se a equipe já escreveu ao cliente, só fecha o aviso. O primeiro admin vale.';
revoke all on function public.ia_decisao_encerrar(uuid) from public, anon;
grant execute on function public.ia_decisao_encerrar(uuid) to authenticated;
  $ddl$;
end $imova$;
