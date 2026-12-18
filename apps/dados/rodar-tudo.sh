#!/bin/zsh
# O pipeline inteiro, em ordem: E (extrair) → T (dbt: transformar e testar) → L (relatório).
# Se um teste do dbt falhar, para antes do relatório: melhor nenhum número do que número errado.
set -euo pipefail
cd "$(dirname "$0")"
export DBT_PROFILES_DIR=.
export PYTHONWARNINGS=ignore

echo "== E: extrair do CRM (só leitura)"
.venv/bin/python extrair/extrair.py

echo "== T: transformar e testar"
.venv/bin/dbt build --quiet

echo "== L: relatório"
.venv/bin/python relatorio/gerar.py
