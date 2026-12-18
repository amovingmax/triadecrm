"""Enche o banco LOCAL do Supabase com dados para testar a extração (nunca a produção).

- Mercado: lê os anúncios públicos de terceiros da Imova pelo conector do Tríade (só leitura) e
  copia para as tabelas `mercado_*` do banco local.
- Atendimento: inventa conversas, mensagens, chegadas e negócios (nada real).
- Agenda (`--agenda`): inventa, para as conversas já semeadas, pedidos de visita da IA, visitas da
  Agenda, reuniões presenciais, desfechos (fechou, desistiu, pode voltar) e imóveis da casa.
  Os ids saem da conversa (uuid5), então rodar de novo não duplica nada.

Com `--mais`, acrescenta um lote novo e mexe em linhas antigas, para provar que a extração
incremental traz só o que mudou.

    .venv/bin/python testes/semear_banco_local.py --url postgresql://postgres:postgres@127.0.0.1:58622/postgres
    .venv/bin/python testes/semear_banco_local.py --url ... --agenda
    .venv/bin/python testes/semear_banco_local.py --url ... --mais
"""
from __future__ import annotations

import argparse
import datetime as dt
import pathlib
import random
import urllib.parse
import uuid

import sys

import psycopg2
import psycopg2.extras

psycopg2.extras.register_uuid()

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "extrair"))
from conector import MERCADO, Conector, ler_tudo  # noqa: E402
FUSO = dt.timezone(dt.timedelta(hours=-3))
CANAIS = [("placa", "foto_da_placa"), ("anuncios", "canal_pro"), ("anuncios", "meta_anuncio"),
          ("redes_sociais", "instagram"), ("nao_identificado", "desconhecido")]


def so_local(url: str) -> None:
    host = urllib.parse.urlparse(url).hostname
    if host not in ("127.0.0.1", "localhost"):
        raise SystemExit(f"recusado: {host} não é o banco local")


def do_conector(c: Conector, tabela: str) -> list[dict]:
    return ler_tudo(c, tabela, MERCADO[tabela])


def inserir(cur, tabela: str, linhas: list[dict]) -> None:
    if not linhas:
        return
    # Colunas calculadas pelo banco (area_ref, m2, canal...) não recebem valor.
    cur.execute("select column_name from information_schema.columns where table_schema = 'public' "
                "and table_name = %s and (is_generated = 'ALWAYS' or identity_generation = 'ALWAYS')",
                (tabela,))
    calculadas = {r[0] for r in cur.fetchall()}
    cols = [c for c in linhas[0] if c not in calculadas]
    psycopg2.extras.execute_values(
        cur,
        f"insert into public.{tabela} ({', '.join(cols)}) values %s on conflict do nothing",
        [tuple(l[c] for c in cols) for l in linhas],
    )


def mercado(cur) -> None:
    c = Conector()
    linhas = []
    for r in do_conector(c, "mercado_anuncios"):
        r["id_externo"] = str(r["id"])
        r["url"] = f"https://exemplo.invalido/{r['id']}"
        linhas.append(r)
    inserir(cur, "mercado_anuncios", linhas)
    for tabela, extra in [("mercado_anuncio_precos", {}), ("mercado_coletas", {"coletor_versao": "semente"})]:
        inserir(cur, tabela, [{**r, **extra} for r in do_conector(c, tabela)])
    inserir(cur, "mercado_celulas", do_conector(c, "mercado_celulas"))
    print(f"mercado: {len(linhas)} anúncios")


def atendimento(cur, n: int, rnd: random.Random, ate: dt.datetime, dias: float = 30,
                carimbo: dt.datetime | None = None) -> None:
    """carimbo: a hora que o gatilho do banco poria em updated_at (o semear desliga os gatilhos)."""
    cur.execute("select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id "
                "where p.slug = 'fornecedor' and s.retired_at is null and not s.is_lost order by s.position")
    etapas = [r[0] for r in cur.fetchall()]
    equipe = [uuid.UUID(int=rnd.getrandbits(128)) for _ in range(3)]
    for _ in range(n):
        inicio = ate - dt.timedelta(days=rnd.uniform(0, dias))
        org, conv, deal = (uuid.UUID(int=rnd.getrandbits(128)) for _ in range(3))
        dono = rnd.choice(equipe)
        etapa = rnd.choice(etapas[:4])
        inserir(cur, "deals", [{"id": deal, "organization_id": org, "pipeline_id": 1, "stage_id": etapa,
                                "status": "open", "temperature": rnd.choice(["frio", "morno", "quente"]),
                                "created_at": inicio, "updated_at": carimbo or inicio}])
        inserir(cur, "deal_stage_history", [{"deal_id": deal, "to_stage_id": etapa, "changed_at": inicio}])
        msgs, t = [], inicio
        primeira = None
        for i in range(rnd.randint(2, 10)):
            entra = i % 2 == 0
            mid = uuid.UUID(int=rnd.getrandbits(128))
            primeira = primeira or mid
            msgs.append({"id": mid, "conversation_id": conv, "direction": "in" if entra else "out",
                         "type": "text", "status": "received" if entra else "read",
                         "author_kind": "system" if entra else rnd.choice(["bot_ai", "human"]),
                         "origin": "crm", "body": "mensagem inventada (teste local)", "created_at": t})
            # Nada no futuro: no banco de verdade a hora vem do relógio dele.
            t = min(t + dt.timedelta(minutes=rnd.expovariate(1 / 30)), ate)
        inserir(cur, "conversations", [{"id": conv, "channel": "whatsapp", "business_number": "+5584000000000",
                                        "peer_phone_e164": f"+55849{rnd.randint(10**7, 10**8 - 1)}",
                                        "organization_id": org, "deal_id": deal, "assignee_id": dono,
                                        "status": "aguardando_nos", "created_at": inicio,
                                        "last_message_at": t, "updated_at": carimbo or t}])
        inserir(cur, "messages", msgs)
        canal, subcanal = rnd.choice(CANAIS)
        inserir(cur, "chegadas", [{"conversation_id": conv, "primeira_mensagem_id": primeira,
                                   "inicio_em": inicio, "fecha_em": inicio + dt.timedelta(hours=24),
                                   "situacao": "fechada", "canal_automatico": canal, "subcanal_automatico": subcanal,
                                   "decidido_por": "regra", "created_at": inicio}])
    print(f"atendimento: {n} conversas novas")


ESPACO = uuid.UUID("5d0c6a1e-2f63-4c7e-9a51-18122026a9e4")


def uid(*partes) -> uuid.UUID:
    return uuid.uuid5(ESPACO, ":".join(map(str, partes)))


def agenda(cur, rnd: random.Random, agora: dt.datetime) -> None:
    """Visitas, pedidos de visita, reuniões, desfechos e imóveis para as conversas já semeadas.

    O sorteio é independente do tempo de resposta e do canal: os números que saírem daqui só
    provam que as contas estão certas, não dizem nada sobre o atendimento de verdade.
    """
    codigos = [f"AP{n:04d}" for n in range(1, 9)]
    inserir(cur, "anuncios", [{"id": uid("imovel", c), "codigo": c, "situacao": "no_ar", "tipo": "apartamento",
                               "negocio": "venda", "preco_venda": rnd.randrange(300, 1500) * 1000,
                               "area_util": rnd.randrange(50, 180), "quartos": rnd.randint(1, 4),
                               "cidade": "Natal", "bairro": "Bairro inventado", "origem": "crm",
                               "criado_em": agora - dt.timedelta(days=40), "publicado_em": agora - dt.timedelta(days=39),
                               "updated_at": agora - dt.timedelta(days=39)} for c in codigos])
    cur.execute("select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id "
                "where p.slug = 'fornecedor' and s.is_won limit 1")
    etapa_ganho = cur.fetchone()[0]
    cur.execute("select s.id from public.stages s join public.pipelines p on p.id = s.pipeline_id "
                "where p.slug = 'fornecedor' and s.is_lost and s.retired_at is null order by s.position limit 1")
    etapa_perda = cur.fetchone()[0]
    cur.execute("select ch.conversation_id, ch.inicio_em, c.deal_id, c.organization_id, c.assignee_id, d.stage_id "
                "from public.chegadas ch join public.conversations c on c.id = ch.conversation_id "
                "join public.deals d on d.id = c.deal_id order by ch.inicio_em")
    pedidos, tarefas, reunioes, desfechos, ganhos = [], [], [], [], []
    for conv, inicio, deal, org, dono, etapa in cur.fetchall():
        def depois(h_min: float, h_max: float) -> dt.datetime:
            return min(inicio + dt.timedelta(hours=rnd.uniform(h_min, h_max)), agora)

        def tarefa(tid, criada, marcada, situacao, origem):
            return {"id": tid, "title": "Visita (teste local)", "kind": "visit", "status": situacao,
                    "origin": origem, "deal_id": deal, "organization_id": org, "assignee_id": dono,
                    "due_at": marcada, "completed_at": marcada if situacao == "done" else None,
                    "created_at": criada, "updated_at": criada}

        sorte = rnd.random()
        if sorte < 0.35:  # a IA combinou a visita na conversa
            criado = depois(0.2, 120)
            situacao = rnd.choices(["aprovada", "recusada", "pendente", "outro_dia"], [6, 1, 2, 1])[0]
            marcada = criado + dt.timedelta(days=rnd.uniform(1, 4))
            tid = None
            if situacao == "aprovada":
                tid = uid("tarefa", conv)
                feita = "done" if marcada < agora and rnd.random() < 0.7 else "todo"
                tarefas.append(tarefa(tid, criado, marcada, feita, "ai"))
            pedidos.append({"id": uid("pedido", conv), "conversation_id": conv, "organization_id": org,
                            "imovel_codigo": rnd.choice(codigos), "data": marcada.date(),
                            "periodo": rnd.choice(["manha", "tarde"]), "situacao": situacao,
                            "marcada_para": marcada if situacao == "aprovada" else None,
                            "decidido_em": criado + dt.timedelta(minutes=20) if situacao != "pendente" else None,
                            "task_id": tid, "criado_em": criado})
        elif sorte < 0.45:  # visita marcada à mão na Agenda
            criada = depois(1, 200)
            tarefas.append(tarefa(uid("tarefa", conv), criada, criada + dt.timedelta(days=2),
                                  rnd.choice(["todo", "done", "cancelled"]), "manual"))
        elif sorte < 0.50:  # reunião presencial (visita pela agenda de reuniões)
            criada = depois(1, 48)
            comeca = criada + dt.timedelta(days=rnd.uniform(1, 3))
            reunioes.append({"id": uid("reuniao", conv), "organization_id": org, "deal_id": deal,
                             "conversation_id": conv, "dono_id": dono, "titulo": "Visita (teste local)",
                             "local": "Local inventado", "formato": "presencial", "inicio": comeca,
                             "fim": comeca + dt.timedelta(hours=1),
                             "estado": rnd.choice(["marcada", "realizada", "nao_compareceu", "cancelada"]),
                             "marcada_por": "pessoa", "criada_em": criada, "atualizada_em": criada})
        d = rnd.random()
        if d < 0.40:
            fim = depois(72, 600)
            desfecho = "fechou" if d < 0.15 else "desistiu" if d < 0.30 else "pode_voltar"
            desfechos.append({"id": int(uid("desfecho", conv)) % 10**12, "conversation_id": conv, "deal_id": deal,
                              "desfecho": desfecho, "de_etapa": etapa,
                              "para_etapa": etapa_ganho if desfecho == "fechou" else etapa_perda,
                              "quem": dono, "em": fim})
            if desfecho == "fechou":
                ganhos.append((fim, deal))
    inserir(cur, "tasks", tarefas)
    inserir(cur, "visita_pedidos", pedidos)
    inserir(cur, "reunioes", reunioes)
    inserir(cur, "conversa_desfechos", desfechos)
    # Fechou na conversa = negócio ganho (o banco de verdade faz isso pela etapa de ganho). O gatilho
    # que carimbaria updated_at está desligado aqui, então o carimbo é à mão: sem ele, a extração
    # incremental nunca veria o ganho (é o erro que o teste cursor_no_futuro não pega: o do passado).
    psycopg2.extras.execute_batch(cur, "update public.deals set status = 'won', won_at = %s, stage_id = "
                                  f"{etapa_ganho}, updated_at = %s where id = %s",
                                  [(fim, agora, deal) for fim, deal in ganhos])
    print(f"agenda: {len(pedidos)} pedidos, {len(tarefas)} visitas na Agenda, {len(reunioes)} reuniões, "
          f"{len(desfechos)} desfechos ({len(ganhos)} fechou), {len(codigos)} imóveis")


def mexer_em_antigos(cur, rnd: random.Random, agora: dt.datetime) -> None:
    """Muda negócios e preços antigos, como acontece entre duas extrações."""
    cur.execute("update public.deals set temperature = 'quente', updated_at = %s "
                "where id in (select id from public.deals order by created_at limit 5)", (agora,))
    print(f"negócios esquentados: {cur.rowcount}")
    cur.execute("select coalesce(max(id), 0) from public.mercado_anuncio_precos")
    prox = cur.fetchone()[0] + 1
    cur.execute("select id, preco from public.mercado_anuncios where preco > 0 order by id limit 20")
    novos = [{"id": prox + i, "anuncio_id": a, "visto_em": agora, "preco": int(p * 0.95)}
             for i, (a, p) in enumerate(cur.fetchall())]
    inserir(cur, "mercado_anuncio_precos", novos)
    print(f"quedas de preço novas: {len(novos)}")
    cur.execute("update public.anuncios set preco_venda = (preco_venda * 0.97)::bigint, updated_at = %s "
                "where codigo in ('AP0001', 'AP0002')", (agora,))
    print(f"imóveis da casa com preço novo: {cur.rowcount}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--mais", action="store_true")
    ap.add_argument("--agenda", action="store_true")
    a = ap.parse_args()
    so_local(a.url)
    # A semente fixa repete a primeira carga; o --mais sorteia de novo a cada vez (ids novos).
    rnd = random.Random() if a.mais else random.Random(18122026)
    agora = dt.datetime.now(FUSO)
    with psycopg2.connect(a.url) as con, con.cursor() as cur:
        # Só no banco local: sem gatilhos nem chaves estrangeiras, para semear rápido.
        cur.execute("set session_replication_role = replica")
        if a.agenda:
            agenda(cur, random.Random(20261218), agora)
        elif a.mais:
            # O que chega entre duas extrações é de agora (como o banco de verdade carimba).
            atendimento(cur, 5, rnd, agora - dt.timedelta(hours=1), dias=0.05, carimbo=agora)
            mexer_em_antigos(cur, rnd, agora)
        else:
            mercado(cur)
            atendimento(cur, 40, rnd, agora)
    print("pronto")


if __name__ == "__main__":
    main()
