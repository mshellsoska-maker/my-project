# Сборка из корня репозитория: docker build -f backend/Dockerfile .
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv/backend
COPY backend/requirements.txt .
RUN pip install -r requirements.txt
COPY shared /srv/shared
COPY backend/app ./app
COPY backend/bot ./bot
RUN useradd --create-home --uid 10001 app && mkdir -p /srv/media && chown app /srv/media
USER app
ENV MEDIA_DIR=/srv/media CATALOG_PATH=/srv/shared/catalog.json
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
