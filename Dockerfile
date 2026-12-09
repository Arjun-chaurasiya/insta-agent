FROM node:20-bookworm-slim

# Install system dependencies: ffmpeg, python3, pip, git, curl, ca-certificates
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    git \
    curl \
    ca-certificates \
    && pip3 install --no-cache-dir --break-system-packages yt-dlp \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files and install production dependencies
COPY package*.json tsconfig.json ./
RUN npm ci

# Copy source code, assets, and tests
COPY src/ ./src/
COPY assets/ ./assets/
COPY tests/ ./tests/

# Compile TypeScript
RUN npm run build

# Cloud Run injects PORT (default 8080)
ENV PORT=8080
EXPOSE 8080

CMD ["node", "dist/src/viralx/bot/telegram-bot.js"]
