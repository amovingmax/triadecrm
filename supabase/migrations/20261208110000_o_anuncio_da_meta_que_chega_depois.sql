-- =====================================================================
-- O anúncio da Meta que chega na segunda etapa da mensagem (08/12/2026)
--
-- O problema: em 08/12/2026 às 8h58 uma pessoa chegou pelo anúncio de Pipa
-- ("Um cantinho da Mata da Pipa", id 52601390294491), com o anúncio e o código
-- do clique gravados em `messages.conteudo.anuncio`, e o anúncio NÃO apareceu na
-- tela "Anúncios da Meta". O dono: "Ainda não foi criado a tela do anúncio do
-- terreno... Corrija esse problema!".
--
-- A causa: a mensagem que chega do WhatsApp é gravada em duas etapas, na mesma
-- transação (`public.wa_entrada_registrar`, migração 20261027110000):
--   1. `app.wa_registrar_entrada` faz o INSERT em `messages`, só com o corpo;
--   2. `app.wa_entrada_completar` faz um UPDATE com os extras do wa-webhook,
--      e é aí que `conteudo.anuncio` entra.
-- O gatilho `messages_anuncio_da_meta` (migração 20261207200000) é AFTER
-- INSERT e pede `new.conteudo ? 'anuncio'`: no INSERT o anúncio ainda não
-- está lá, e nada era registrado. O pgTAP 238 gravava a mensagem de uma vez,
-- com o conteúdo pronto, e por isso não pegou.
--
-- O que esta migração faz:
--   1. Um segundo gatilho, `messages_anuncio_da_meta_completada`, AFTER UPDATE
--      OF conteudo, com a mesma função do primeiro. Só roda quando o anúncio
--      APARECE no conteúdo (antes não tinha, agora tem): a edição de uma
--      mensagem pelo contato, ou a mesma entrega repetida pela Meta, não
--      contam um clique a mais. O gatilho do INSERT fica, para quem grava a
--      mensagem já com o conteúdo.
--   2. Registra as mensagens com anúncio que ficaram de fora desde 07/12: as
--      que não estão em `anuncio_da_meta_pessoas` (pessoa sem linha naquele
--      anúncio, ou mensagem mais nova que a última vez registrada).
--
-- Nada aqui escreve em `messages` ou `conversations`. A tela e a função dela
-- não mudam.
--
-- SÓ DA IMOVA: no banco da KOMUNE nada é criado (fica só o registro da versão).
--
-- COMO DESFAZER: drop trigger messages_anuncio_da_meta_completada on
-- public.messages; (as pessoas registradas pelo item 2 podem ficar: são as que
-- chegaram de verdade pelos anúncios).
-- =====================================================================

do $pixel$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O anúncio da Meta que chega depois é só da Imova: no banco da KOMUNE nada foi criado.';
    return;
  end if;
  execute $ddl$

drop trigger if exists messages_anuncio_da_meta_completada on public.messages;
create trigger messages_anuncio_da_meta_completada
  after update of conteudo on public.messages
  for each row
  when (new.direction = 'in'::app.msg_direction
        and new.conteudo ? 'anuncio'
        and not coalesce(old.conteudo ? 'anuncio', false))
  execute function app.anuncio_da_meta_da_mensagem();
comment on trigger messages_anuncio_da_meta_completada on public.messages is
  'O anúncio da Meta chega na 2ª etapa da mensagem (app.wa_entrada_completar, um UPDATE): registra o anúncio e a pessoa quando conteudo.anuncio aparece (08/12/2026). O gatilho messages_anuncio_da_meta cobre o INSERT com o conteúdo pronto.';

  $ddl$;

  -- ===================================================================
  -- 2. As mensagens com anúncio que ficaram de fora
  -- ===================================================================
  perform app.anuncio_da_meta_registrar(m.id)
     from (select x.id from public.messages x
            where x.direction = 'in'::app.msg_direction and x.conteudo ? 'anuncio'
              and not exists (
                    select 1 from public.anuncio_da_meta_pessoas p
                     where p.anuncio_id = nullif(btrim(x.conteudo -> 'anuncio' ->> 'id'), '')
                       and p.conversation_id = x.conversation_id
                       and p.ultima_em >= x.created_at)
            order by x.created_at, x.id) m;
end $pixel$;
