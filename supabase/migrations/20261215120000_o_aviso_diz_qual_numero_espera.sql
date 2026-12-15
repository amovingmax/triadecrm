-- =====================================================================
-- O aviso diz qual número da ficha espera, e abre nele (Imova, 15/12/2026)
-- =====================================================================
-- Pedido do dono (15/12), com o print da conversa da ficha "Keliane", concluída
-- pelo Corretor em 14/12: "mesmo assim fica aparecendo pushs no app dizendo que
-- é preciso responder ela. Esses pushs devem ser redirecionados somente para
-- pessoas que realmente ainda têm alguma conversa em aberto e esperam resposta."
--
-- O CASO (produção, 15/12). A ficha tem DOIS números, de pessoas diferentes:
--   * ...7411, "Beatriz" no WhatsApp: a equipe mandou 8 fotos em 08/12 às
--     10h41; o Corretor concluiu em 14/12 (sumiu). É a conversa do print;
--   * ...7706, "Turismar Natal": o bom-dia saiu em 08/12 às 8h, ela respondeu,
--     a IA passou a conversa para a equipe e ela escreveu de novo às 8h05.
--     Ninguém respondeu. O Corretor segurou ("prometemos voltar").
-- A espera é REAL (a Turismar está sem resposta), e a regra de 09/12 continua:
-- a resposta a uma pessoa da ficha não responde a outra. O erro era o aviso:
--   * dizia o nome da FICHA: "Keliane … ainda espera resposta", a cada 4 horas
--     de expediente (o 13º saiu em 15/12 às 11h01);
--   * o toque abria a ficha (`/conversas?org=`), e a tela da ficha põe em foco o
--     número da mensagem mais recente: a conversa concluída da Beatriz. Dali nem
--     dava para responder à Turismar.
--
-- O QUE MUDA (escolha do dono, 15/12: "Aviso certo"):
--   1. `app.nome_da_conversa`: quando a ficha tem mais de um número e o nome do
--      WhatsApp deste número não é o da ficha, o aviso diz quem é:
--      "Turismar Natal, da ficha Keliane Custodio da Silva". Ficha de um número
--      só, ou nome igual ao da ficha, não muda. Vale para todo aviso e cartão que
--      usa o nome da conversa (espera, decisão, ligação, Meu dia).
--   2. `app.caminho_da_conversa`: o endereço leva o número
--      (`/conversas?org=<ficha>&conversa=<conversa>`). O site abre a ficha já com
--      esse número em foco: cabeçalho, faixa de concluída e caixa de resposta.
--      Sem `conversa`, o site faz como antes.
--
-- A regra da espera (`app.esperas_de_resposta`) não muda: o aviso continua indo
-- só para quem espera de verdade, e para quando alguém responde ou conclui
-- AQUELE número.
--
-- O WhatsApp não é tocado. Custo de IA: zero. Na KOMUNE não faz nada.
--
-- COMO DESFAZER: reaplicar `app.nome_da_conversa` e `app.caminho_da_conversa`
-- da 20261106210000 (os avisos já na fila ficam como estão).
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'Só na Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
-- O nome da conversa: a ficha, senão o nome do perfil do WhatsApp. Nunca o telefone,
-- que na tela de bloqueio seria dado pessoal à vista. Desde 15/12/2026, na ficha com
-- mais de um número, o nome do WhatsApp deste número vem antes, quando é outro.
create or replace function app.nome_da_conversa(p_conversa uuid) returns text
language sql stable
set search_path = ''
as $$
  select case
           when o.id is not null
            and app.search_name(c.peer_nome) is not null
            and app.search_name(c.peer_nome) is distinct from app.search_name(o.name)
            and exists (select 1 from public.conversations x
                         where x.organization_id = o.id and x.id <> c.id)
             then left(trim(c.peer_nome), 40) || ', da ficha '
                  || left(coalesce(nullif(trim(o.name), ''), 'sem nome'), 50)
           else left(coalesce(nullif(trim(o.name), ''), nullif(trim(c.peer_nome), ''), 'um contato'), 60)
         end
    from public.conversations c
    left join public.organizations o on o.id = c.organization_id
   where c.id = p_conversa;
$$;
comment on function app.nome_da_conversa(uuid) is
  'O nome da conversa nos avisos: o da ficha; sem ficha, o do perfil do WhatsApp; nunca o telefone. Na ficha com mais de um número (15/12/2026), "<nome do WhatsApp>, da ficha <ficha>" quando o nome do WhatsApp deste número é outro.';
revoke all on function app.nome_da_conversa(uuid) from public, anon, authenticated;

-- Para onde o toque leva. Na ficha, o número junto (15/12/2026): a ficha pode ter mais
-- de um, e o site põe em foco o do aviso.
create or replace function app.caminho_da_conversa(p_conversa uuid) returns text
language sql stable
set search_path = ''
as $$
  select case when c.organization_id is not null
              then '/conversas?org=' || c.organization_id || '&conversa=' || c.id
              else '/conversas?cliente=' || c.id end
    from public.conversations c where c.id = p_conversa;
$$;
comment on function app.caminho_da_conversa(uuid) is
  'O endereço que o aviso abre: /conversas?org=<ficha>&conversa=<conversa> (o número em foco, 15/12/2026), ou /conversas?cliente=<conversa> para quem não tem ficha.';
revoke all on function app.caminho_da_conversa(uuid) from public, anon, authenticated;
  $ddl$;
end
$imova$;
