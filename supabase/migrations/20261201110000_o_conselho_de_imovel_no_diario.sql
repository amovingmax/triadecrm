-- =====================================================================
-- O conselho de imóvel volta para o Corretor no diário (Imova, 01/12/2026)
-- =====================================================================
-- A parte 5 do Funil (20261130233000) separou, no diário, o próximo passo do
-- cliente (Funil, `sugerir_passo`) do conselho sobre um imóvel (Corretor,
-- `aconselhar_imovel`) pelo `alvo` da tarefa. Os dois usam a mesma fila,
-- `aconselhar_vendas`. Mas o worker manda ao diário só `conversation_id`,
-- `decisao_id`, `codigo` e `chave` (`apps/workers/src/ia/diario.ts`): o `alvo`
-- nunca chega. Às 6h40 de 01/12, os 7 conselhos de imóvel entraram como
-- `funil/sugerir_passo`. O teste e o ensaio chamavam a função com o `alvo`.
--
-- Agora o banco deduz o que falta: `aconselhar_vendas` com código de imóvel e
-- sem conversa é o conselho de imóvel (o do cliente sempre traz a conversa, e
-- nunca o código). O worker não muda. As linhas que entraram erradas são
-- corrigidas.
--
-- Só muda de quem é a tarefa no diário: nada chama a IA, manda mensagem ou muda
-- negócio. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `public.diario_comecar` da 20261130233000. As linhas
-- corrigidas podem ficar como estão.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O diário dos agentes é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function public.diario_comecar(p_purpose text, p_payload jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agente   text;
  v_tarefa   text;
  v_conversa uuid := app.uuid_seguro(p_payload ->> 'conversation_id');
  v_chave    text := nullif(left(btrim(coalesce(p_payload ->> 'chave', '')), 220), '');
  v_codigo   text := nullif(left(btrim(coalesce(p_payload ->> 'codigo', '')), 80), '');
  -- O worker não manda o `alvo` (só conversa, decisão, código e chave): sem ele,
  -- quem tem código de imóvel e não tem conversa é o conselho de imóvel.
  v_alvo     text := coalesce(p_payload ->> 'alvo',
                              case when v_codigo is not null and v_conversa is null then 'imovel' end);
  v_id       bigint;
begin
  select t.agente, t.tarefa into v_agente, v_tarefa
    from app.diario_tarefa(p_purpose, v_alvo) t;
  if v_agente is null then
    return null;
  end if;

  -- A nota sugerida só traz a decisão; a conversa é a dela.
  if v_conversa is null then
    select d.conversation_id into v_conversa
      from public.ia_decisoes d where d.id = app.uuid_seguro(p_payload ->> 'decisao_id');
  end if;

  -- A fila devolveu a mesma tarefa: a tentativa anterior não terminou.
  if v_chave is not null then
    update public.agentes_diario d
       set situacao = 'parou', terminou_em = greatest(clock_timestamp(), d.comecou_em), motivo = 'recomecou'
     where d.chave = v_chave and d.situacao = 'fazendo';
  end if;

  insert into public.agentes_diario (agente, tarefa, conversation_id, imovel_codigo, chave)
  values (v_agente, v_tarefa,
          (select c.id from public.conversations c where c.id = v_conversa),
          v_codigo,
          v_chave)
  returning id into v_id;
  return v_id;
end $$;
comment on function public.diario_comecar(text, jsonb) is
  'O worker de IA começou uma tarefa (diário dos agentes, Imova). Devolve o id para public.diario_terminar, ou nulo quando a tarefa não entra no diário. Sem o alvo, aconselhar_vendas com código de imóvel e sem conversa é o conselho de imóvel (01/12/2026).';
revoke all on function public.diario_comecar(text, jsonb) from public, anon, authenticated;
grant execute on function public.diario_comecar(text, jsonb) to service_role;
  $ddl$;

  -- Os conselhos de imóvel que entraram como do Funil.
  execute $ddl$
update public.agentes_diario
   set agente = 'corretor', tarefa = 'aconselhar_imovel'
 where agente = 'funil' and tarefa = 'sugerir_passo'
   and imovel_codigo is not null and conversation_id is null;
  $ddl$;
end
$imova$;
