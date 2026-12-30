-- =====================================================================
-- TRIADE — o "WhatsApp" do computador, para testar telas (30/12/2026).
--
-- NADA SAI DAQUI. No banco local não há robô de envio, e a mensagem mandada ficaria na fila
-- para sempre. Esta rotina, a cada 3 s, marca como entregue o que está na fila e bate o ponto
-- do robô de envio, para a tela se comportar como em produção.
--
-- Só roda no banco da carga `seed-assistente-imova.sql`: a trava recusa qualquer outro.
-- Uso (Ctrl+C para parar):
--   docker exec -i supabase_db_<banco> psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -q -f - < scripts/correio-de-teste.sql
-- =====================================================================
do $$
begin
  if exists (select 1 from public.conversations where peer_phone_e164 not like '+55849000000%')
     or not exists (select 1 from public.anuncios where codigo = 'TE9001') then
    raise exception 'este não é o banco da carga do assistente: nada foi feito';
  end if;
end $$;
\pset tuples_only on
with pulso as (
  insert into public.worker_heartbeats (worker, instance, status, last_beat_at)
  values ('wa', 'correio-de-teste', 'ok', now())
  on conflict (worker, instance) do update set status = 'ok', last_beat_at = now()
)
update public.messages set status = 'delivered', sent_at = now(), delivered_at = now()
 where direction = 'out' and status = 'queued' and created_at < now() - interval '2 seconds'
returning 'entregue de mentira: ' || left(body, 60) \watch 3
