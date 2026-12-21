#!/bin/zsh
# O laboratório de dados, um comando para cada ferramenta.
#
#   lab sql      caderno de SQL do DuckDB no navegador (numa foto do armazém)
#   lab terminal o DuckDB aqui no Terminal (numa foto só dele)
#   lab dia      o resumo de hoje no Terminal (ou de outro dia: lab dia 2026-12-16)
#   lab painel   o painel com os números
#   lab mapa     a documentação do dbt: de onde vem cada tabela, colunas e testes
#   lab rodar    o pipeline inteiro agora (extrair, transformar, testar)
#   lab dbt ...  qualquer comando do dbt, já no lugar certo (ex.: lab dbt build -s fato_lead)
#
# sql, terminal, painel e mapa leem uma cópia do armazém: deixar uma delas aberta não trava a rodada
# marcada de segunda e quinta.
set -euo pipefail
cd "$(dirname "$0")"
export DBT_PROFILES_DIR=.
export PYTHONWARNINGS=ignore
PY=.venv/bin/python

# Já aberta? O DuckDB não abre o mesmo arquivo duas vezes, e tirar a foto de novo por cima de
# uma ferramenta aberta estragaria o que ela está lendo. Então avisa, mostra onde está e para.
ja_aberta_na_porta() {  # $1 nome da ferramenta, $2 porta, $3 subcomando do lab
  local pid
  pid=$(lsof -t -nP -iTCP:$2 -sTCP:LISTEN 2>/dev/null | head -1 || true)
  [[ -z $pid ]] && return 1
  echo "$1 já está aberto em http://localhost:$2 (abrindo no navegador)."
  echo "Para fechar e abrir de novo com os dados mais novos: kill $pid  e depois  lab $3"
  open "http://localhost:$2"
  return 0
}

case "${1:-}" in
  sql)
    ja_aberta_na_porta "O caderno de SQL" 4213 sql && exit 0
    exec $PY ferramentas/caderno.py
    ;;
  terminal)
    pid=$(lsof -t dados/terminal/triade.duckdb 2>/dev/null | head -1 || true)
    if [[ -n $pid ]]; then
      onde=$(ps -o tty= -p $pid | tr -d ' ')
      echo "O DuckDB já está aberto em outra janela ou aba do Terminal ($onde): volte para ela,"
      echo "é a que tem D no começo da linha."
      echo "Para fechar: .quit naquela janela, ou daqui mesmo: kill $pid  e depois  lab terminal"
      exit 0
    fi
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
  dia)
    DUCK=$HOME/.duckdb/cli/1.4.5/duckdb
    if [[ ! -x $DUCK ]]; then
      echo "Falta o DuckDB de terminal. Instale (vai para ~/.duckdb, sem senha):"
      echo "  curl -fsSL https://install.duckdb.org | DUCKDB_VERSION=1.4.5 sh"
      exit 1
    fi
    if [[ -z ${2:-} ]]; then
      dia="today()"
      titulo="hoje, $(date +%d/%m/%Y)"
    elif [[ $2 =~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' ]]; then
      dia="date '$2'"
      titulo="${2[9,10]}/${2[6,7]}/${2[1,4]}"
    else
      echo "Escreva o dia como ano-mês-dia, por exemplo: lab dia 2026-12-16"
      exit 1
    fi
    # Foto própria: não mexe na do lab terminal, que pode estar aberta.
    foto=$($PY ferramentas/foto.py dia)
    ate=$($PY -c 'import json; print(json.load(open("dados/ultima_execucao.json"))["fim"][:16].replace("T", " às "))' 2>/dev/null || echo "?")
    echo "Resumo de $titulo  (dados até a última atualização: $ate; para atualizar: lab rodar)"
    $DUCK -readonly -cmd "set TimeZone = 'America/Fortaleza'" -cmd "set variable dia = $dia" "$foto" \
      < ferramentas/resumo_do_dia.sql
    ;;
  painel)
    ja_aberta_na_porta "O painel" 8501 painel && exit 0
    exec $PY ferramentas/painel.py
    ;;
  mapa)
    ja_aberta_na_porta "O mapa" 8580 mapa && exit 0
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
    sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
