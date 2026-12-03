# syntax=docker/dockerfile:1
# Multi-stage Dockerfile for @shear/web (Next.js 15 App Router on AWS Lightsail)
FROM node:20-slim AS builder
WORKDIR /app

ARG NEXT_PUBLIC_APP_URL=https://shear.incepture.dev
ARG NEXT_PUBLIC_SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_SOLANA_RPC_URL=$NEXT_PUBLIC_SOLANA_RPC_URL
ENV NEXT_TELEMETRY_DISABLED=1

# Copy root manifests and workspace package.json files
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/cg/package.json ./packages/cg/
COPY packages/db/package.json ./packages/db/
COPY apps/web/package.json ./apps/web/

# --ignore-scripts skips unneeded native USB/Ledger node-gyp builds from wallet-adapter-wallets (FL-017)
RUN --mount=type=cache,target=/root/.npm \
  npm ci --ignore-scripts --prefer-offline --no-audit --no-fund --workspace=@shear/core --workspace=@shear/cg --workspace=@shear/db --workspace=@shear/web --include-workspace-root

# Copy source code for web and its workspace dependencies
COPY packages/core ./packages/core
COPY packages/cg ./packages/cg
COPY packages/db ./packages/db
COPY apps/web ./apps/web

RUN --mount=type=cache,target=/app/apps/web/.next/cache \
  npm run build --workspace=@shear/core \
  && npm run build --workspace=@shear/cg \
  && npm run build --workspace=@shear/db \
  && npm run build --workspace=@shear/web

FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/packages/cg/package.json ./packages/cg/
COPY --from=builder /app/packages/cg/dist ./packages/cg/dist
COPY --from=builder /app/packages/db/package.json ./packages/db/
COPY --from=builder /app/packages/db/dist ./packages/db/dist
COPY --from=builder /app/packages/db/drizzle ./packages/db/drizzle
COPY --from=builder /app/apps/web/package.json ./apps/web/
COPY --from=builder /app/apps/web/next.config.ts ./apps/web/
COPY --from=builder /app/apps/web/public ./apps/web/public
COPY --from=builder /app/apps/web/.next ./apps/web/.next

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/actions.json').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "run", "start", "--workspace=@shear/web"]
