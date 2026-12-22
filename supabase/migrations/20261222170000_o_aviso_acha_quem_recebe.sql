-- =====================================================================
-- O aviso de quem espera acha quem recebe — só na Imova (22/12/2026)
--
-- O DEFEITO. O aviso de 15 minutos ("espera"), o de 24 horas ("atrasada") e o
-- da ligação perdida vão só para o responsável da conversa. O perfil que é
-- responsável por 75 conversas da Imova não tem celular nem navegador ligado:
-- em 14 dias, 13 avisos de cliente esperando caíram nele e ninguém viu. A
-- ligação perdida é pior, porque não tem o degrau de 1 hora da gestão.
--
-- A REGRA NOVA. Quando nenhum destino do aviso tem por onde receber, ele vai
-- TAMBÉM para admin e gestor que têm (celular com o app ou navegador liberado e
-- visto nos últimos 30 dias: a mesma conta da tela "Quem recebe os avisos").
--
-- O QUE NÃO MUDA, de propósito:
--   * o aviso de "mensagem nova" continua só com o responsável. Nessas conversas
--     a IA responde; mandar cada mensagem à gestão seriam uns 8 avisos por dia
--     por pessoa, e o dono pediu poucos avisos;
--   * conversa que o responsável silenciou continua em silêncio;
--   * o degrau de 1 hora, que já vai a toda a gestão;
--   * nada do WhatsApp: é só o aviso interno do CRM. Nenhuma IA é chamada.
--
-- KOMUNE: nada.
--
-- COMO DESFAZER: em app.avisos_push_varrer, app.avisos_push_varrer_espera e
-- app.esperas_da_pessoa, trocar `avisos_destino_de_quem_espera` de volta por
-- `avisos_destino_da_conversa`; depois
-- drop function app.avisos_destino_de_quem_espera(uuid, boolean), app.avisos_alcanca(uuid).
-- =====================================================================

do $x$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O aviso de quem espera muda só na Imova: no banco da KOMUNE nada mudou.';
    return;
  end if;

  execute $ddl$
create or replace function app.avisos_alcanca(p_pessoa uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (app.avisos_push_ligados()
          and exists (select 1 from public.aparelhos_push a where a.pessoa_id = p_pessoa)
          and not exists (select 1 from public.avisos_desligados d
                           where d.pessoa_id = p_pessoa and d.tipo = 'mensagem'))
      or exists (select 1 from app.avisos_navegadores n
                  where n.pessoa_id = p_pessoa
                    and n.permissao = 'liberada'
                    and not n.silenciado
                    and n.visto_em > now() - interval '30 days')
$$
  $ddl$;
  execute $ddl$
comment on function app.avisos_alcanca(uuid) is
  'A pessoa tem por onde receber aviso: celular com o app (push ligado e sem ter desligado o aviso de mensagem) ou navegador liberado, sem silêncio e visto nos últimos 30 dias. A mesma conta de public.avisos_quem_recebe (22/12/2026).'
  $ddl$;
  revoke all on function app.avisos_alcanca(uuid) from public, anon, authenticated;

  execute $ddl$
create or replace function app.avisos_destino_de_quem_espera(p_conversa uuid, p_regra_do_computador boolean)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with destino as materialized (
    select d.pessoa from app.avisos_destino_da_conversa(p_conversa, p_regra_do_computador) as d (pessoa)
  )
  select d.pessoa from destino d
  union
  select g.id
    from public.team_directory g
   where g.is_active and g.role in ('admin', 'gestor')
     -- Destino vazio é conversa silenciada: silêncio continua silêncio.
     and exists (select 1 from destino)
     and not exists (select 1 from destino d where app.avisos_alcanca(d.pessoa))
     and app.avisos_alcanca(g.id)
     and not exists (select 1 from public.conversa_preferencias cp
                      where cp.profile_id = g.id and cp.conversation_id = p_conversa
                        and cp.silenciada_ate > now())
$$
  $ddl$;
  execute $ddl$
comment on function app.avisos_destino_de_quem_espera(uuid, boolean) is
  'Quem recebe o aviso de cliente esperando (15 min, 24 h) e de ligação perdida: o destino de app.avisos_destino_da_conversa e, se nenhum deles tem por onde receber, também admin e gestor que têm (22/12/2026).'
  $ddl$;
  revoke all on function app.avisos_destino_de_quem_espera(uuid, boolean) from public, anon, authenticated;

  -- As três funções que avisam. O trecho tem de estar lá o número certo de vezes.
  for t in
    select * from (values
      ('app.avisos_push_varrer()',
       'app.avisos_destino_da_conversa(c.id, false)', 'app.avisos_destino_de_quem_espera(c.id, false)', 1),
      ('app.avisos_push_varrer()',
       'app.avisos_destino_da_conversa(w.conversation_id, false)', 'app.avisos_destino_de_quem_espera(w.conversation_id, false)', 1),
      ('app.avisos_push_varrer_espera(timestamptz)',
       'app.avisos_destino_da_conversa(e.conversation_id, true)', 'app.avisos_destino_de_quem_espera(e.conversation_id, true)', 1),
      ('app.esperas_da_pessoa(uuid, timestamptz)',
       'app.avisos_destino_da_conversa(e.conversation_id, true)', 'app.avisos_destino_de_quem_espera(e.conversation_id, true)', 1)
    ) as x (funcao, de, para, vezes)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> t.vezes then
      raise exception 'Em %, esperava % vez(es) o trecho "%" e achei %: nada foi trocado.', t.funcao, t.vezes, t.de, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$x$;
