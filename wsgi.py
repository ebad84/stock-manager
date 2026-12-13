"""Production WSGI entry point (works with Gunicorn on Linux/macOS and Waitress on Windows)."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# Load .env from project root if present before importing app
load_dotenv(Path(__file__).resolve().parent / ".env")

from app import create_app  # noqa: E402

app = create_app()

if __name__ == "__main__":
    from waitress import serve

    host = os.environ.get("FLASK_HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "5000"))
    print(f"Starting Stock Manager (Waitress) on http://{host}:{port}")
    serve(app, host=host, port=port, threads=6)
