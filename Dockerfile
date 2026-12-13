# ==============================================================================
# Stage 1: Build the exact «دفترچه مهندسی» React + Vite + Tailwind v4 UI
# ==============================================================================
FROM node:22-alpine AS frontend-builder

WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

COPY frontend/ ./
RUN npm run build

# ==============================================================================
# Stage 2: Production Python 3.12 + Flask + SQLAlchemy + Gunicorn Runtime
# ==============================================================================
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATA_DIR=/app/data \
    FRONTEND_DIST=/app/frontend/dist \
    PORT=5000

WORKDIR /app

# Install Python dependencies
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy Python Flask application source
COPY app.py wsgi.py models.py scraper.py jalali_utils.py security.py backup_service.py ./
COPY tests ./tests

# Copy compiled frontend SPA + bundled part images from Stage 1
COPY --from=frontend-builder /build/frontend/dist ./frontend/dist

# Prepare persistent data directory & non-root user
RUN mkdir -p /app/data/uploads/attachments /app/data/backups \
    && useradd --create-home --shell /bin/bash appuser \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/api/health')" || exit 1

CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--threads", "4", "--timeout", "60", "app:app"]
