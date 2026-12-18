# Dados do Tríade (engenharia de dados)

O laboratório analítico do Tríade: tira os dados do CRM, organiza num armazém próprio
(DuckDB) e devolve números confiáveis. Começou pela Imova em 18/12/2026. **Só lê** o CRM.

```
CRM (Supabase)  ──E──►  bronze (Parquet, cópia crua por dia)
                ──T──►  prata (limpo) → ouro (fatos, dimensões, métricas)   [dbt + DuckDB]
                ──L──►  relatório (relatorio/mercado.html) e, depois, o CRM
```

## Rodar

```sh
cd apps/dados
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # uma vez
./rodar-tudo.sh                                                       # E → T → L
```

Os dados ficam em `dados/` (fora do git): `dados/bronze/` e o banco `dados/triade.duckdb`.

## Pastas

- `extrair/`: o **E**. Hoje lê as tabelas `mercado_*` da Imova pelo conector do Tríade
  (a chave é lida do `~/.claude.json` e nunca impressa). Na etapa 3 passa a ler o esquema
  `analitica` com usuário só de leitura.
- `models/staging/`: a camada **prata** (a última extração, tipos certos, sem repetidos).
- `models/ouro/`: a camada **ouro** (`fato_anuncio`, `giro_do_mercado`, `quedas_de_preco`,
  `oferta_por_coleta`).
- `tests/` e os `_*.yml`: os testes de qualidade. Se um falhar, o relatório não sai.
- `relatorio/`: o **L** (gera `relatorio/mercado.html`).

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
