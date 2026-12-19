FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

RUN pip3 install --no-cache-dir --break-system-packages ortools

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scheduler ./scheduler

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    DB_PATH=/data/vilaiyattu.db \
    BACKUP_DIR=/data/backups \
    PYTHON_BIN=python3

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "--experimental-strip-types", "src/server/index.ts"]
