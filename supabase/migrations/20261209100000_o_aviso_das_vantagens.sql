-- =====================================================================
-- O Cientista avisa no celular quando há vantagem para aprovar (Imova, 09/12/2026)
-- =====================================================================
-- Passo 5 das funções dos agentes. Decisão 10 da entrevista de 04/12/2026: as
-- vantagens CONTINUAM precisando da aprovação do dono (são ditas ao cliente), mas
-- com AVISO no celular quando houver nova e uma lista para aprovar rápido. Na
-- ficha do Cientista (aprovada em 04/12): "Aviso o dono no celular quando há
-- vantagem nova esperando aprovação."
--
-- COMO ERA. O motor do Cientista propõe as vantagens de cada imóvel nosso depois
-- da coleta (segunda e quinta) e elas esperam em Ajustes → Inteligência de
-- mercado. Ninguém é avisado. Em 09/12/2026: 19 vantagens de 15 imóveis esperando
-- desde 27/11, nenhuma decisão desde 27/11, e NENHUMA aprovada: as duas de preço
-- de Pipa (TE0007 e TE0008), aprovadas em 27/11, voltaram para aprovação sozinhas
-- em 03/12 (a frase mudou de "novembro" para "dezembro" e a amostra semanal não
-- foi conferida), e a IA está sem vantagem nenhuma desde então, sem ninguém saber.
--
-- O QUE MUDA:
--   * `mercado_argumentos.avisado_em`: quando a vantagem entrou num aviso;
--   * `app.vantagens_para_avisar`: as vantagens que esperam aprovação e ainda não
--     foram avisadas desde que entraram na fila (proposta nova, reaberta pelo
--     motor, ou aprovada que VOLTOU sozinha; a que alguém da equipe devolveu não
--     conta como nova). Só as que dá para aprovar: dentro da validade e sem marca
--     que trava (contestado, quarentena, possível mesmo imóvel);
--   * `app.vantagens_avisar`: um aviso no celular para cada admin ativo, tipo novo
--     `vantagem` ("Vantagem para aprovar", que cada um pode desligar em "Avisos
--     no celular"), com quantas e de quais imóveis, e quantas esperam ao todo.
--     Leva à lista curta `/anuncios/vantagens`. No máximo um aviso a cada 12
--     horas; o que chegar no meio entra no seguinte. O texto não leva preço,
--     número de anúncio nem telefone;
--   * `app.diretor_rodar`, seção G: o Diretor passa o aviso ao Cientista quando há
--     vantagem a avisar e o motor terminou (nenhuma coleta rodando e nenhuma conta
--     nos últimos 10 minutos), entre 8h e 20h em Natal, e anota a passagem
--     (`cientista`, `avisar_vantagens`) para a aba Agentes. As seções A a F são as
--     da 20261203150000, sem mudança.
--
-- O QUE NÃO MUDA: o motor, as regras de renovação e de volta para aprovação, quem
-- aprova (admin e gestor, pelas mesmas funções e com as mesmas travas), o que a IA
-- recebe. Nada vai ao cliente; nenhuma chamada de IA.
--
-- AO PUBLICAR: as 19 que esperam desde 27/11 nunca foram avisadas, então o
-- primeiro aviso sai na primeira rodada do Diretor entre 8h e 20h, com todas elas.
--
-- COMO DESFAZER: reaplicar `app.diretor_rodar` da 20261203150000 e
-- `app.avisos_catalogo` e a restrição `push_fila_tipo_check` da 20261201230000
-- (antes, apagar as linhas 'vantagem' de `app.push_fila` e de
-- `public.avisos_desligados`); drop das funções `app.vantagens_avisar`,
-- `app.vantagens_aviso_texto`, `app.vantagens_lista` e `app.vantagens_para_avisar`;
-- `alter table public.mercado_argumentos drop column avisado_em`.
-- Na KOMUNE não faz nada.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O aviso das vantagens é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- 1. Quando a vantagem entrou num aviso
  -- -------------------------------------------------------------------
  alter table public.mercado_argumentos add column if not exists avisado_em timestamptz;
  comment on column public.mercado_argumentos.avisado_em is
    'Quando a vantagem entrou num aviso no celular aos admins (09/12/2026). Ela volta a ser avisada se entrar de novo na fila de aprovação depois disso.';

  -- -------------------------------------------------------------------
  -- 2. O tipo novo de aviso, que cada pessoa pode desligar
  -- -------------------------------------------------------------------
  execute $ddl$
alter table app.push_fila drop constraint if exists push_fila_tipo_check;
alter table app.push_fila add constraint push_fila_tipo_check check (tipo = any (array[
  'mensagem', 'transferencia', 'compromisso', 'lembrete', 'atrasada', 'resumo', 'lote',
  'reuniao_robo', 'publicado', 'ligando', 'ligacao_perdida', 'lead_portal', 'espera',
  'espera_gestao', 'visita_pedida', 'decisao_pedida', 'cliente_quente', 'oportunidade', 'vantagem']));
  $ddl$;

  execute $ddl$
create or replace function app.avisos_catalogo()
 RETURNS TABLE(tipo text, nome text, descricao text, ordem integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $$
  select v.tipo, v.nome, v.descricao, v.ordem
    from (values
      ('mensagem',        'Mensagem nova',              'Quando um cliente ou parceiro escreve no WhatsApp.',            1, null),
      ('transferencia',   'Conversa transferida',       'Quando alguém passa uma conversa para você.',                   2, null),
      ('compromisso',     'Compromisso marcado',        'Quando alguém marca uma reunião ou visita para você.',          3, null),
      ('lembrete',        'Lembrete de compromisso',    '30 minutos antes de cada reunião ou visita sua.',               4, null),
      ('atrasada',        'Resposta atrasada',          'Quando uma conversa espera a nossa resposta há 24 horas.',      5, null),
      ('resumo',          'Resumo das 8h',              'Um aviso por manhã com o que espera você no dia.',              6, null),
      ('lote',            'Lote para ligar',            'Quando a gestão monta ou passa um lote de ligações para você.', 7, 'komune'),
      ('reuniao_robo',    'Reunião marcada pelo robô',  'Quando o robô marca uma reunião com um parceiro seu.',          8, 'komune'),
      ('publicado',       'Parceiro publicado',         'Quando um parceiro seu é publicado na Komune.',                 9, 'komune'),
      ('ligando',         'Cliente ligando',            'Na hora em que um cliente liga pelo WhatsApp, enquanto toca.', 10, 'imova'),
      ('ligacao_perdida', 'Ligação perdida',            'Quando um cliente liga pelo WhatsApp e ninguém atende.',       11, 'imova'),
      ('lead_portal',     'Lead novo dos portais',      'Quando alguém escreve num anúncio do ZAP, do Viva Real ou da OLX.', 12, 'imova'),
      ('espera',          'Cliente esperando resposta', 'Quando um cliente espera a nossa resposta há 15 minutos de trabalho. Antes da primeira resposta, todos que atendem são avisados; depois, quem atende a conversa.', 13, 'imova'),
      ('espera_gestao',   'Cliente esperando há 1 hora', 'Para admin e gestor: quando um cliente espera a nossa resposta há 1 hora de trabalho, com o nome de quem atende.', 14, 'imova'),
      ('visita_pedida',   'Pedido de visita',           'Para admin: quando a IA combina uma visita presencial com um cliente e ela espera a sua aprovação.', 15, 'imova'),
      ('decisao_pedida',  'Decisão para a IA',          'Para admin: quando um cliente faz uma proposta ou pergunta o que só a Imova decide, e a IA espera a sua resposta para responder a ele.', 16, 'imova'),
      ('cliente_quente',  'Cliente quente',             'Para admin: quando um cliente fica quente no Funil, ou volta a escrever depois de a conversa ser concluída. No máximo um por dia para cada cliente.', 17, 'imova'),
      ('oportunidade',    'Oportunidade de captação',   'Para admin: quando a coleta de mercado traz terreno pedindo bem menos por m² que os parecidos, que vale a Imova procurar. No máximo duas vezes por semana.', 18, 'imova'),
      ('vantagem',        'Vantagem para aprovar',      'Para admin: quando o Cientista propõe uma vantagem nova para um imóvel nosso, ou uma já aprovada volta para aprovação e a IA para de usar. Depois da coleta, no máximo um aviso a cada 12 horas.', 19, 'imova')
    ) as v (tipo, nome, descricao, ordem, empresa)
   where v.empresa is null or v.empresa = (select i.empresa from app.identidade i limit 1);
$$;
revoke all on function app.avisos_catalogo() from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 3. As vantagens a avisar
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.vantagens_para_avisar(p_agora timestamptz default now())
returns table (argumento_id uuid, imovel_codigo text, voltou boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.imovel_codigo, x.evento = 'voltou_para_aprovacao'
    from public.mercado_argumentos a
    cross join lateral (
      -- Quando entrou na fila de aprovação pela última vez, sem ser por gente da equipe.
      select e.evento, e.em
        from public.mercado_argumento_eventos e
       where e.argumento_id = a.id
         and e.em <= p_agora
         and (e.evento in ('proposto', 'reaberto')
              or (e.evento = 'voltou_para_aprovacao' and e.por is null))
       order by e.em desc, e.id desc
       limit 1) x
   where a.status = 'proposto'
     and a.valido_ate >= (p_agora at time zone 'America/Fortaleza')::date
     and not (a.marcas && array['contestado', 'quarentena', 'possivel_mesmo_imovel']::text[])
     and x.em > coalesce(a.avisado_em, '-infinity'::timestamptz)
$$;
comment on function app.vantagens_para_avisar(timestamptz) is
  'As vantagens de mercado que esperam aprovação e ainda não foram avisadas desde que entraram na fila (proposta, reaberta, ou aprovada que voltou sozinha), só as que dá para aprovar (Imova, 09/12/2026).';
revoke all on function app.vantagens_para_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 4. O texto do aviso
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.vantagens_lista(p_codigos text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when k.n = 0 then ''
           when k.n = 1 then s.c[1]
           when k.n <= 3 then array_to_string(s.c[1:k.n - 1], ', ') || ' e ' || s.c[k.n]
           else array_to_string(s.c[1:3], ', ') || ' e mais ' || (k.n - 3)
         end
    from (select array(select distinct btrim(x) from unnest(coalesce(p_codigos, '{}'::text[])) x
                        where nullif(btrim(x), '') is not null order by 1) as c) s
    cross join lateral (select coalesce(array_length(s.c, 1), 0) as n) k
$$;
revoke all on function app.vantagens_lista(text[]) from public, anon, authenticated;

create or replace function app.vantagens_aviso_texto(
  p_voltaram integer, p_imoveis_voltaram text[], p_novas integer, p_imoveis_novas text[],
  p_total integer, p_imoveis_total integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_texto text;
  -- As que a primeira frase já conta: as que voltaram, se houver; senão, as novas.
  v_aqui  integer := case when coalesce(p_voltaram, 0) > 0 then p_voltaram else coalesce(p_novas, 0) end;
begin
  if coalesce(p_voltaram, 0) > 0 then
    v_texto := case when p_voltaram = 1
                    then '1 vantagem que já estava aprovada voltou para aprovação ('
                    else p_voltaram || ' vantagens que já estavam aprovadas voltaram para aprovação (' end
               || app.vantagens_lista(p_imoveis_voltaram) || '), e a IA parou de usar.';
  else
    v_texto := 'O Cientista propôs '
               || case when p_novas = 1 then '1 vantagem nova (' else p_novas || ' vantagens novas (' end
               || app.vantagens_lista(p_imoveis_novas) || ').';
  end if;
  if coalesce(p_total, 0) > v_aqui then
    v_texto := v_texto || ' Ao todo, ' || p_total || ' vantagens de ' || p_imoveis_total
               || case when p_imoveis_total = 1 then ' imóvel' else ' imóveis' end
               || ' esperam a sua aprovação.';
  else
    v_texto := v_texto || case when v_aqui = 1 then ' Ela só vai' else ' Elas só vão' end
               || case when coalesce(p_voltaram, 0) > 0 then ' de novo' else '' end
               || ' para a IA depois da sua aprovação.';
  end if;
  return left(v_texto, 240);
end $$;
comment on function app.vantagens_aviso_texto(integer, text[], integer, text[], integer, integer) is
  'O texto do aviso das vantagens para aprovar (Imova, 09/12/2026): quantas voltaram ou chegaram, de quais imóveis, e quantas esperam ao todo. Sem preço nem telefone; até 240 caracteres.';
revoke all on function app.vantagens_aviso_texto(integer, text[], integer, text[], integer, integer)
  from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 5. O aviso no celular, para os admins
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.vantagens_avisar(p_agora timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids       uuid[];
  v_voltaram  integer;
  v_im_volta  text[];
  v_novas     integer;
  v_im_novas  text[];
  v_total     integer;
  v_im_total  integer;
  v_corpo     text;
begin
  -- No máximo um aviso a cada 12 horas: o que chegar no meio entra no seguinte.
  if exists (select 1 from app.push_fila f
              where f.tipo = 'vantagem' and f.criado_em > p_agora - interval '12 hours') then
    return 0;
  end if;

  select array_agg(x.argumento_id),
         count(*) filter (where x.voltou),
         array_agg(x.imovel_codigo) filter (where x.voltou),
         count(*) filter (where not x.voltou),
         array_agg(x.imovel_codigo) filter (where not x.voltou)
    into v_ids, v_voltaram, v_im_volta, v_novas, v_im_novas
    from app.vantagens_para_avisar(p_agora) x;
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    return 0;
  end if;

  -- Ao todo: as que esperam e dá para aprovar, avisadas antes ou agora.
  select count(*), count(distinct a.imovel_codigo)
    into v_total, v_im_total
    from public.mercado_argumentos a
   where a.status = 'proposto'
     and a.valido_ate >= (p_agora at time zone 'America/Fortaleza')::date
     and not (a.marcas && array['contestado', 'quarentena', 'possivel_mesmo_imovel']::text[]);

  v_corpo := app.vantagens_aviso_texto(v_voltaram, v_im_volta, v_novas, v_im_novas, v_total, v_im_total);

  insert into app.push_fila (pessoa_id, tipo, chave, corpo, caminho, criado_em)
  select t.id, 'vantagem',
         'vantagem:' || to_char(p_agora at time zone 'America/Fortaleza', 'YYYYMMDDHH24MI') || ':' || t.id,
         v_corpo, '/anuncios/vantagens', p_agora
    from public.team_directory t
   where t.is_active and t.role = 'admin'
  on conflict (chave) do nothing;

  update public.mercado_argumentos a
     set avisado_em = p_agora
   where a.id = any (v_ids);
  return array_length(v_ids, 1);
end $$;
comment on function app.vantagens_avisar(timestamptz) is
  'O aviso das vantagens para aprovar (Imova, 09/12/2026): para cada admin ativo, um aviso no celular com as vantagens que chegaram ou voltaram para aprovação desde o último aviso, e quantas esperam ao todo. No máximo um a cada 12 horas; quem desligou o tipo "vantagem" não recebe. Devolve quantas vantagens entraram no aviso. Quem chama é o Diretor (seção G).';
revoke all on function app.vantagens_avisar(timestamptz) from public, anon, authenticated;
  $ddl$;

  -- -------------------------------------------------------------------
  -- 6. O Diretor passa o aviso ao Cientista (seção G; A a F sem mudança)
  -- -------------------------------------------------------------------
  execute $ddl$
create or replace function app.diretor_rodar(p_agora timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res       jsonb := '{}'::jsonb;
  v_marca     timestamptz;
  v_fim       timestamptz;
  v_fila      bigint;
  v_n         integer;
  v_r         jsonb;
  v_cfg       jsonb;
  v_hoje      date := (p_agora at time zone 'America/Fortaleza')::date;
  v_dias      integer;
  v_treino    uuid;
  v_ultimo    timestamptz;
  v_ate       timestamptz;
  r           record;
begin
  -- Um Diretor por vez: se o minuto anterior ainda está rodando, este sai.
  if not pg_try_advisory_xact_lock(hashtext('app.diretor_rodar')) then
    return jsonb_build_object('rodou', false, 'motivo', 'ocupado');
  end if;

  -- A. A coleta do Cientista acabou: Oportunidades e o público de cada anúncio.
  begin
    if app.mercado_ligado() then
      select m.em into v_marca from app.diretor_marcas m where m.chave = 'mercado';
      select max(c.fim) into v_fim from public.mercado_coletas c where c.fim is not null;
      select coalesce(sum(x.queue_length), 0) into v_fila from pgmq.metrics('mercado_coleta') x;
      if v_fim is not null and v_fim > coalesce(v_marca, '-infinity'::timestamptz)
         and v_fila = 0
         and not exists (select 1 from public.mercado_coletas c
                          where c.fim is null and c.inicio > p_agora - interval '3 hours')
         and (not exists (select 1 from app.mercado_pendencias q
                           where q.chave = 'veracidade' and (q.pendente or q.ultima_fim is null or q.ultima_fim < v_fim))
              or v_fim < p_agora - interval '1 hour') then
        v_n := app.oportunidades_rodar(p_agora);
        perform app.diretor_passar('oportunidades', 'avaliar_oportunidade', 'coleta_acabou', v_n);
        v_res := v_res || jsonb_build_object('oportunidades', v_n);
        v_n := app.publico_rodar(p_agora);
        perform app.diretor_passar('prospeccao', 'montar_publico', 'coleta_acabou', v_n);
        v_res := v_res || jsonb_build_object('publico', v_n);
        update app.diretor_marcas set em = v_fim where chave = 'mercado';
        update app.diretor_marcas set em = p_agora where chave = 'roteiro_pendente';
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'mercado';
  end;

  -- B. Um anúncio nosso foi criado ou mudado, e ninguém mexe nele há 30 minutos:
  -- só o público dele, e só se a entrada mudou.
  begin
    select m.em into v_marca from app.diretor_marcas m where m.chave = 'anuncios';
    v_ate := p_agora - interval '30 minutes';
    v_ultimo := null;
    v_n := 0;
    for r in
      select a.id, a.codigo, a.updated_at
        from public.anuncios a
       where a.updated_at > coalesce(v_marca, p_agora) and a.updated_at <= v_ate
       order by a.updated_at
       limit 30
    loop
      if app.publico_pedir(r.id, p_agora) then
        perform app.diretor_passar('prospeccao', 'montar_publico', 'anuncio_mudou', 1, null, r.codigo);
        v_n := v_n + 1;
      end if;
      v_ultimo := r.updated_at;
    end loop;
    if v_ultimo is not null then
      update app.diretor_marcas set em = v_ultimo where chave = 'anuncios';
      if v_n > 0 then
        update app.diretor_marcas set em = p_agora where chave = 'roteiro_pendente';
        v_res := v_res || jsonb_build_object('publico_do_anuncio', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'anuncios';
  end;

  -- C. O público ficou pronto: os roteiros dos terrenos grandes.
  begin
    select m.em into v_marca from app.diretor_marcas m where m.chave = 'roteiro_pendente';
    if v_marca is not null
       and (not exists (select 1 from public.anuncio_publico p
                         where p.situacao = 'na_fila' and p.enfileirado_em > p_agora - interval '20 hours')
            or v_marca < p_agora - interval '2 hours') then
      v_r := app.compradoras_rodar(p_agora);
      perform app.diretor_passar('prospeccao', 'montar_roteiro', 'publico_pronto',
                                 coalesce((v_r ->> 'roteiros')::integer, 0));
      if v_r ->> 'carga' is not null then
        perform app.diretor_passar('prospeccao', 'carregar_empresas', 'carga_vencida', 1);
      end if;
      update app.diretor_marcas set em = null where chave = 'roteiro_pendente';
      v_res := v_res || jsonb_build_object('roteiros', v_r);
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'roteiro_pendente';
  end;

  -- D. As oportunidades novas já foram analisadas: o aviso aos admins, em horário de gente.
  begin
    if extract(hour from p_agora at time zone 'America/Fortaleza') between 8 and 19
       and exists (select 1 from public.mercado_oportunidades o
                    where o.situacao = 'aberta' and o.avisado_em is null)
       and not exists (select 1 from public.mercado_oportunidades o
                        where o.situacao = 'na_fila' and o.enfileirado_em > p_agora - interval '2 hours') then
      v_res := v_res || jsonb_build_object('avisos', app.oportunidades_avisar(p_agora));
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'mercado';
  end;

  -- E. O dia da conversa acabou e ela está parada há 3 horas: a Avaliadora avalia o atendimento.
  begin
    v_cfg := app.ia_juiza_config();
    if coalesce((v_cfg ->> 'ligada')::boolean, false) then
      v_dias := greatest(least(coalesce((v_cfg ->> 'dias_para_tras')::int, 7), 30), 1);
      v_treino := app.ia_conversa_de_treino();
      v_n := 0;
      for r in
        select x.conversation_id, x.dia
          from (select q.conversation_id, (q.criada_em at time zone 'America/Fortaleza')::date as dia
                  from public.ia_respostas q
                 where q.message_id is not null and q.acao <> 'retomou'
                   and q.criada_em >= ((v_hoje - v_dias)::timestamp at time zone 'America/Fortaleza')
                   and q.criada_em <  (v_hoje::timestamp at time zone 'America/Fortaleza')
                   and q.conversation_id is distinct from v_treino
                 group by 1, 2) x
         where not exists (select 1 from public.ia_atendimento_notas n
                            where n.conversation_id = x.conversation_id and n.dia = x.dia)
           and not exists (select 1 from public.ingest_dedup d
                            where d.queue = 'ai_jobs'
                              and d.idempotency_key = 'avaliar_atendimento:' || x.conversation_id || ':' || x.dia)
           and not exists (select 1 from public.ia_trabalho_adiado t
                            where t.chave = 'avaliar_atendimento:' || x.conversation_id || ':' || x.dia)
           and coalesce((select max(m.created_at) from public.messages m
                          where m.conversation_id = x.conversation_id), '-infinity'::timestamptz)
               <= p_agora - interval '3 hours'
         order by x.dia, x.conversation_id
         limit 50
      loop
        v_r := app.ia_enfileirar('avaliar_atendimento',
                                 jsonb_build_object('conversation_id', r.conversation_id, 'dia', r.dia),
                                 r.conversation_id::text || ':' || r.dia::text);
        if coalesce((v_r ->> 'enfileirado')::boolean, false) then
          perform app.diretor_passar('avaliadora', 'avaliar_atendimento', 'conversa_esfriou', 1, r.conversation_id);
          v_n := v_n + 1;
        end if;
      end loop;
      if v_n > 0 then
        v_res := v_res || jsonb_build_object('atendimentos', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'avaliadora';
  end;

  -- F. O cliente esquentou há 12 horas (ou um acerto parado voltou): a Avaliadora procura o que deu certo.
  begin
    if exists (select 1 from public.funil_mudancas fm
                where ((fm.de = 'frio' and fm.para in ('morno', 'quente')) or (fm.de = 'morno' and fm.para = 'quente'))
                  and fm.em <= p_agora - interval '12 hours' and fm.em > p_agora - interval '35 days'
                  and not exists (select 1 from public.ia_acertos a where a.mudanca_id = fm.id))
       or exists (select 1 from public.ia_acertos a
                   where a.situacao = 'na_fila' and a.enfileirado_em < p_agora - interval '20 hours') then
      v_n := app.ia_acertos_enfileirar(p_agora);
      insert into public.diretor_passagens (em, para, tarefa, porque, quantos, conversation_id)
      select clock_timestamp(), 'avaliadora', 'aprender_acerto',
             case when a.tentativas > 1 then 'acerto_parado' else 'esquentou_ha_12h' end, 1, a.conversation_id
        from public.ia_acertos a
       where a.situacao = 'na_fila' and a.enfileirado_em = p_agora;
      if v_n > 0 then
        v_res := v_res || jsonb_build_object('acertos', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'avaliadora';
  end;

  -- G. (09/12/2026) Há vantagem nova, ou que voltou, para o dono aprovar, e o motor do
  -- Cientista terminou (nenhuma coleta rodando, nenhuma conta nos últimos 10 minutos):
  -- o aviso aos admins, em horário de gente.
  begin
    if extract(hour from p_agora at time zone 'America/Fortaleza') between 8 and 19
       and exists (select 1 from app.vantagens_para_avisar(p_agora))
       and not exists (select 1 from public.mercado_coletas c
                        where c.fim is null and c.inicio > p_agora - interval '3 hours')
       and coalesce((select max(x.executado_em) from public.mercado_motor_execucoes x), '-infinity'::timestamptz)
           <= p_agora - interval '10 minutes' then
      v_n := app.vantagens_avisar(p_agora);
      perform app.diretor_passar('cientista', 'avisar_vantagens', 'vantagens_para_aprovar', v_n);
      if v_n > 0 then
        v_res := v_res || jsonb_build_object('vantagens', v_n);
      end if;
    end if;
  exception when others then
    update app.diretor_marcas set ultimo_erro = left(sqlerrm, 2000), erro_em = p_agora where chave = 'mercado';
  end;

  return jsonb_build_object('rodou', true) || v_res;
end $$;
revoke all on function app.diretor_rodar(timestamptz) from public, anon, authenticated;
  $ddl$;
end $imova$;
