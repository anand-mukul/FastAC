# ==============================================================================
# FastAC Backend — Production Dockerfile
# Multi-stage lightweight Python container with non-root security user.
# ==============================================================================

FROM python:3.11-slim AS builder

WORKDIR /build

# Install build dependencies including PostgreSQL client headers
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libffi-dev \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

# Final Runtime Image
FROM python:3.11-slim AS runner

WORKDIR /app

# Install runtime PostgreSQL client library
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Create unprivileged system user
RUN groupadd -g 10001 fastac && \
    useradd -u 10001 -g fastac -s /bin/bash -m fastac

# Copy python dependencies from builder
COPY --from=builder /root/.local /home/fastac/.local
ENV PATH=/home/fastac/.local/bin:$PATH
ENV PYTHONPATH=/app

# Copy application source code and migrations
COPY --chown=fastac:fastac app/ /app/app/
COPY --chown=fastac:fastac alembic/ /app/alembic/
COPY --chown=fastac:fastac alembic.ini /app/alembic.ini

# Create persistent data directory for SQLite / local caches
RUN mkdir -p /app/data && chown -R fastac:fastac /app/data

USER fastac

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/health')" || exit 1

CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WEB_CONCURRENCY:-1} --proxy-headers --forwarded-allow-ips '*'"]

