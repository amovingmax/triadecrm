#!/bin/zsh
# Liga, desliga e confere o agendamento do pipeline no Mac (launchd, sem custo e sem servidor).
#
#   ./agendar.sh ligar      segunda e quinta às 7h30 (a coleta do Cientista é às 6h)
#   ./agendar.sh desligar
#   ./agendar.sh situacao   se está ligado, e como foi a última rodada
#   ./agendar.sh agora      roda já, pelo launchd (o mesmo ambiente da rodada marcada)
#
# Mac dormindo na hora marcada: roda quando acordar. Mac desligado: a rodada se perde, e a
# próxima avisa que faz tempo. Se a pasta mudar de lugar, rode `ligar` de novo.
set -euo pipefail
cd "$(dirname "$0")"
AQUI=$PWD
ROTULO=local.triade.dados
PLIST=$HOME/Library/LaunchAgents/$ROTULO.plist
DOMINIO=gui/$(id -u)
HORA=7
MINUTO=30
DIAS=(1 4)   # 1 = segunda, 4 = quinta

case ${1:-situacao} in
  ligar)
    mkdir -p "$AQUI/dados/execucoes" "$(dirname "$PLIST")"
    horarios=""
    for d in $DIAS; do
      horarios+="    <dict><key>Weekday</key><integer>$d</integer><key>Hour</key><integer>$HORA</integer><key>Minute</key><integer>$MINUTO</integer></dict>
"
    done
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$ROTULO</string>
  <key>ProgramArguments</key>
  <array><string>/bin/zsh</string><string>$AQUI/agendado.sh</string></array>
  <key>StartCalendarInterval</key>
  <array>
$horarios  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>StandardOutPath</key><string>$AQUI/dados/execucoes/launchd.log</string>
  <key>StandardErrorPath</key><string>$AQUI/dados/execucoes/launchd.log</string>
</dict>
</plist>
PLIST
    plutil -lint "$PLIST" >/dev/null
    launchctl bootout "$DOMINIO/$ROTULO" 2>/dev/null || true
    launchctl bootstrap "$DOMINIO" "$PLIST"
    echo "ligado: segunda e quinta às $HORA:$MINUTO ($PLIST)"
    ;;
  desligar)
    launchctl bootout "$DOMINIO/$ROTULO" 2>/dev/null || true
    rm -f "$PLIST"
    echo "desligado"
    ;;
  agora)
    launchctl kickstart "$DOMINIO/$ROTULO"
    echo "rodando pelo launchd; diário em dados/execucoes/"
    ;;
  situacao)
    if launchctl print "$DOMINIO/$ROTULO" >/dev/null 2>&1; then
      echo "agendamento: ligado (segunda e quinta às $HORA:$MINUTO)"
      launchctl print "$DOMINIO/$ROTULO" | grep -E '^\s*(state|runs|last exit code) =' | sed 's/^\s*/  /'
    else
      echo "agendamento: desligado"
    fi
    [[ -f dados/ultima_execucao.json ]] && { echo "última rodada:"; cat dados/ultima_execucao.json; echo; }
    ;;
  *)
    echo "uso: ./agendar.sh ligar | desligar | situacao | agora" >&2
    exit 2
    ;;
esac
