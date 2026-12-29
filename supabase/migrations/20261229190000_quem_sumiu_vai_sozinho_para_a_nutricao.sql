-- =====================================================================
-- Quem sumiu vai sozinho para a Nutrição, e volta quando escreve (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: 27 sugestões do Funil abertas, a mais antiga de 30 dias, e 23 delas
-- eram "O cliente não escreve desde…, para Nutrição". Ninguém decide, e o quadro mostra
-- gente parada como se estivesse em conversa. Decisão do dono (29/12): "Sim, com desfazer".
-- Perdido e Negócio fechado continuam com a equipe.
--
-- O QUE MUDA: `parou_de_escrever` entra na lista do que o Funil muda sozinho
-- (`app.funil_muda_sozinho`, com a chave `funil.muda_etapa`). A regra é a de 30/11, sem
-- tocar: 28 dias sem escrever, frio, em Contatado ou Respondeu, nós respondemos por último,
-- nada em aberto com ele. O "Desfazer" de 07/12 vale, e o que a equipe desfaz não volta.
-- A VOLTA já existia: `app.cliente_etapa_andar` leva da Nutrição para Respondeu quem
-- escreve de novo. Só ganhou um teste.
--
-- NA PRIMEIRA RODADA depois de publicada, as sugestões abertas desse motivo são aplicadas.
--
-- O QUE NÃO MUDA: nenhuma mensagem sai; a KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: reaplicar `app.funil_muda_sozinho` da 20261207… com três motivos.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O Funil é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
create or replace function app.funil_muda_sozinho(p_motivo text)
returns boolean
language sql
immutable
set search_path = ''
as $f$
  select coalesce(p_motivo in ('visita_na_agenda', 'visita_feita', 'fez_proposta', 'parou_de_escrever'), false)
$f$;
comment on function app.funil_muda_sozinho(text) is
  'O que o Funil muda sem perguntar (Imova): o que é fato no CRM (visita na agenda, visita feita, proposta) e, desde 29/12/2026, quem parou de escrever há 28 dias (Nutrição). Perdido e Negócio fechado ficam com a equipe.';
revoke all on function app.funil_muda_sozinho(text) from public, anon, authenticated;
  $ddl$;
end
$imova$;
