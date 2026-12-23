# Multi-stage production container for Betterway OS v5 (Fastify 5 + Vite 7 + React 19).
# Live: Google Cloud Run behind Cloudflare (docs/DEPLOY-CLOUDRUN.md). The same image also runs on the two prepared AWS
# setups: Stack A (Lightsail / EC2 + Cloudflare Tunnel) and Stack B (ECS Fargate, me-central-1).

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-bookworm-slim AS runner
WORKDIR /app

# Chromium renders corporate PDFs; Noto/Liberation fonts cover Arabic & Latin; Poppler extracts PDF pages/text.
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-noto-core \
    fonts-noto-ui-core \
    fonts-liberation \
    poppler-utils \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    HOST=0.0.0.0 \
    PG_SCHEMA=betterway \
    BW_GITHUB_REPO=propertiesswk-tech/Betterway-OperatingSystem \
    CHROME_PATH=/usr/bin/chromium \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

COPY package.json package-lock.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
COPY scripts/start-server.mjs ./scripts/start-server.mjs

RUN mkdir -p /data && chown -R node:node /data /app

USER node
VOLUME /data
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

CMD ["node", "scripts/start-server.mjs"]
