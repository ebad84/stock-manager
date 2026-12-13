# ==============================================================================
# Pure Python 3.12 + Flask + SQLAlchemy + Gunicorn Runtime
# Uses pre-built frontend/dist (no Node.js required during Docker build or runtime)
# ==============================================================================
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATA_DIR=/app/data \
    FRONTEND_DIST=/app/frontend/dist \
    PORT=5000

WORKDIR /app

# Install Python dependencies
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy Python Flask application source & pre-built «دفترچه مهندسی» UI
COPY app.py wsgi.py models.py scraper.py jalali_utils.py security.py backup_service.py ./
COPY tests ./tests
COPY frontend/dist ./frontend/dist

# Prepare persistent data directory & non-root user
RUN mkdir -p /app/data/uploads/attachments /app/data/backups \
    && useradd --create-home --shell /bin/bash appuser \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/api/health')" || exit 1

CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--threads", "4", "--timeout", "60", "wsgi:app"]
