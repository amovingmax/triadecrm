"""Enche o banco LOCAL do Supabase com dados para testar a extração (nunca a produção).

- Mercado: lê os anúncios públicos de terceiros da Imova pelo conector do Tríade (só leitura) e
  copia para as tabelas `mercado_*` do banco local.
- Atendimento: inventa conversas, mensagens, chegadas e negócios (nada real).

Com `--mais`, acrescenta um lote novo e mexe em linhas antigas, para provar que a extração
incremental traz só o que mudou.

    .venv/bin/python testes/semear_banco_local.py --url postgresql://postgres:postgres@127.0.0.1:58622/postgres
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--mais", action="store_true")
    a = ap.parse_args()
    so_local(a.url)
    # A semente fixa repete a primeira carga; o --mais sorteia de novo a cada vez (ids novos).
    rnd = random.Random() if a.mais else random.Random(18122026)
    agora = dt.datetime.now(FUSO)
    with psycopg2.connect(a.url) as con, con.cursor() as cur:
        # Só no banco local: sem gatilhos nem chaves estrangeiras, para semear rápido.
        cur.execute("set session_replication_role = replica")
        if a.mais:
            # O que chega entre duas extrações é de agora (como o banco de verdade carimba).
            atendimento(cur, 5, rnd, agora - dt.timedelta(hours=1), dias=0.05, carimbo=agora)
            mexer_em_antigos(cur, rnd, agora)
        else:
            mercado(cur)
            atendimento(cur, 40, rnd, agora)
    print("pronto")


if __name__ == "__main__":
    main()
