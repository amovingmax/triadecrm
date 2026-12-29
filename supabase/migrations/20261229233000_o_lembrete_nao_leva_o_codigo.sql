-- =====================================================================
-- O lembrete da visita não leva o código do imóvel (Imova, 29/12/2026)
-- =====================================================================
-- Achado antes de ligar o lembrete: `app.visita_imovel_local` escreve o local da visita
-- como "Rua X, Pipa (imóvel TE0007)", que é o que a equipe precisa ver, e o {{local}} do
-- lembrete copiava isso inteiro. Nada que chega ao cliente da Imova leva o código do
-- imóvel (regra do dono, 17/12). O lembrete estava desligado e nunca saiu.
--
-- O QUE MUDA: o {{local}} do lembrete passa por `app.sem_codigo_do_imovel`. Sobrou nada
-- (o local era só o código), vale "a combinar com a equipe".
--
-- O QUE NÃO MUDA: o local gravado na visita e na reunião, e o que a equipe vê na Agenda e
-- na ficha; os modelos; os interruptores. Na KOMUNE esta migração não faz nada.
--
-- COMO DESFAZER: recriar `app.lembrete_parametros` da 20261229220000 e
--   drop function app.sem_codigo_do_imovel(text);
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O lembrete de visita é da Imova: nada muda neste banco.';
    return;
  end if;

  execute $ddl$
create or replace function app.sem_codigo_do_imovel(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $f$
  -- 1. "(imóvel TE0007)" inteiro; 2. o código solto, com "imóvel" ou "código" antes;
  -- 3. a pontuação que sobrou nas pontas e no meio. Quatro algarismos, que é o formato
  -- dos códigos da Imova: "BR101" e "RN063" são estrada e ficam.
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           coalesce(p_texto, ''),
           '\s*\([^()]*\m[A-Z]{2}[0-9]{4}(_IMOVA)?\M[^()]*\)', '', 'g'),
           '(\m([Ii]m[óo]vel|[Cc][óo]digo|[Cc][óo]d\.?):?\s+)?\m[A-Z]{2}[0-9]{4}(_IMOVA)?\M', '', 'g'),
           '\s+([,;.])', '\1', 'g'),
           '([,;·–-])(\s*[,;·–-])+', '\1', 'g'), E' \t\r\n,;:·–-'), '')
$f$;
comment on function app.sem_codigo_do_imovel(text) is
  'O texto sem o código do imóvel (TE0007, AP0012_IMOVA), para o que vai ao cliente da Imova. Só o código: vira nulo.';
revoke all on function app.sem_codigo_do_imovel(text) from public, anon, authenticated;

create or replace function app.lembrete_parametros(p_org uuid, p_nome text,
                                                   p_quando timestamptz, p_local text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $f$
  with l as (select p_quando at time zone 'America/Fortaleza' as q),
  n as (
    select coalesce(
             nullif(split_part(app.modelo_parametro_limpo(p_nome), ' ', 1), ''),
             (select nullif(split_part(app.modelo_parametro_limpo(o.name), ' ', 1), '')
                from public.organizations o where o.id = p_org),
             'tudo bem') as nome
  )
  select jsonb_build_object(
           'nome', left(case when n.nome = lower(n.nome) or n.nome = upper(n.nome)
                             then initcap(n.nome) else n.nome end, 60),
           'dia', (array['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira',
                         'sexta-feira', 'sábado', 'domingo'])[extract(isodow from l.q)::int]
                  || ', ' || to_char(l.q, 'DD/MM'),
           'hora', extract(hour from l.q)::int::text || 'h'
                   || case when extract(minute from l.q)::int = 0 then '' else to_char(l.q, 'MI') end,
           'local', left(coalesce(app.sem_codigo_do_imovel(app.modelo_parametro_limpo(p_local)),
                                  'a combinar com a equipe'), 200))
    from l, n
$f$;
comment on function app.lembrete_parametros(uuid, text, timestamptz, text) is
  'As variáveis do lembrete de visita: {{nome}} (primeiro nome), {{dia}} ("quinta-feira, 12/11"), {{hora}} ("15h", "15h30") e {{local}} (o endereço sem o código do imóvel, ou "a combinar com a equipe"). Nenhuma vazia.';
revoke all on function app.lembrete_parametros(uuid, text, timestamptz, text) from public, anon, authenticated;
  $ddl$;
end $imova$;
