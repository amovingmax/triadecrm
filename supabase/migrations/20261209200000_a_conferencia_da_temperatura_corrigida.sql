-- =====================================================================
-- A conferência da temperatura, corrigida (Imova, 09/12/2026)
-- =====================================================================
-- A revisão do banco de produção, logo depois de o passo 7 ir ao ar, achou duas
-- falhas na regra de `app.avaliadora_conferir_temperatura`
-- (20261209190000):
--   1. o filtro que tira o "quente na hora" valia também para o frio: o frio de
--      quem já tinha pedido visita e esfriou (mais de 28 dias sem escrever) nunca
--      era conferido, e esse é justamente um palpite do Funil;
--   2. a primeira entrada fria de uma conversa (de nulo, 0 pontos) era conferida
--      como se fosse palpite: 33 dos 37 frios da primeira rodada, o que inflava
--      o acerto ("34 de 39").
-- Agora o filtro do "quente na hora" vale só para o quente, e o frio é
-- conferido só quando o Funil esfriou alguém (de morno ou quente), sem a marca
-- da equipe. As conferências de frio que não seguem a regra nova são apagadas e
-- a conferência roda de novo. A sugestão da régua não muda (só conta quentes).
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.avaliadora_conferir_temperatura` de
-- 20261209190000 e rodar `select app.avaliadora_conferir_temperatura()`.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'A Avaliadora é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.avaliadora_conferir_temperatura(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n     integer := 0;
  v_regua numeric := app.funil_regua_quente();
  v_pediu text;
  v_res   text;
  v_houve text;
  m       record;
begin
  for m in
    select fm.*
      from public.funil_mudancas fm
     where fm.para in ('quente', 'frio')
       and fm.em <= p_agora - interval '7 days'
       and fm.em > p_agora - interval '60 days'
       and not exists (select 1 from public.funil_conferencias k where k.mudanca_id = fm.id)
       -- Quente: o "quente na hora" (já pediu ou marcou) e a marca da equipe não são palpite do Funil.
       and (fm.para <> 'quente'
            or not (fm.motivos && array['pediu_visita', 'confirmou_visita', 'pediu_proposta', 'pronto_para_fechar',
                                        'marcou_visita', 'fez_proposta', 'marcado_pela_equipe']))
       -- Frio: só quando o Funil esfriou alguém (de morno ou quente). A primeira entrada fria
       -- é o estado de quem acabou de chegar, não um palpite (revisão de 09/12/2026).
       and (fm.para <> 'frio' or (fm.de in ('morno', 'quente') and not ('marcado_pela_equipe' = any (fm.motivos))))
       and app.diario_com_quem(fm.conversation_id) = 'cliente'
     order by fm.em
  loop
    v_pediu := app.avaliadora_o_que_pediu(m.conversation_id, m.em, m.em + interval '7 days');
    if m.para = 'quente' then
      v_res := case when v_pediu is not null then 'acertou' else 'errou' end;
      v_houve := coalesce(v_pediu, 'nao_pediu_visita');
    else
      v_res := case when v_pediu is not null then 'errou' else 'acertou' end;
      v_houve := coalesce(v_pediu,
                          case when exists (select 1 from public.messages x
                                             where x.conversation_id = m.conversation_id
                                               and x.direction = 'in'::app.msg_direction
                                               and x.type not in ('reaction'::app.msg_type, 'system'::app.msg_type)
                                               and x.created_at > m.em and x.created_at <= m.em + interval '7 days')
                               then 'escreveu_sem_pedir' else 'sumiu' end);
    end if;
    insert into public.funil_conferencias
      (mudanca_id, conversation_id, temperatura, desde, pontos, resultado, o_que_houve, regua_quente, conferida_em)
    values (m.id, m.conversation_id, m.para, m.em, m.pontos, v_res, v_houve, v_regua, p_agora)
    on conflict (mudanca_id) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
comment on function app.avaliadora_conferir_temperatura(timestamptz) is
  'A Avaliadora confere as mudanças de temperatura do Funil que fizeram 7 dias, até 60 dias para trás, uma vez cada (Imova, 09/12/2026): para quente pelos pontos, e para frio quando o Funil esfriou alguém (de morno ou quente). Devolve quantas conferiu.';
  $ddl$;

  -- As conferências de frio que a regra nova não faria.
  delete from public.funil_conferencias k
   using public.funil_mudancas fm
   where fm.id = k.mudanca_id and k.temperatura = 'frio'
     and (fm.de is null or fm.de not in ('morno', 'quente') or 'marcado_pela_equipe' = any (fm.motivos));

  -- E as que ela faz e faltavam.
  perform app.avaliadora_conferir_temperatura();
end
$imova$;
