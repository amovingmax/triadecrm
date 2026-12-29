-- =====================================================================
-- A lista de terrenos baratos fica guardada, sem avisar (Imova, 29/12/2026)
-- =====================================================================
-- A varredura de 29/12: 96 oportunidades de captação abertas, nenhuma decidida, e elas
-- sozinhas enchiam o Para decidir e escondiam os clientes. O dono quer que o agente passe a
-- buscar o imóvel que um cliente pediu (3ª etapa) e, sobre a lista: "Guardar sem avisar".
--
-- O QUE MUDA, com a chave `oportunidades.aviso` {"ligado": false}:
--   1. O grupo sai do Para decidir.
--   2. O aviso no celular (até duas vezes por semana) não sai, e o que a coleta achar fica
--      marcado como avisado: ligar de novo não despeja tudo de uma vez.
--   3. "Oportunidade de captação" sai da lista de avisos de cada pessoa.
--
-- O QUE NÃO MUDA: a coleta, a aba Oportunidades (melhores, direto do dono, todas) e a
-- KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: update public.app_settings set value = '{"ligado": true}'
--   where key = 'oportunidades.aviso';
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'As oportunidades são da Imova: nada muda neste banco.';
    return;
  end if;

  insert into public.app_settings (key, value, description)
  values ('oportunidades.aviso', '{"ligado": false}'::jsonb,
          'Se os terrenos baratos do mercado avisam no celular e entram no Para decidir. A aba Oportunidades continua de qualquer jeito.')
  on conflict (key) do nothing;

  execute $ddl$
create or replace function app.oportunidades_avisam()
returns boolean
language sql
stable
security definer
set search_path = ''
as $f$
  select coalesce((select (s.value ->> 'ligado')::boolean from public.app_settings s
                    where s.key = 'oportunidades.aviso'), true)
$f$;
comment on function app.oportunidades_avisam() is
  'Se os terrenos baratos do mercado avisam no celular e entram no Para decidir (Imova, 29/12/2026). Desligado por decisão do dono; a aba continua.';
revoke all on function app.oportunidades_avisam() from public, anon, authenticated;
  $ddl$;

  for t in
    select * from (values
      ('public.para_decidir()',
       E'      from public.mercado_oportunidades o\n     where o.situacao = ''aberta''\n',
       E'      from public.mercado_oportunidades o\n     where o.situacao = ''aberta''\n'
       || E'       -- 29/12/2026: a lista fica guardada na aba, sem pedir decisão.\n'
       || E'       and (select app.oportunidades_avisam())\n'),
      ('app.oportunidades_avisar(timestamptz)',
       E'  if v_novas = 0 then\n    return 0;\n  end if;\n',
       E'  if v_novas = 0 then\n    return 0;\n  end if;\n'
       || E'  -- 29/12/2026: guardar sem avisar.\n'
       || E'  if not app.oportunidades_avisam() then\n'
       || E'    update public.mercado_oportunidades o set avisado_em = p_agora\n'
       || E'     where o.situacao = ''aberta'' and o.avisado_em is null;\n'
       || E'    return 0;\n'
       || E'  end if;\n'),
      ('app.avisos_catalogo()',
       E'   where v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1);',
       E'   where (v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1))\n'
       || E'     and (v.tipo <> ''oportunidade'' or app.oportunidades_avisam());')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;
end
$imova$;
