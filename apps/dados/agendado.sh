#!/bin/zsh
# O que o launchd roda na hora marcada (./agendar.sh ligar): o pipeline inteiro, com diário,
# uma rodada por vez e aviso no Mac quando falha. Rodar à mão também vale: ./agendado.sh
#
# - Diário de cada rodada: dados/execucoes/AAAA-MM-DD_HHMMSS_<processo>.log (ficam as 40 últimas).
# - Situação da última rodada: dados/ultima_execucao.json (ok, etapa, motivo, diário).
# - Aviso: janela no meio da tela quando falha, e quando volta a rodar depois de mais de 5 dias
#   sem rodada boa (o Mac estava desligado na hora marcada). Rodada boa não avisa: silêncio é sinal de que deu certo.
set -u
cd "$(dirname "$0")"
PASTA=dados/execucoes
mkdir -p "$PASTA"
INICIO=$(date +%Y-%m-%dT%H:%M:%S%z)
DIARIO="$PASTA/$(date +%Y-%m-%d_%H%M%S)_$$.log"
SITUACAO=dados/ultima_execucao.json
BOA=dados/ultima_execucao_boa

avisar() {  # título, mensagem, [diário]
  # Janela no meio da tela (não depende da permissão de notificação, que o macOS não dava ao
  # Editor de Scripts). Fica aberta até alguém fechar, ou some em 12 h. A rodada espera a janela:
  # o launchd mata o que sobra quando a rodada acaba, então ela não pode ir para o fundo.
  # Por isso o aviso vem só no fim, depois de gravar a situação e soltar a trava.
  # "Abrir o diário" mostra o registro completo no TextEdit.
  echo "$(date '+%d/%m %H:%M:%S') janela aberta: $1 · $2" >> "$PASTA/aviso.log"
  /usr/bin/osascript - "$1" "$2" "${3:-}" >>"$PASTA/aviso.log" 2>&1 <<'APPLESCRIPT' || true
on run argv
  set titulo to item 1 of argv
  set mensagem to item 2 of argv
  set diario to item 3 of argv
  if diario is "" then
    set r to display alert titulo message mensagem as critical buttons {"OK"} default button "OK" giving up after 43200
  else
    set r to display alert titulo message mensagem as critical buttons {"Abrir o diário", "OK"} default button "OK" giving up after 43200
    if button returned of r is "Abrir o diário" then do shell script "open -a TextEdit " & quoted form of diario
  end if
  if gave up of r then return (do shell script "date '+%d/%m %H:%M:%S'") & " janela sumiu sozinha (ninguém fechou em 12 h)"
  return (do shell script "date '+%d/%m %H:%M:%S'") & " janela fechada em: " & button returned of r
end run
APPLESCRIPT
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

# Faz tempo que não roda? (avisa no fim, junto com o resultado)
dias_sem_rodar=0
[[ -f $BOA ]] && dias_sem_rodar=$(( ( $(date +%s) - $(stat -f %m "$BOA") ) / 86400 ))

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
fi

.venv/bin/python - "$SITUACAO" "$INICIO" "$FIM" "$ok" "$etapa" "$motivo" "$DIARIO" <<'PY'
import json, sys
arq, inicio, fim, ok, etapa, motivo, diario = sys.argv[1:]
json.dump({"inicio": inicio, "fim": fim, "ok": ok == "true", "etapa": etapa,
           "motivo": motivo or None, "diario": diario}, open(arq, "w"), ensure_ascii=False, indent=2)
PY

ls -1t "$PASTA"/2*.log 2>/dev/null | tail -n +41 | xargs rm -f

# O aviso por último, já sem a trava.
rm -rf "$TRAVA"
if [[ $ok == false ]]; then
  avisar "Dados do Tríade: falhou em ${etapa%%:*}" "$motivo" "$PWD/$DIARIO"
elif (( dias_sem_rodar > 5 )); then
  avisar "Dados do Tríade" "Rodou de novo depois de $dias_sem_rodar dias sem rodada boa (o Mac estava desligado na hora marcada?). Os números estão em dia."
fi
exit $codigo
