"""
O transcritor próprio do Tríade (17/12/2026, Imova).

A API da Anthropic não recebe áudio. Em vez de mandar a voz do cliente a outra empresa
(Groq, OpenAI), o áudio vira texto aqui, numa máquina nossa, com o Whisper aberto
(faster-whisper). Só o texto segue para a IA, pelo caminho de sempre.

Responde no formato da rota de transcrição da OpenAI (`verbose_json`), o mesmo que a
Groq devolvia: assim o `apps/workers/src/ia/asr.ts` lê as duas respostas do mesmo jeito.

    POST /v1/audio/transcriptions   (multipart: file, language, prompt)
    GET  /saude

Segurança: a máquina não tem endereço público (só a rede privada do Fly) e ainda assim
cada pedido precisa da chave `TRANSCRITOR_CHAVE` no cabeçalho `Authorization: Bearer`.
Nada é gravado em disco além do arquivo temporário do pedido, apagado no fim.
"""

from __future__ import annotations

import hmac
import logging
import os
import tempfile
import threading
import time

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from faster_whisper import WhisperModel

MODELO = os.environ.get("TRANSCRITOR_MODELO", "/modelos/whisper")
CHAVE = os.environ.get("TRANSCRITOR_CHAVE", "")
THREADS = int(os.environ.get("TRANSCRITOR_THREADS", str(os.cpu_count() or 2)))
FEIXE = int(os.environ.get("TRANSCRITOR_FEIXE", "5"))
MAX_BYTES = int(os.environ.get("TRANSCRITOR_MAX_BYTES", str(25 * 1024 * 1024)))
MAX_SEGUNDOS = int(os.environ.get("TRANSCRITOR_MAX_SEGUNDOS", "600"))

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("transcritor")

if not CHAVE:
    # Sem chave, ninguém fala com ele: melhor não subir do que subir aberto.
    raise SystemExit("TRANSCRITOR_CHAVE ausente: o transcritor não sobe sem chave")

inicio = time.monotonic()
modelo = WhisperModel(MODELO, device="cpu", compute_type="int8", cpu_threads=THREADS)
log.info("modelo carregado em %.1fs (%s, %d threads)", time.monotonic() - inicio, MODELO, THREADS)

# Um áudio por vez: a máquina é pequena e dois ao mesmo tempo só ficam os dois lentos.
um_por_vez = threading.Lock()

app = FastAPI(title="Transcritor do Tríade", docs_url=None, redoc_url=None, openapi_url=None)


def conferir_chave(authorization: str | None) -> None:
    esperado = f"Bearer {CHAVE}"
    if authorization is None or not hmac.compare_digest(authorization, esperado):
        raise HTTPException(status_code=401, detail="chave errada ou ausente")


@app.get("/saude")
def saude() -> dict:
    return {"ok": True}


@app.post("/v1/audio/transcriptions")
def transcrever(
    file: UploadFile = File(...),
    language: str = Form("pt"),
    prompt: str | None = Form(None),
    authorization: str | None = Header(None),
) -> dict:
    conferir_chave(authorization)
    sufixo = os.path.splitext(file.filename or "")[1][:10] or ".ogg"
    with tempfile.NamedTemporaryFile(suffix=sufixo) as tmp:
        total = 0
        while bloco := file.file.read(1024 * 1024):
            total += len(bloco)
            if total > MAX_BYTES:
                raise HTTPException(status_code=413, detail="áudio grande demais")
            tmp.write(bloco)
        tmp.flush()
        if total == 0:
            raise HTTPException(status_code=400, detail="arquivo vazio")

        with um_por_vez:
            comeco = time.monotonic()
            try:
                segmentos, info = modelo.transcribe(
                    tmp.name,
                    language=(language or "pt")[:5],
                    initial_prompt=(prompt or None) and prompt[:400],
                    beam_size=FEIXE,
                    vad_filter=True,
                    condition_on_previous_text=False,
                )
                if info.duration > MAX_SEGUNDOS:
                    raise HTTPException(status_code=413, detail="áudio longo demais")
                lista = [
                    {
                        "id": i,
                        "start": round(s.start, 2),
                        "end": round(s.end, 2),
                        "text": s.text,
                        "avg_logprob": s.avg_logprob,
                        "no_speech_prob": s.no_speech_prob,
                    }
                    for i, s in enumerate(segmentos)
                ]
            except HTTPException:
                raise
            except Exception as erro:  # arquivo corrompido ou formato que o PyAV não abre
                log.warning("não deu para transcrever: %s", erro)
                raise HTTPException(status_code=400, detail="não deu para abrir o áudio") from erro
            gasto = time.monotonic() - comeco

    texto = " ".join(s["text"].strip() for s in lista).strip()
    # Só números no registro: o texto do cliente não vai para o log.
    log.info("áudio de %.1fs transcrito em %.1fs (%d trechos)", info.duration, gasto, len(lista))
    return {
        "task": "transcribe",
        "language": info.language,
        "duration": info.duration,
        "text": texto,
        "segments": lista,
    }
