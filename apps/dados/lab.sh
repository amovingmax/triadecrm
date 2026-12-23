#!/bin/zsh
# O laboratório de dados, um comando para cada ferramenta.
#
#   lab sql      caderno de SQL do DuckDB no navegador (numa foto do armazém)
#   lab terminal o DuckDB aqui no Terminal (numa foto só dele)
#   lab dia      o resumo de hoje no Terminal (ou de outro dia: lab dia 16/12/2026)
#   lab oportunidades   imóveis à venda abaixo do preço normal (ou só de um lugar: lab oportunidades pipa)
#   lab oportunidades painel   as mesmas oportunidades no navegador, com as médias de cada região
#   lab painel   o painel com os números
#   lab mapa     a documentação do dbt: de onde vem cada tabela, colunas e testes
#   lab rodar    o pipeline inteiro agora (extrair, transformar, testar)
#   lab dbt ...  qualquer comando do dbt, já no lugar certo (ex.: lab dbt build -s fato_lead)
#
# sql, terminal, painel e mapa leem uma cópia do armazém: deixar uma delas aberta não trava a
# rodada do dia. O que você cria em `meu` (sql e terminal) fica guardado em dados/meu.duckdb.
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
    foto=$($PY ferramentas/foto.py terminal)   # tira a foto e mostra de quando são os dados
    echo "DuckDB no Terminal. Escreva o SQL e termine com ; (ponto e vírgula)."
    echo "O que é cada coluna: select coluna, o_que_significa from dicionario_das_colunas where tabela = 'leads';"
    echo "Um exemplo pronto de cada tabela: select experimente from comece_por_aqui where tabela = 'leads';"
    echo "Data num filtro: where dia_da_chegada >= dia('08/12/2026')"
    echo "Texto cortado com …? Digite .mode line e rode de novo.  Para voltar às caixinhas: .mode duckbox"
    echo "Para ver a lista abaixo de novo: from comece_por_aqui;   Para sair: .quit"
    # A foto entra só para leitura e o lugar padrão é `meu`: a tabela que você criar fica guardada,
    # com ou sem `meu.` na frente. O caminho de busca deixa escrever ouro.fato_lead como sempre.
    esquemas="triade.facil,triade.ouro,triade.prata,triade.historico,triade.bronze"
    if [[ -n $(lsof -t dados/meu.duckdb 2>/dev/null) ]]; then   # um programa por vez (regra do DuckDB)
      echo "Atenção: meu está aberto no caderno (lab sql), então aqui dá para consultar, não para guardar."
      echo "Para usar meu aqui: feche o caderno (Ctrl+C na janela dele) e abra o terminal de novo."
      guardar=()
      esquemas="memory.main,$esquemas"
    else
      echo "Para guardar um resultado: create table meu.um_nome as select ...   (fica para a próxima vez)"
      guardar=(dados/meu.duckdb)
      esquemas="meu.main,$esquemas"
    fi
    # datas_br.py roda o DuckDB por dentro e mostra as datas como 23/12/2026
    exec $PY ferramentas/datas_br.py $DUCK -cmd "set TimeZone = 'America/Fortaleza'" -cmd "attach '$foto' as triade (read_only)" \
      -cmd "set search_path = '$esquemas'" \
      -cmd "select tabela, o_que_ela_responde from triade.facil.comece_por_aqui" $guardar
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
    elif [[ $2 =~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' ]]; then
      dia="dia('$2')"
      titulo=$2
    else
      echo "Escreva o dia assim: lab dia 16/12/2026"
      exit 1
    fi
    # Foto própria: não mexe na do lab terminal, que pode estar aberta.
    foto=$($PY ferramentas/foto.py dia)   # tira a foto e mostra de quando são os dados
    echo "Resumo de $titulo"
    $DUCK -readonly -cmd "set TimeZone = 'America/Fortaleza'" -cmd "set variable dia = $dia" "$foto" \
      < ferramentas/resumo_do_dia.sql
    ;;
  oportunidades)
    shift
    if [[ "${1:-}" == painel ]]; then
      endereco=http://localhost:8501/oportunidades
      if curl -fs -o /dev/null http://localhost:8501/_stcore/health; then
        echo "O painel já está aberto: $endereco (abrindo no navegador)."
        echo "Para dados mais novos, clique em \"Pegar os dados mais novos\", na barra do lado."
        open $endereco
        exit 0
      fi
      # Espera o painel responder e só então abre o navegador na página certa.
      (for _ in {1..60}; do
        curl -fs -o /dev/null http://localhost:8501/_stcore/health && { open $endereco; break; }
        sleep 0.5
      done) &
      exec $PY ferramentas/painel.py
    fi
    exec $PY ferramentas/oportunidades.py "$@"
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
