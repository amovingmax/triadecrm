# Dados do Tríade (engenharia de dados)

O laboratório analítico do Tríade: tira os dados do CRM, organiza num armazém próprio
(DuckDB) e devolve números confiáveis. Começou pela Imova em 18/12/2026. **Só lê** o CRM.

```
CRM (Supabase, esquema analitica) ──E──► bronze   [dlt, incremental]
                                  ──T──► prata → ouro (fatos, dimensões, métricas)   [dbt]
                                  ──L──► relatório (relatorio/mercado.html) e, depois, o CRM
tudo num arquivo só: dados/triade.duckdb (DuckDB, esquemas bronze, prata e ouro)
```

## Rodar

```sh
cd apps/dados
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # uma vez
cp .env.example .env                                                  # e ponha a ANALITICA_URL
./rodar-tudo.sh                                                       # E → T → L
```

Os dados ficam em `dados/` (fora do git): o armazém `dados/triade.duckdb` e o estado do dlt
(até onde cada tabela já foi lida) em `dados/dlt/`. Apagar os dois recomeça do zero.

## Pastas

- `extrair/`: o **E**, com o dlt, gravando no esquema `bronze`.
  - `do_banco.py`: lê as 17 views do esquema `analitica` com o usuário `analitica_leitura`.
    Cada tabela tem a sua regra (`TABELAS`): incremental com `merge` pela chave quando o banco
    carimba a mudança (updated_at por gatilho, created_at, sequência), com uma janela de
    segurança (1 h; 7 dias nas mensagens, que são entregues e lidas depois); cópia inteira
    (`replace`) quando a tabela é pequena ou a data é escrita à mão.
  - `pelo_conector.py`: a reserva enquanto o esquema não está na produção; só o mercado,
    cópia inteira, pelo conector do Tríade (a chave é lida do `~/.claude.json` e nunca impressa).
- `models/staging/`: a camada **prata** (a última extração, tipos certos, sem repetidos).
- `models/ouro/`: a camada **ouro** (`fato_anuncio`, `giro_do_mercado`, `quedas_de_preco`,
  `oferta_por_coleta`).
- `tests/` e os `_*.yml`: os testes de qualidade. Se um falhar, o relatório não sai.
- `relatorio/`: o **L** (gera `relatorio/mercado.html`).

## Testar no banco local

```sh
# no Supabase local (supabase start), com a migração 20261218150000 aplicada:
docker exec -i supabase_db_<projeto> psql -U postgres -c "alter role analitica_leitura password 'so-no-banco-local';"
.venv/bin/python testes/semear_banco_local.py --url postgresql://postgres:postgres@127.0.0.1:<porta>/postgres
./rodar-tudo.sh                                    # 1ª carga: tudo
.venv/bin/python testes/semear_banco_local.py --url ... --mais   # conversas novas, negócios e preços mudados
./rodar-tudo.sh                                    # só o que mudou (e a janela de segurança)
```

O semear recusa qualquer banco que não seja 127.0.0.1/localhost.

## Consultar à mão

```sh
.venv/bin/python -c "import duckdb; print(duckdb.connect('dados/triade.duckdb', read_only=True).sql('select * from ouro.giro_do_mercado limit 20'))"
DBT_PROFILES_DIR=. .venv/bin/dbt docs generate && DBT_PROFILES_DIR=. .venv/bin/dbt docs serve   # mapa de onde vem cada número
```

## Regras

- Nada aqui grava no CRM. A volta de números ao CRM (fase futura) passa por função do banco (ADR-03).
- Nome, telefone e texto de conversa não saem do banco: as views do esquema `analitica` trocam
  pessoa por código antes da extração (LGPD).
- Fuso `America/Fortaleza` em toda data.
