# Transcritor próprio do Tríade

O áudio que o cliente manda pelo WhatsApp vira texto aqui, numa máquina nossa, com o
Whisper aberto ([faster-whisper](https://github.com/SYSTRAN/faster-whisper), modelo
`large-v3-turbo`, int8, no processador). A API da Anthropic não recebe áudio, e a voz do
cliente não vai para outra empresa: só o texto segue para a IA.

- `servidor.py`: a rota `POST /v1/audio/transcriptions` (formato da OpenAI, `verbose_json`)
  e `GET /saude`. Cada pedido precisa de `Authorization: Bearer $TRANSCRITOR_CHAVE`.
- Quem chama: `apps/workers/src/ia/asr.ts` (provedor `proprio`), com `TRANSCRITOR_URL`.
- Na nuvem: `infra/nuvem/fly.imova-transcritor.toml` (só rede privada, liga sob demanda).

## No computador

```sh
docker build -t triade/transcritor:local apps/transcritor
docker run --rm -p 18082:8080 -e TRANSCRITOR_CHAVE=teste -e TRANSCRITOR_HOST=0.0.0.0 triade/transcritor:local
curl -H "Authorization: Bearer teste" -F file=@audio.ogg -F language=pt \
  http://127.0.0.1:18082/v1/audio/transcriptions
```

Medido em 17/12/2026 (2 processadores do Mac M4): 9 s de áudio em 6,8 s; 14 s em 7,2 s.
O modelo `small` é 3 vezes mais rápido, mas errou frases inteiras no mesmo áudio.
