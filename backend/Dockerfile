# syntax=docker/dockerfile:1

FROM python:3.14-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
# Match the host UID in development so files created in the mounted volume
# (e.g. migrations) belong to the developer.
ARG UID=1000
RUN groupadd --gid "$UID" app && useradd --uid "$UID" --gid app --home /app --no-create-home app

# --- Development: dev tools, code mounted as a volume, autoreload ---
FROM base AS dev
COPY requirements.txt requirements-dev.txt ./
RUN pip install -r requirements-dev.txt
USER app
EXPOSE 8000
CMD ["python", "manage.py", "runserver", "0.0.0.0:8000"]

# --- Production: runtime deps only, code baked in, gunicorn ---
FROM base AS prod
COPY requirements.txt ./
RUN pip install -r requirements.txt
COPY --chown=app:app . .
# Named volumes inherit this ownership on first use, so the non-root user can
# populate collected static files and write evidence uploads.
RUN mkdir -p /app/staticfiles /app/media && chown -R app:app /app/staticfiles /app/media
USER app
EXPOSE 8000
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3"]
