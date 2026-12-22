#!/bin/zsh
# Liga, desliga e confere o agendamento do pipeline no Mac (launchd, sem custo e sem servidor).
#
#   ./agendar.sh ligar      todo dia às 7h30 e sempre que o Mac liga
#   ./agendar.sh desligar
#   ./agendar.sh situacao   se está ligado, e como foi a última rodada
#   ./agendar.sh agora      roda já, pelo launchd (o mesmo ambiente da rodada marcada)
#
# Uma rodada boa por dia: quem decide se falta é o agendado.sh. Às 7h30 porque a coleta do Cientista
# (segunda e quinta) é às 6h. Mac dormindo às 7h30: roda quando acordar. Mac desligado: roda quando
# ligar (até 22/12/2026 essa rodada se perdia). Se a pasta mudar de lugar, rode `ligar` de novo.
set -euo pipefail
cd "$(dirname "$0")"
AQUI=$PWD
ROTULO=local.triade.dados
PLIST=$HOME/Library/LaunchAgents/$ROTULO.plist
DOMINIO=gui/$(id -u)
HORA=7
MINUTO=30
QUANDO="todo dia às ${HORA}h${MINUTO} e sempre que o Mac liga"

case ${1:-situacao} in
  ligar)
    mkdir -p "$AQUI/dados/execucoes" "$(dirname "$PLIST")"
    cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$ROTULO</string>
  <key>ProgramArguments</key>
  <array><string>/bin/zsh</string><string>$AQUI/agendado.sh</string><string>--se-precisar</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>$HORA</integer><key>Minute</key><integer>$MINUTO</integer></dict>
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
    echo "ligado: $QUANDO ($PLIST)"
    echo "se ainda não rodou hoje, já começou a rodar"
    ;;
  desligar)
    launchctl bootout "$DOMINIO/$ROTULO" 2>/dev/null || true
    rm -f "$PLIST"
    echo "desligado"
    ;;
  agora)
    touch dados/.rodar-ja   # roda mesmo já tendo rodado hoje
    launchctl kickstart "$DOMINIO/$ROTULO" || { rm -f dados/.rodar-ja; exit 1; }
    echo "rodando pelo launchd (leva cerca de 1 minuto); diário em dados/execucoes/"
    ;;
  situacao)
    if launchctl print "$DOMINIO/$ROTULO" >/dev/null 2>&1; then
      echo "agendamento: ligado ($QUANDO)"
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
