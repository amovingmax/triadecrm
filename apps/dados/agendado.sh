#!/bin/zsh
# O que o launchd roda na hora marcada (./agendar.sh ligar): o pipeline inteiro, com diário,
# uma rodada por vez e aviso no Mac quando falha. Rodar à mão também vale: ./agendado.sh
#
# - Diário de cada rodada: dados/execucoes/AAAA-MM-DD_HHMMSS_<processo>.log (ficam as 40 últimas).
# - Situação da última rodada: dados/ultima_execucao.json (ok, etapa, motivo, diário).
# - Aviso: notificação do macOS quando falha, e quando a última rodada boa tem mais de 5 dias
#   (o Mac estava desligado na hora marcada). Rodada boa não avisa: silêncio é sinal de que deu certo.
set -u
cd "$(dirname "$0")"
PASTA=dados/execucoes
mkdir -p "$PASTA"
INICIO=$(date +%Y-%m-%dT%H:%M:%S%z)
DIARIO="$PASTA/$(date +%Y-%m-%d_%H%M%S)_$$.log"
SITUACAO=dados/ultima_execucao.json
BOA=dados/ultima_execucao_boa

avisar() {  # título, mensagem (aspas e barras saem, para não quebrar o AppleScript)
  local titulo=${1//[\"\\]/} mensagem=${2//[\"\\]/}
  /usr/bin/osascript -e "display notification \"$mensagem\" with title \"$titulo\" sound name \"Basso\"" \
    >/dev/null 2>&1 || true
}

# Uma rodada por vez: a trava é uma pasta com o número do processo dentro.
TRAVA=dados/.rodando
if ! mkdir "$TRAVA" 2>/dev/null; then
  if [[ -f $TRAVA/pid ]] && kill -0 "$(<$TRAVA/pid)" 2>/dev/null; then
    echo "já há uma rodada em andamento (processo $(<$TRAVA/pid))"
    exit 0
  fi
  rm -rf "$TRAVA" && mkdir "$TRAVA"   # trava de uma rodada que morreu no meio
fi
echo $$ > "$TRAVA/pid"
trap 'rm -rf "$TRAVA"' EXIT

# Faz tempo que não roda?
if [[ -f $BOA ]]; then
  dias=$(( ( $(date +%s) - $(stat -f %m "$BOA") ) / 86400 ))
  if (( dias > 5 )); then
    avisar "Dados do Tríade" "A última rodada boa foi há $dias dias. Rodando agora."
  fi
fi

./rodar-tudo.sh > "$DIARIO" 2>&1
codigo=$?
FIM=$(date +%Y-%m-%dT%H:%M:%S%z)

etapa=$(grep '^== ' "$DIARIO" | tail -1 | sed 's/^== //')
if (( codigo == 0 )); then
  ok=true; motivo=""
  touch "$BOA"
else
  ok=false
  # O motivo mais útil: o teste ou o modelo que falhou no dbt; senão, a última linha de erro.
  motivo=$(grep -E 'Failure in test|Error in (model|test|snapshot|seed)' "$DIARIO" | head -1 | sed 's/\x1b\[[0-9;]*m//g; s/^[0-9:]* *//')
  # Erro do Python: a linha "Tipo.Do.Erro: mensagem" (a primeira é a causa; a última costuma ser o embrulho).
  [[ -z $motivo ]] && motivo=$(grep -E '^[A-Za-z_][A-Za-z0-9_.]*(Error|Exception): ' "$DIARIO" | head -1 | sed -E 's/^[A-Za-z0-9_.]+: //; s/  +/ /g' | cut -c1-200)
  [[ -z $motivo ]] && motivo="saiu com código $codigo"
  avisar "Dados do Tríade: falhou em ${etapa%%:*}" "$motivo"
fi

.venv/bin/python - "$SITUACAO" "$INICIO" "$FIM" "$ok" "$etapa" "$motivo" "$DIARIO" <<'PY'
import json, sys
arq, inicio, fim, ok, etapa, motivo, diario = sys.argv[1:]
json.dump({"inicio": inicio, "fim": fim, "ok": ok == "true", "etapa": etapa,
           "motivo": motivo or None, "diario": diario}, open(arq, "w"), ensure_ascii=False, indent=2)
PY

ls -1t "$PASTA"/*.log 2>/dev/null | tail -n +41 | xargs rm -f
exit $codigo
