-- =====================================================================
-- O robô parado avisa em 5 minutos (Imova, 29/12/2026)
-- =====================================================================
-- Os robôs (WhatsApp, IA, coleta do mercado) batem ponto a cada poucos segundos em
-- `worker_heartbeats`, mas ninguém olha: se um parar às 20h, os clientes ficam sem resposta
-- até alguém estranhar o silêncio. Pedido confirmado pelo dono em 29/12: avisar os admins
-- em 5 minutos, e de novo quando voltar.
--
-- O QUE FAZ, a cada minuto: `app.robos_vigiar` compara o último ponto com o limite de cada
-- robô (ajuste `robos.vigia`: WhatsApp e IA 5 minutos, mercado 60). Parou: um aviso no
-- celular dos admins, outro uma hora depois se continuar parado, e um quando volta. Não
-- depende dos robôs: quem manda é o banco. Uma linha por parada em `app.robo_paradas`.
-- A transcrição de áudio não entra: ela liga só quando há áudio.
--
-- O QUE NÃO MUDA: os robôs, e a KOMUNE, onde esta migração não faz nada.
--
-- COMO DESFAZER: select cron.unschedule('robos_vigiar');
-- =====================================================================

do $imova$
declare
  t     record;
  v_def text;
  v_n   int;
begin
  if (select i.empresa from app.identidade i) is distinct from 'imova' then
    raise notice 'O vigia dos robôs é da Imova: nada muda neste banco.';
    return;
  end if;

  insert into public.app_settings (key, value, description)
  values ('robos.vigia', '{"wa": 5, "ai": 5, "mercado": 60}'::jsonb,
          'Quantos minutos sem bater ponto fazem um robô ser dado como parado. Tirar a chave = não vigiar.')
  on conflict (key) do nothing;

  execute $ddl$
create table app.robo_paradas (
  id        bigint generated always as identity primary key,
  worker    text not null,
  parou_em  timestamptz not null,
  visto_em  timestamptz not null default now(),
  voltou_em timestamptz
);
comment on table app.robo_paradas is
  'Cada parada de um robô (Imova, 29/12/2026): o último ponto, quando o vigia viu e quando voltou.';
create unique index robo_paradas_uma_aberta on app.robo_paradas (worker) where voltou_em is null;
alter table app.robo_paradas enable row level security;
revoke all on app.robo_paradas from public, anon, authenticated;

create or replace function app.robos_vigiar(p_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $f$
declare
  x       record;
  p       app.robo_paradas%rowtype;
  v_fase  text;
  v_nome  text;
  v_corpo text;
  v_n     integer := 0;
  v_k     integer;
begin
  for x in
    select g.key as worker, g.value::numeric as minutos, max(h.last_beat_at) as ultimo
      from public.app_settings s
     cross join lateral jsonb_each_text(s.value) g
      join public.worker_heartbeats h on h.worker = g.key
     where s.key = 'robos.vigia' and jsonb_typeof(s.value) = 'object'
     group by g.key, g.value
  loop
    v_fase := null;
    select * into p from app.robo_paradas r where r.worker = x.worker and r.voltou_em is null;
    if x.ultimo < p_agora - make_interval(secs => (x.minutos * 60)::double precision) then
      if p.id is null then
        insert into app.robo_paradas (worker, parou_em, visto_em) values (x.worker, x.ultimo, p_agora)
        returning * into p;
        v_fase := 'parou';
      elsif p.visto_em <= p_agora - interval '1 hour' then
        v_fase := 'segue';
      end if;
    elsif p.id is not null then
      update app.robo_paradas set voltou_em = x.ultimo where id = p.id;
      v_fase := 'voltou';
    end if;
    continue when v_fase is null;

    v_nome := case x.worker when 'wa' then 'O robô do WhatsApp' when 'ai' then 'A IA'
                            when 'mercado' then 'A coleta do mercado' else 'O robô ' || x.worker end;
    v_corpo := case v_fase
      when 'voltou' then v_nome || ' voltou, depois de '
           || greatest(1, round(extract(epoch from (x.ultimo - p.parou_em)) / 60))::int || ' minutos.'
      else v_nome || case when v_fase = 'segue' then ' continua fora do ar desde ' else ' parou às ' end
           || to_char(p.parou_em at time zone 'America/Fortaleza', 'HH24"h"MI') || '. '
           || case x.worker
                when 'wa' then 'As mensagens ficam na fila até ele voltar.'
                when 'ai' then 'Os clientes ficam sem resposta automática: responda pelo CRM.'
                else 'Os clientes não são afetados.' end end;
    insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho)
    select t.id, 'robo_parado', 'robo_parado:' || p.id || ':' || v_fase || ':' || t.id, left(v_corpo, 240), '/conversas'
      from public.team_directory t
     where t.is_active and t.role = 'admin'
    on conflict (chave) do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end $f$;
comment on function app.robos_vigiar(timestamptz) is
  'O vigia dos robôs (Imova, 29/12/2026): sem ponto há mais que o limite de `robos.vigia`, avisa os admins; repete em 1 hora; avisa a volta. Rodada de 1 minuto.';
revoke all on function app.robos_vigiar(timestamptz) from public, anon, authenticated;
  $ddl$;

  for t in
    select * from (values
      ('app.avisos_catalogo()',
       E'      (''instagram'', ',
       E'      (''robo_parado'', ''Robô fora do ar'', ''Para admin: quando o robô do WhatsApp ou a IA para por 5 minutos, de novo se continuar parado por 1 hora, e quando volta.'', 23, ''imova''),\n'
       || E'      (''instagram'', ')
    ) as x (funcao, de, para)
  loop
    v_def := pg_get_functiondef(t.funcao::regprocedure);
    v_n := (char_length(v_def) - char_length(replace(v_def, t.de, ''))) / char_length(t.de);
    if v_n <> 1 then
      raise exception 'Troca em %: esperava 1 vez e achei %. Nada foi trocado.', t.funcao, v_n;
    end if;
    execute replace(v_def, t.de, t.para);
  end loop;

  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('robos_vigiar', '* * * * *', $cron$select app.robos_vigiar()$cron$);
  end if;
end
$imova$;
