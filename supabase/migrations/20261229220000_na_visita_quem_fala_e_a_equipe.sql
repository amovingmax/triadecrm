-- =====================================================================
-- Nas mensagens de visita, quem fala é "a equipe" (Imova, 29/12/2026)
-- =====================================================================
-- Pedido do dono ao ler os dois modelos de visita antes de irem à Meta: "Sim, pode trocar
-- e mandar os dois para a Meta". Quem atende na Imova é a equipe, e as respostas novas do
-- "Como foi a visita?" já dizem isso; duas frases do lembrete de 11/11 ainda diziam
-- "corretor".
--
-- O QUE MUDA:
--   1. A resposta ao "Preciso remarcar": "Sem problema! A equipe da Imova vai falar com
--      você por aqui para combinar outro horário."
--   2. O {{local}} do lembrete quando não há endereço: "a combinar com a equipe".
--   3. O IMV-VIS-COMOFOI ganha a lista das variáveis que o corpo dele já usa ({{nome}} e
--      {{dia}}). Só a tela e a API leem essa lista; o envio e o pedido à Meta leem o corpo.
--
-- O QUE NÃO MUDA: o corpo dos dois modelos que vão à Meta, os interruptores (seguem
-- desligados), a porteira e o worker. Ir para a Meta é o botão de Ajustes → WhatsApp.
-- Na KOMUNE esta migração não faz nada.
--
-- COMO DESFAZER: recriar `app.lembrete_parametros` da 20261111206000 e voltar o corpo do
--   IMV-VIS-REMARCAR para "Sem problema! Um corretor da Imova vai falar com você por aqui
--   para combinar outro horário."
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'As mensagens de visita são da Imova: nada muda neste banco.';
    return;
  end if;

  -- Só troca o texto que ninguém mexeu à mão.
  update public.message_templates
     set body = 'Sem problema! A equipe da Imova vai falar com você por aqui para combinar outro horário.',
         updated_at = now()
   where template_code = 'IMV-VIS-REMARCAR'
     and body = 'Sem problema! Um corretor da Imova vai falar com você por aqui para combinar outro horário.';

  update public.message_templates
     set variables = '["dia", "nome"]'::jsonb,
         updated_at = now()
   where template_code = 'IMV-VIS-COMOFOI'
     and variables = '[]'::jsonb;

  execute $ddl$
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
           'local', left(coalesce(app.modelo_parametro_limpo(p_local), 'a combinar com a equipe'), 200))
    from l, n
$f$;
comment on function app.lembrete_parametros(uuid, text, timestamptz, text) is
  'As variáveis do lembrete de visita: {{nome}} (primeiro nome), {{dia}} ("quinta-feira, 12/11"), {{hora}} ("15h", "15h30") e {{local}} (o endereço ou "a combinar com a equipe"). Nenhuma vazia.';
revoke all on function app.lembrete_parametros(uuid, text, timestamptz, text) from public, anon, authenticated;
  $ddl$;
end $imova$;
