FROM node:20-bookworm-slim

# Install system dependencies: ffmpeg, python3, pip, git, curl, ca-certificates, gh CLI,
# plus the shared libs Remotion's Chrome Headless Shell needs (remotion.dev/docs/miscellaneous/linux-dependencies)
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-pip \
    git \
    curl \
    ca-certificates \
    fontconfig \
    fonts-deva \
    fonts-noto-core \
    fonts-noto-color-emoji \
    libnss3 libdbus-1-3 libatk1.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 libxfixes3 \
    libxcomposite1 libxdamage1 libatk-bridge2.0-0 libpango-1.0-0 libcairo2 libcups2 \
    && mkdir -p -m 755 /etc/apt/keyrings \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg | tee /etc/apt/keyrings/githubcli-archive-keyring.gpg > /dev/null \
    && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" | tee /etc/apt/sources.list.d/github-cli.list > /dev/null \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && pip3 install --no-cache-dir --break-system-packages yt-dlp curl-cffi \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files and install production dependencies
COPY package*.json tsconfig.json ./
RUN npm ci
# Bake Chrome into the image: a runtime download lands in Cloud Run's in-memory filesystem and eats the RAM limit
RUN node -e "import('@remotion/renderer').then(r => r.ensureBrowser())"

# Command Center UI (web/): deps cached separately from its source
COPY web/package*.json ./web/
RUN npm --prefix web ci
COPY web/ ./web/
RUN npm --prefix web run build

# Copy source code, assets, and tests
COPY src/ ./src/
COPY assets/ ./assets/
COPY tests/ ./tests/

# Register Devanagari Hindi fonts in system font directory and rebuild font cache
RUN mkdir -p /usr/share/fonts/truetype/noto && cp -r assets/fonts/* /usr/share/fonts/truetype/noto/ && fc-cache -f

# Compile TypeScript
RUN npm run build

# Cloud Run injects PORT (default 8080)
ENV PORT=8080
EXPOSE 8080

CMD ["node", "dist/src/reelsmith/bot/telegram-bot.js"]
