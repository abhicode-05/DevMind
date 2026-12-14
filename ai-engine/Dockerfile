FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY ai-engine/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --system --uid 10001 devmind
COPY ai-engine/app app
RUN chmod 644 app/*.py
USER devmind
EXPOSE 8000
CMD ["sh", "-c", "exec python -m uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --timeout-graceful-shutdown 105 --no-access-log"]

FROM runtime AS development
USER root
COPY ai-engine/requirements-dev.txt .
RUN pip install --no-cache-dir -r requirements-dev.txt
COPY ai-engine/tests tests
COPY ai-engine/ruff.toml .
RUN chmod 644 tests/*.py
USER devmind

FROM runtime AS production
