# syntax=docker/dockerfile:1.7
# O transcritor próprio do Tríade (Whisper aberto, faster-whisper). Ver servidor.py.
#
# O modelo entra na imagem no build: a máquina não baixa nada ao ligar, e o áudio
# nunca sai dela. Construir a partir desta pasta:
#   docker build -t triade/transcritor:local apps/transcritor
# Trocar o modelo: --build-arg MODELO=small (ou medium, large-v3-turbo...).

FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

FROM base AS modelo
ARG MODELO=large-v3-turbo
RUN python -c "from faster_whisper import download_model; download_model('${MODELO}', output_dir='/modelos/whisper')"

FROM base AS runtime
COPY --from=modelo /modelos /modelos
COPY servidor.py .
RUN useradd --create-home --uid 10001 transcritor
USER transcritor
EXPOSE 8080
# "::" é a rede privada do Fly (IPv6); no computador, TRANSCRITOR_HOST=0.0.0.0.
ENV TRANSCRITOR_HOST="::"
CMD ["sh", "-c", "exec uvicorn servidor:app --host \"$TRANSCRITOR_HOST\" --port 8080 --workers 1"]
