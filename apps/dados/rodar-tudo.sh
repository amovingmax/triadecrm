#!/bin/zsh
# O pipeline inteiro, em ordem: E (extrair) → T (dbt: transformar e testar) → L (relatório).
# Se um teste do dbt falhar, para antes do relatório: melhor nenhum número do que número errado.
#
# E pelo banco (esquema analitica, incremental) quando há ANALITICA_URL no ambiente ou no .env;
# senão pelo conector do Tríade (só o mercado, cópia inteira).
set -euo pipefail
cd "$(dirname "$0")"
export DBT_PROFILES_DIR=.
export PYTHONWARNINGS=ignore

if [[ -n "${ANALITICA_URL:-}" ]] || grep -q '^ANALITICA_URL=' .env 2>/dev/null; then
  echo "== E: extrair do banco (esquema analitica, só leitura, incremental)"
  .venv/bin/python extrair/do_banco.py
else
  echo "== E: extrair pelo conector (só o mercado)"
  .venv/bin/python extrair/pelo_conector.py
fi

echo "== T: transformar e testar"
.venv/bin/dbt build --quiet

echo "== L: relatório"
.venv/bin/python relatorio/gerar.py
