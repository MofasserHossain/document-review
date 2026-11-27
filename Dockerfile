FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl poppler-utils && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@10.14.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/
COPY apps/worker/package.json ./apps/worker/
COPY packages/core/package.json ./packages/core/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @review/core build
RUN pnpm --filter @review/web build
