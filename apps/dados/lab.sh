#!/bin/zsh
# O laboratório de dados, um comando para cada ferramenta.
#
#   ./lab.sh sql      caderno de SQL do DuckDB no navegador (numa foto do armazém)
#   ./lab.sh terminal o DuckDB aqui no Terminal (numa foto só dele)
#   ./lab.sh painel   o painel com os números
#   ./lab.sh mapa     a documentação do dbt: de onde vem cada tabela, colunas e testes
#   ./lab.sh rodar    o pipeline inteiro agora (extrair, transformar, testar)
#   ./lab.sh dbt ...  qualquer comando do dbt, já no lugar certo (ex.: ./lab.sh dbt build -s fato_lead)
#
# sql, terminal, painel e mapa leem uma cópia do armazém: deixar uma delas aberta não trava a rodada
# marcada de segunda e quinta.
set -euo pipefail
cd "$(dirname "$0")"
export DBT_PROFILES_DIR=.
export PYTHONWARNINGS=ignore
PY=.venv/bin/python

case "${1:-}" in
  sql)
    exec $PY ferramentas/caderno.py
    ;;
  terminal)
    DUCK=$HOME/.duckdb/cli/1.4.5/duckdb   # a mesma versão do pipeline (requirements.txt)
    if [[ ! -x $DUCK ]]; then
      echo "Falta o DuckDB de terminal. Instale (vai para ~/.duckdb, sem senha):"
      echo "  curl -fsSL https://install.duckdb.org | DUCKDB_VERSION=1.4.5 sh"
      exit 1
    fi
    foto=$($PY ferramentas/foto.py terminal)
    echo "DuckDB no Terminal. Escreva o SQL e termine com ; (ponto e vírgula)."
    echo "Comandos: .tables (lista as tabelas) · .help · .quit (sai)"
    exec $DUCK -cmd "set TimeZone = 'America/Fortaleza'" "$foto"
    ;;
  painel)
    exec $PY ferramentas/painel.py
    ;;
  mapa)
    foto=$($PY ferramentas/foto.py mapa)
    export DADOS_ARMAZEM=$foto
    echo "== montando o mapa (dbt docs generate)"
    # Pasta própria: o resultado da rodada (dados/dbt/target) fica intacto para a página Saúde.
    .venv/bin/dbt docs generate --quiet --target-path dados/mapa/target
    echo "Mapa em http://localhost:8580  (o ícone azul no canto de baixo abre o desenho das ligações). Ctrl+C fecha."
    exec .venv/bin/dbt docs serve --port 8580 --target-path dados/mapa/target
    ;;
  rodar)
    exec ./agendar.sh agora
    ;;
  dbt)
    shift
    exec .venv/bin/dbt "$@"
    ;;
  *)
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
