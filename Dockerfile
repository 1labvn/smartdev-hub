FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    git curl && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN mkdir -p /app/logs /data/workspace /data/deploys /data/config

EXPOSE 8420

ENV PYTHONUNBUFFERED=1

CMD ["python", "main.py"]
