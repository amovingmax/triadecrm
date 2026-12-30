-- =====================================================================
-- O Assistente Imova FAZ, com o toque do admin (30/12/2026)
-- =====================================================================
-- O dono: "quero que essa IA seja basicamente o Claude, da mesma forma que eu uso aqui".
-- Aqui, antes de mudar alguma coisa, o Claude mostra o que vai fazer e espera o ok. No CRM é
-- igual: a IA PREPARA, o banco confere e monta o cartão, e só o admin executa, no botão.
--
-- O QUE A IA PREPARA (ferramentas `preparar_*`, chamadas por `assistente_ferramenta`):
--   mensagem  → o cartão de mensagem que já existia (`assistente_mensagens`);
--   visita    → `public.visita_marcar_com_imovel`
--   etapa     → `app.api_v1_mover` (a mesma `move_deal` do Funil)
--   nota      → `public.ia_caderno_escrever`, `ia_ficha_ensinar`, `ia_caderno_tirar`
--   preco     → `public.anuncio_salvar`, com o resto do anúncio como está
--   lote      → `public.lote_de_clientes_salvar` e, com texto, `lote_de_clientes_mandar`
-- Nenhuma regra nova: valem as das telas, com as mesmas recusas.
--
-- COMO PREPARA: `app.assistente_acao_montar` confere os dados e escreve o que o admin vai ler;
-- depois a ação é ENSAIADA dentro de um bloco que sempre volta atrás (`raise` no fim). Se o CRM
-- recusaria (horário ocupado, domingo, campo faltando), a IA fica sabendo na hora e conserta,
-- em vez de o admin descobrir no toque. O ensaio não deixa rastro: mensagem, fila, visita e
-- auditoria são linhas do banco e voltam junto.
--
-- COMO FAZ: `public.assistente_acao_fazer`, só para o admin dono do chat, uma vez. O robô
-- (`service_role`) não executa essa função.
--
-- Na KOMUNE não faz nada.
--
-- COMO DESFAZER: drop function public.assistente_acao_fazer(uuid), assistente_acao_cancelar(uuid),
--   app.assistente_preparar, assistente_acao_montar, assistente_acao_rodar, assistente_frase,
--   assistente_o_imovel. A tabela sai com a migração 20261230170000.
-- =====================================================================

do $imova$
begin
  if (select i.empresa from app.identidade i) = 'komune' then
    raise notice 'O assistente é da Imova: nada muda no banco da KOMUNE.';
    return;
  end if;

  execute $ddl$
create or replace function app.assistente_o_imovel(p_codigo text)
returns public.anuncios language plpgsql stable security definer set search_path = '' as $fn$
declare
  a public.anuncios%rowtype;
begin
  select * into a from public.anuncios
   where codigo = upper(btrim(coalesce(p_codigo, ''))) and excluido_em is null;
  if not found then
    raise exception 'Não há imóvel com o código "%". Procure com procurar_imovel e use o campo codigo.', p_codigo;
  end if;
  return a;
end $fn$;

-- As recusas das telas, em frase. Serve ao admin (no toque) e à IA (no ensaio).
create or replace function app.assistente_frase(p_motivo text)
returns text language sql immutable set search_path = '' as $fn$
  select case p_motivo
    when 'horario_ocupado' then 'Esse horário já está ocupado na Agenda.'
    when 'dia_nao_util' then 'O CRM não marca visita em sábado, domingo ou feriado.'
    when 'no_passado' then 'Esse horário já passou.'
    when 'suprimido' then 'Este cliente pediu para não ser contatado.'
    when 'visita_sem_imovel' then 'Falta dizer qual imóvel será visitado.'
    when 'nao_acompanha' then 'Não dá para marcar na agenda dessa pessoa.'
    when 'so_gestao_mexe_no_ar' then 'Só admin e gestor mudam um anúncio que está no ar.'
    when 'no_ar_com_pendencias' then 'O anúncio está no ar com dados faltando. Complete em Anúncios antes.'
    when 'texto_curto' then 'O texto da nota é curto demais.'
    when 'texto_curta' then 'O texto da nota é curto demais.'
    when 'texto_longo' then 'O texto da nota passa de 2.000 letras.'
    when 'texto_longa' then 'Nota de imóvel tem até 300 letras. Resuma ou divida em duas.'
    when 'texto_codigo' then 'A nota não pode ter o código do imóvel.'
    when 'texto_link' then 'A nota não pode ter link.'
    when 'texto_arroba' then 'A nota não pode ter @.'
    when 'texto_telefone' then 'A nota não pode ter telefone nem número com 10 algarismos ou mais.'
    when 'trava_a_ia' then 'Esse texto faria a IA parar de responder. Tire telefone, e-mail e @.'
    when 'linha_inexistente' then 'Essa nota do Caderno não existe mais.'
    when 'ninguem_recebe' then 'Ninguém deste lote pode receber agora: passaram das 24 h, pediram para sair ou já foram chamados nos últimos 3 dias.'
    when 'envio_em_andamento' then 'Este lote já está mandando uma mensagem.'
    when 'nome_invalido' then 'O nome do lote precisa ter de 1 a 80 letras.'
    when 'etapa_igual' then 'O negócio já está nessa etapa.'
    when 'sem_permissao' then 'Você não tem permissão para isso.'
    else 'O CRM não aceitou (' || coalesce(p_motivo, 'sem motivo') || ').'
  end
$fn$;

-- Executa. Quem chama decide se fica: o ensaio volta atrás, o toque do admin grava.
create or replace function app.assistente_acao_rodar(p_acao text, d jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $fn$
declare
  r  jsonb;
  r2 jsonb;
begin
  if p_acao = 'visita' then
    r := public.visita_marcar_com_imovel((d ->> 'ficha')::uuid, (d ->> 'quando')::timestamptz, (d ->> 'negocio')::uuid,
                                         (d ->> 'dono')::uuid, (d ->> 'imovel')::uuid, d ->> 'endereco');
    return r || jsonb_build_object('feito', 'Visita marcada na Agenda.');
  elsif p_acao = 'etapa' then
    r := app.api_v1_mover((d ->> 'negocio')::uuid, d -> 'corpo');
    if r ? 'erro' then
      return jsonb_build_object('ok', false, 'motivo', r -> 'erro' ->> 'codigo', 'frase',
        (r -> 'erro' ->> 'mensagem') || coalesce(' Faltam: ' || (select string_agg(c ->> 'label', ', ')
                                                   from jsonb_array_elements(r -> 'erro' -> 'campos') c), ''));
    end if;
    if not coalesce((r ->> 'mudou')::boolean, false) then
      return jsonb_build_object('ok', false, 'motivo', 'etapa_igual');
    end if;
    return jsonb_build_object('ok', true, 'feito', 'Etapa mudada no Funil.');
  elsif p_acao = 'nota' then
    r := case
      when (d ->> 'tirar')::boolean then public.ia_caderno_tirar((d ->> 'nota')::bigint)
      when d ? 'imovel' then public.ia_ficha_ensinar(array[(d ->> 'imovel')::uuid], d ->> 'texto')
      else public.ia_caderno_escrever(d ->> 'texto', (d ->> 'nota')::bigint) end;
    return r || jsonb_build_object('feito', case when (d ->> 'tirar')::boolean then 'Nota tirada do Caderno.'
                                                 else 'Guardado no Caderno. A IA que atende já usa.' end);
  elsif p_acao = 'preco' then
    select to_jsonb(a) || (d -> 'muda') into r from public.anuncios a where a.id = (d ->> 'imovel')::uuid;
    r := public.anuncio_salvar(r, (d ->> 'imovel')::uuid);
    return r || jsonb_build_object('feito', 'Preço mudado em Anúncios.');
  elsif p_acao = 'lote' then
    r := public.lote_de_clientes_salvar(null, d ->> 'nome', d -> 'criterios',
           array(select jsonb_array_elements_text(d -> 'tirados')::uuid));
    if not coalesce((r ->> 'ok')::boolean, false) then
      return r;
    end if;
    if nullif(d ->> 'texto', '') is null then
      return r || jsonb_build_object('feito', 'Lote criado. Ninguém recebeu mensagem.');
    end if;
    r2 := public.lote_de_clientes_mandar((r ->> 'id')::uuid, array(select jsonb_array_elements_text(d -> 'conversas')::uuid),
                                         d ->> 'texto', null, 'ia');
    if not coalesce((r2 ->> 'ok')::boolean, false) then
      return r2;
    end if;
    return r2 || jsonb_build_object('lote', r ->> 'id', 'feito',
             'Lote criado. A mensagem está saindo para ' || (r2 ->> 'texto')
             || case when (r2 ->> 'texto')::int = 1 then ' cliente' else ' clientes' end || ', e a IA continua com quem responder.');
  end if;
  return jsonb_build_object('ok', false, 'motivo', 'acao_desconhecida');
end $fn$;

-- Confere o que a IA pediu e monta o cartão: {acao, dados, resumo}. Erro vira frase para ela.
create or replace function app.assistente_acao_montar(p_acao text, p jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare
  v_eu     uuid := auth.uid();
  v_conv   uuid;
  c        public.conversations%rowtype;
  a        public.anuncios%rowtype;
  v_nome   text;
  v_quando timestamptz;
  v_dono   uuid;
  v_deal   uuid;
  v_de     public.stages%rowtype;
  v_para   public.stages%rowtype;
  v_ids    uuid[];
  v_sem    text;
  v_cod    text;
  v_texto  text;
  v_antes  text;
  v_muda   jsonb := '{}'::jsonb;
  v_linhas jsonb := '[]'::jsonb;
  v_corpo  jsonb;
  k        public.ia_caderno%rowtype;
begin
  if p_acao in ('visita', 'etapa') then
    v_conv := app.assistente_do_ref(p ->> 'lead');
    if v_conv is null then
      raise exception 'Lead não encontrado: use o código "lead-..." que as ferramentas devolvem.';
    end if;
    select * into c from public.conversations where id = v_conv;
    v_nome := app.assistente_nome_inteiro(v_conv);
    if c.organization_id is null then
      raise exception '% ainda não tem ficha no CRM. A ficha se cria na conversa, no botão Criar ficha.', v_nome;
    end if;
    v_deal := app.wa_negocio_da_ficha(c.organization_id);
  end if;
  if p_acao in ('visita', 'etapa') and nullif(btrim(p ->> 'quando'), '') is not null then
    if p ->> 'quando' !~ '^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$' then
      raise exception 'quando precisa ser "AAAA-MM-DD HH:MM", na hora de Natal.';
    end if;
    v_quando := (p ->> 'quando')::timestamp at time zone 'America/Fortaleza';
  end if;

  if p_acao = 'visita' then
    if v_quando is null then
      raise exception 'Falta o dia e a hora da visita.';
    end if;
    v_cod := coalesce(nullif(btrim(p ->> 'imovel'), ''), (
      select i.codigo from public.interesse_no_imovel i
       where i.conversation_id = v_conv
       order by case i.nivel when 'muito' then 0 when 'interessado' then 1 else 2 end, i.atualizado_em desc limit 1));
    if v_cod is null then
      raise exception 'Falta dizer qual imóvel: % não tem imóvel de interesse registrado.', v_nome;
    end if;
    a := app.assistente_o_imovel(v_cod);
    -- Na agenda de quem atende a conversa; sem ninguém, na de quem pediu.
    v_dono := coalesce((select pr.id from public.profiles pr where pr.id = c.assignee_id and pr.is_active), v_eu);
    return jsonb_build_object('acao', 'visita',
      'dados', jsonb_build_object('ficha', c.organization_id, 'quando', v_quando, 'negocio', v_deal, 'dono', v_dono,
                 'imovel', a.id, 'endereco', coalesce(app.anuncio_endereco(a.id), concat_ws(', ', a.titulo, a.bairro, a.cidade))),
      'resumo', jsonb_build_object('titulo', 'Marcar visita', 'botao', 'Marcar visita', 'linhas', jsonb_build_array(
                 jsonb_build_object('r', 'Cliente', 'v', v_nome),
                 jsonb_build_object('r', 'Quando', 'v', app.assistente_dia(v_quando)),
                 jsonb_build_object('r', 'Imóvel', 'v', coalesce(nullif(btrim(a.titulo), ''), a.codigo)),
                 jsonb_build_object('r', 'Na agenda de', 'v', (select pr.full_name from public.profiles pr where pr.id = v_dono))),
                 'obs', 'Entra na Agenda. O cliente só fica sabendo pela mensagem.'));

  elsif p_acao = 'etapa' then
    if v_deal is null then
      raise exception '% não tem negócio aberto no Funil.', v_nome;
    end if;
    select s.* into v_de from public.deals d join public.stages s on s.id = d.stage_id where d.id = v_deal;
    select s.* into v_para from public.stages s
     where s.pipeline_id = v_de.pipeline_id and s.retired_at is null
       and app.assistente_limpo(p ->> 'etapa') in (app.assistente_limpo(s.name), s.slug);
    if not found then
      raise exception 'Não há etapa "%". As etapas são: %.', p ->> 'etapa', (
        select string_agg(s.name, ', ' order by s.position) from public.stages s
         where s.pipeline_id = v_de.pipeline_id and s.retired_at is null);
    end if;
    v_corpo := jsonb_strip_nulls(jsonb_build_object('etapa', v_para.id::text,
      'motivo', nullif(btrim(p ->> 'motivo'), ''),
      'motivo_da_perda', nullif(btrim(p ->> 'motivo_da_perda'), ''),
      'campos', case when v_quando is not null then jsonb_build_object('meeting_at', v_quando, 'meeting_format', 'visita') end));
    if v_para.is_lost then
      if v_corpo ->> 'motivo_da_perda' is null or not exists (
           select 1 from public.lost_reasons lr where lr.is_active and lr.slug = lower(v_corpo ->> 'motivo_da_perda')) then
        raise exception 'Para perder o negócio, mande motivo_da_perda com um destes: %.', (
          select string_agg(lr.slug, ', ') from public.lost_reasons lr where lr.is_active);
      end if;
      v_linhas := v_linhas || jsonb_build_object('r', 'Motivo', 'v', (
        select lr.name from public.lost_reasons lr where lr.is_active and lr.slug = lower(v_corpo ->> 'motivo_da_perda')));
    end if;
    if v_quando is not null then
      v_linhas := v_linhas || jsonb_build_object('r', 'Visita em', 'v', app.assistente_dia(v_quando));
    end if;
    return jsonb_build_object('acao', 'etapa',
      'dados', jsonb_build_object('negocio', v_deal, 'corpo', v_corpo),
      'resumo', jsonb_build_object('titulo', 'Mudar a etapa no Funil', 'botao', 'Mudar etapa', 'linhas',
                 jsonb_build_array(jsonb_build_object('r', 'Cliente', 'v', v_nome),
                                   jsonb_build_object('r', 'De', 'v', v_de.name),
                                   jsonb_build_object('r', 'Para', 'v', v_para.name)) || v_linhas));

  elsif p_acao = 'nota' then
    v_texto := btrim(coalesce(p ->> 'texto', ''));
    if p ->> 'nota' ~ '^\d+$' then
      select * into k from public.ia_caderno x where x.id = (p ->> 'nota')::bigint and x.ativo;
      if not found then
        raise exception 'Não há nota % no Caderno. Leia com ler_caderno e use o número do campo nota.', p ->> 'nota';
      end if;
      v_antes := k.texto;
    end if;
    if coalesce((p ->> 'tirar')::boolean, false) then
      if k.id is null then
        raise exception 'Para tirar, diga o número da nota.';
      end if;
      return jsonb_build_object('acao', 'nota', 'dados', jsonb_build_object('nota', k.id, 'tirar', true),
        'resumo', jsonb_build_object('titulo', 'Tirar uma nota do Caderno', 'botao', 'Tirar do Caderno', 'linhas', '[]'::jsonb,
                    'texto', v_antes, 'obs', 'A IA que atende deixa de usar esta nota.'));
    end if;
    if v_texto = '' then
      raise exception 'Falta o texto da nota.';
    end if;
    if k.id is not null then
      return jsonb_build_object('acao', 'nota', 'dados', jsonb_build_object('nota', k.id, 'texto', v_texto),
        'resumo', jsonb_build_object('titulo', 'Mudar uma nota do Caderno', 'botao', 'Guardar no Caderno', 'linhas', '[]'::jsonb,
                    'texto', v_texto, 'antes', v_antes));
    end if;
    if nullif(btrim(p ->> 'imovel'), '') is not null then
      a := app.assistente_o_imovel(p ->> 'imovel');
      return jsonb_build_object('acao', 'nota', 'dados', jsonb_build_object('imovel', a.id, 'texto', v_texto, 'refaz', p -> 'refaz'),
        'resumo', jsonb_build_object('titulo', 'Ensinar a IA que atende', 'botao', 'Guardar no Caderno', 'texto', v_texto,
                    'linhas', jsonb_build_array(jsonb_build_object('r', 'Onde', 'v',
                      'Ficha de ' || coalesce(nullif(btrim(a.titulo), ''), a.codigo)))));
    end if;
    return jsonb_build_object('acao', 'nota', 'dados', jsonb_build_object('texto', v_texto, 'refaz', p -> 'refaz'),
      'resumo', jsonb_build_object('titulo', 'Ensinar a IA que atende', 'botao', 'Guardar no Caderno', 'texto', v_texto,
                  'linhas', jsonb_build_array(jsonb_build_object('r', 'Onde', 'v', 'Instruções gerais'))));

  elsif p_acao = 'preco' then
    a := app.assistente_o_imovel(p ->> 'imovel');
    if p ->> 'venda' ~ '^\d+(\.\d+)?$' then
      if a.negocio = 'aluguel' then raise exception 'Este imóvel é só de aluguel: use aluguel, não venda.'; end if;
      v_muda := v_muda || jsonb_build_object('preco_venda', (p ->> 'venda')::numeric);
      v_linhas := v_linhas || jsonb_build_object('r', 'Venda', 'v', coalesce(app.assistente_reais(a.preco_venda), 'sem preço')
                                                   || ' → ' || app.assistente_reais((p ->> 'venda')::numeric));
    end if;
    if p ->> 'aluguel' ~ '^\d+(\.\d+)?$' then
      if a.negocio = 'venda' then raise exception 'Este imóvel é só de venda: use venda, não aluguel.'; end if;
      v_muda := v_muda || jsonb_build_object('preco_aluguel', (p ->> 'aluguel')::numeric);
      v_linhas := v_linhas || jsonb_build_object('r', 'Aluguel', 'v', coalesce(app.assistente_reais(a.preco_aluguel), 'sem preço')
                                                   || ' → ' || app.assistente_reais((p ->> 'aluguel')::numeric));
    end if;
    if v_muda = '{}'::jsonb then
      raise exception 'Falta o preço novo: mande venda ou aluguel, só com algarismos.';
    end if;
    return jsonb_build_object('acao', 'preco', 'dados', jsonb_build_object('imovel', a.id, 'muda', v_muda),
      'resumo', jsonb_build_object('titulo', 'Mudar o preço', 'botao', 'Mudar o preço',
                 'linhas', jsonb_build_array(jsonb_build_object('r', 'Imóvel', 'v', coalesce(nullif(btrim(a.titulo), ''), a.codigo))) || v_linhas)
                 || case when a.situacao = 'no_ar' then jsonb_build_object('obs',
                      'O anúncio está no ar: os portais pegam o preço novo na próxima leitura.') else '{}'::jsonb end);

  elsif p_acao = 'lote' then
    if char_length(btrim(coalesce(p ->> 'nome', ''))) not between 1 and 80 then
      raise exception 'O nome do lote precisa ter de 1 a 80 letras.';
    end if;
    v_texto := nullif(btrim(coalesce(p ->> 'mensagem', '')), '');
    if char_length(v_texto) > 1000 then
      raise exception 'A mensagem do lote tem até 1.000 letras.';
    end if;
    select array_agg(distinct x.id) filter (where x.id is not null and f.conversation_id is not null),
           string_agg(distinct coalesce(app.assistente_nome_curto(app.assistente_nome_inteiro(x.id)), x.r), ', ')
             filter (where x.id is null or f.conversation_id is null)
      into v_ids, v_sem
      from (select r, app.assistente_do_ref(r) as id
              from jsonb_array_elements_text(case when jsonb_typeof(p -> 'leads') = 'array' then p -> 'leads' else '[]'::jsonb end) r) x
      left join public.funil_clientes f on f.conversation_id = x.id and f.temperatura in ('quente', 'morno', 'frio');
    if v_sem is not null then
      raise exception 'Estes não podem entrar em lote, porque ainda não têm temperatura: %. Tire da lista e avise o administrador.', v_sem;
    end if;
    if v_ids is null then
      raise exception 'Mande em leads os códigos de quem entra no lote.';
    end if;
    -- O lote é uma regra com exceções: a temperatura deles, o imóvel que todos têm em comum, e
    -- fora quem também caberia na regra mas não foi escolhido.
    select x.codigo into v_cod
      from public.interesse_no_imovel x where x.conversation_id = any (v_ids)
     group by x.codigo having count(distinct x.conversation_id) = cardinality(v_ids)
     order by count(*) desc limit 1;
    v_corpo := jsonb_build_array(jsonb_build_object('campo', 'temp', 'valores', (
                 select jsonb_agg(distinct f.temperatura) from public.funil_clientes f where f.conversation_id = any (v_ids))))
               || case when v_cod is not null then jsonb_build_array(jsonb_build_object('campo', 'imovel', 'valores', jsonb_build_array(v_cod)))
                       else '[]'::jsonb end;
    return jsonb_build_object('acao', 'lote',
      'dados', jsonb_build_object('nome', btrim(p ->> 'nome'), 'criterios', v_corpo, 'conversas', to_jsonb(v_ids), 'texto', v_texto,
                 'tirados', (select coalesce(jsonb_agg(f.conversation_id), '[]'::jsonb) from public.funil_clientes f
                              where f.temperatura in (select jsonb_array_elements_text(v_corpo -> 0 -> 'valores'))
                                and f.conversation_id <> all (v_ids)
                                and (v_cod is null or exists (select 1 from public.interesse_no_imovel i
                                       where i.conversation_id = f.conversation_id and i.codigo = v_cod)))),
      'resumo', jsonb_build_object(
                 'titulo', case when v_texto is null then 'Criar lote' else 'Criar lote e mandar mensagem' end,
                 'botao', case when v_texto is null then 'Criar lote' else 'Enviar ao lote' end,
                 'linhas', jsonb_build_array(jsonb_build_object('r', 'Lote', 'v', btrim(p ->> 'nome')),
                   jsonb_build_object('r', 'Clientes', 'v', (
                     select string_agg(app.assistente_nome_inteiro(i), ', ' order by app.assistente_nome_inteiro(i)) from unnest(v_ids) i))),
                 'texto', v_texto, 'balao', v_texto is not null));
  end if;
  raise exception 'Ação desconhecida.';
end $fn$;

-- Quem está no lote e não recebe a mensagem agora, com o motivo: a mesma regra e a mesma ordem
-- de `lote_de_clientes_mandar` sem modelo.
create or replace function app.assistente_fora_do_lote(p_conversas jsonb)
returns text language sql stable security definer set search_path = '' as $fn$
  select string_agg(x.nome || ' (' || x.motivo || ')', ', ' order by x.nome) from (
    select app.assistente_nome_inteiro(c.id) as nome,
           case when coalesce(o.do_not_contact, false) or c.bloqueada_em is not null
                     or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null
                then 'pediu para não receber'
                when app.lote_cortesia(c.id) then 'já recebeu mensagem nossa nos últimos 3 dias e não respondeu'
                when not app.janela_de_24h_aberta(c.id, now()) then 'passou das 24 h' end as motivo
      from public.conversations c left join public.organizations o on o.id = c.organization_id
     where c.id in (select v::uuid from jsonb_array_elements_text(p_conversas) v)) x
   where x.motivo is not null
$fn$;

create or replace function app.assistente_reais(p numeric)
returns text language sql immutable set search_path = '' as $fn$
  select 'R$ ' || replace(replace(replace(to_char(p, 'FM999,999,999,990.00'), ',', '#'), '.', ','), '#', '.')
$fn$;

-- A IA prepara; o cartão espera a resposta dela para aparecer.
create or replace function app.assistente_preparar(p_pedido bigint, p_nome text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $fn$
declare
  v_conv  uuid;
  v_texto text;
  c       public.conversations%rowtype;
  v_novo  jsonb;
  v_r     jsonb;
  v_ia    jsonb := '{}'::jsonb;
  v_prep  jsonb;
begin
  select coalesce(i.dados -> 'preparados', '[]'::jsonb) into v_prep
    from public.assistente_itens i where i.id = p_pedido for update;
  if jsonb_array_length(v_prep) >= 12 then
    raise exception 'Já são 12 cartões neste pedido. Para mais clientes, use preparar_lote.';
  end if;

  if p_nome = 'preparar_mensagem' then
    v_conv := app.assistente_do_ref(p ->> 'lead');
    if v_conv is null then
      raise exception 'Lead não encontrado: use o código "lead-..." que as ferramentas devolvem.';
    end if;
    select * into c from public.conversations where id = v_conv;
    if c.bloqueada_em is not null
       or app.wa_motivo_de_recusa(c.organization_id, c.contact_id, c.peer_phone_e164) is not null then
      raise exception 'Este cliente pediu para não receber mensagem ou está bloqueado. Diga isso ao administrador.';
    end if;
    v_texto := app.lote_texto_para(btrim(coalesce(p ->> 'mensagem', '')), v_conv);
    if coalesce(v_texto, '') = '' or char_length(v_texto) > 1000 then
      raise exception 'A mensagem precisa ter de 1 a 1.000 letras.';
    end if;
    v_novo := jsonb_build_object('tipo', 'mensagem', 'conversa', v_conv, 'texto', v_texto,
                                 'avisos', coalesce(p -> 'avisos', '[]'::jsonb));
    v_ia := jsonb_build_object(
      'janela_aberta', app.ia_decisao_janela_aberta(v_conv),
      'depois', case when app.ia_atende(v_conv) then 'a IA que atende continua a conversa quando o cliente responder'
                     else 'a IA está parada nesta conversa: a resposta fica com a equipe' end);
    -- Reescreveu para o mesmo cliente: vale o texto novo.
    select coalesce(jsonb_agg(e order by n), '[]'::jsonb) into v_prep
      from jsonb_array_elements(v_prep) with ordinality x(e, n)
     where not (e ->> 'tipo' = 'mensagem' and e ->> 'conversa' = v_conv::text);
  else
    v_novo := app.assistente_acao_montar(replace(p_nome, 'preparar_', ''), p) || jsonb_build_object('tipo', 'acao');
    -- O ensaio: roda de verdade e volta atrás, sempre.
    begin
      v_r := app.assistente_acao_rodar(v_novo ->> 'acao', v_novo -> 'dados');
      raise exception using errcode = 'P0001', message = 'assistente_ensaio';
    exception when others then
      if sqlerrm <> 'assistente_ensaio' then raise; end if;
    end;
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      raise exception '%', coalesce(v_r ->> 'frase', app.assistente_frase(v_r ->> 'motivo'));
    end if;
    if v_novo ->> 'acao' = 'lote' and v_r ? 'texto' then
      v_novo := jsonb_set(v_novo, '{resumo,linhas}', (v_novo -> 'resumo' -> 'linhas') || jsonb_build_object('r', 'Recebem agora',
                  'v', (v_r ->> 'texto') || ' de ' || jsonb_array_length(v_novo -> 'dados' -> 'conversas')));
      if (v_r ->> 'fora')::int > 0 then
        v_novo := jsonb_set(v_novo, '{resumo,linhas}', (v_novo -> 'resumo' -> 'linhas') || jsonb_build_object('r', 'Não recebem',
                    'v', app.assistente_fora_do_lote(v_novo -> 'dados' -> 'conversas')));
      end if;
    end if;
    v_ia := jsonb_build_object('cartao', v_novo -> 'resumo');
    select coalesce(jsonb_agg(e order by n), '[]'::jsonb) into v_prep
      from jsonb_array_elements(v_prep) with ordinality x(e, n)
     where not (e ->> 'tipo' = 'acao' and e ->> 'acao' = v_novo ->> 'acao' and v_novo ->> 'acao' <> 'preco'
                and coalesce(app.assistente_alvo(v_novo ->> 'acao', e -> 'dados')
                             = app.assistente_alvo(v_novo ->> 'acao', v_novo -> 'dados'), false));
  end if;

  update public.assistente_itens i set dados = jsonb_set(i.dados, '{preparados}', v_prep || v_novo) where i.id = p_pedido;
  return jsonb_build_object('ok', true, 'aviso', 'O cartão aparece com a sua resposta. Nada foi feito ainda: quem confirma é o administrador.') || v_ia;
end $fn$;

-- O toque do admin.
create or replace function public.assistente_acao_fazer(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  x        public.assistente_acoes%rowtype;
  v_r      jsonb;
  v_estado text;
  v_texto  text;
  v_det    text;
  v_dica   text;
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  select s.* into x from public.assistente_acoes s
    join public.assistente_itens i on i.id = s.item_id
    join public.assistente_conversas k on k.id = i.conversa_id
   where s.id = p_id and k.dono = auth.uid()
     for update of s;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'nao_existe');
  end if;
  if x.situacao <> 'proposta' then
    return jsonb_build_object('ok', false, 'motivo', 'ja_decidida', 'situacao', x.situacao);
  end if;
  begin
    v_r := app.assistente_acao_rodar(x.acao, x.dados);
    -- Recusou no meio (lote criado, mensagem recusada): desfaz tudo.
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      raise exception using errcode = 'P0001', message = 'assistente_desfaz';
    end if;
  exception when others then
    get stacked diagnostics v_estado = returned_sqlstate, v_texto = message_text,
                            v_det = pg_exception_detail, v_dica = pg_exception_hint;
    if v_texto <> 'assistente_desfaz' then
      v_r := jsonb_build_object('ok', false, 'motivo', 'erro',
               'frase', app.api_resposta_da_excecao(v_estado, v_texto, v_det, v_dica) -> 'erro' ->> 'mensagem');
    end if;
  end;
  if not coalesce((v_r ->> 'ok')::boolean, false) then
    update public.assistente_acoes set motivo = left(coalesce(v_r ->> 'motivo', 'erro'), 200) where id = x.id;
    return jsonb_build_object('ok', false, 'motivo', coalesce(v_r ->> 'motivo', 'erro'),
                              'frase', coalesce(v_r ->> 'frase', app.assistente_frase(v_r ->> 'motivo')));
  end if;
  update public.assistente_acoes
     set situacao = 'feita', resultado = v_r, motivo = null, decidida_por = auth.uid(), decidida_em = now()
   where id = x.id;
  return jsonb_build_object('ok', true, 'feito', v_r ->> 'feito');
end $fn$;

create or replace function public.assistente_acao_cancelar(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
begin
  if auth.uid() is null or not app.is_admin() then
    return jsonb_build_object('ok', false, 'motivo', 'sem_permissao');
  end if;
  update public.assistente_acoes s
     set situacao = 'cancelada', decidida_por = auth.uid(), decidida_em = now()
    from public.assistente_itens i join public.assistente_conversas k on k.id = i.conversa_id
   where s.id = p_id and i.id = s.item_id and k.dono = auth.uid() and s.situacao = 'proposta';
  return case when found then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'motivo', 'ja_decidida') end;
end $fn$;

revoke all on function app.assistente_o_imovel(text), app.assistente_frase(text), app.assistente_reais(numeric),
  app.assistente_fora_do_lote(jsonb),
  app.assistente_acao_rodar(text, jsonb), app.assistente_acao_montar(text, jsonb),
  app.assistente_preparar(bigint, text, jsonb) from public, anon, authenticated;
revoke all on function public.assistente_acao_fazer(uuid), public.assistente_acao_cancelar(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.assistente_acao_fazer(uuid), public.assistente_acao_cancelar(uuid) to authenticated;
  $ddl$;
end $imova$;
