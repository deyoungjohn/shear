# syntax=docker/dockerfile:1
# Multi-stage Dockerfile for @shear/worker (Lightsail / Fly.io / Railway)
FROM node:20-slim AS builder
WORKDIR /app

# Copy root manifests and workspace package.json files
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/cg/package.json ./packages/cg/
COPY packages/db/package.json ./packages/db/
COPY apps/worker/package.json ./apps/worker/

RUN --mount=type=cache,target=/root/.npm \
  npm ci --ignore-scripts --prefer-offline --no-audit --no-fund --workspace=@shear/core --workspace=@shear/cg --workspace=@shear/db --workspace=@shear/worker --include-workspace-root

# Copy source code for worker and its workspace dependencies
COPY packages/core ./packages/core
COPY packages/cg ./packages/cg
COPY packages/db ./packages/db
COPY apps/worker ./apps/worker

RUN npm run build --workspace=@shear/core \
  && npm run build --workspace=@shear/cg \
  && npm run build --workspace=@shear/db \
  && npm run build --workspace=@shear/worker

FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV WORKER_PORT=8080

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/cg/package.json ./packages/cg/
COPY --from=builder /app/packages/cg/dist ./packages/cg/dist
COPY --from=builder /app/packages/db/package.json ./packages/db/
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/apps/worker/package.json ./apps/worker/
COPY --from=builder /app/apps/worker/dist ./apps/worker/dist

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/worker/dist/index.js"]
