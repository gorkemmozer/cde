# Üretim imajları (dilim 1.8b). Hedefler: api, worker, migrate, web (Caddy + derlenmiş web).
#   docker compose -f docker-compose.prod.yml build
FROM node:22.23.5-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app

# --- Derleme: tüm workspace, Prisma client üretimi, api/worker/web build ---
FROM base AS build
COPY . .
# İsteğe bağlı: derleme ağı TLS'i yeniden sonlandıran bir kurum vekilinin arkasındaysa CA'sı
#   --secret id=ca,src=/yol/ca.crt (imaja girmez); vekil adresi --build-arg HTTPS_PROXY=…
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    pnpm install --frozen-lockfile
RUN pnpm --filter @cde/api --filter @cde/worker --filter @cde/web build
# Yalnızca çalışma zamanı bağımlılıkları (workspace paketleri dist'e gömülü)
RUN pnpm --filter @cde/api deploy --prod --legacy /out/api \
 && pnpm --filter @cde/worker deploy --prod --legacy /out/worker \
 && cp -r apps/api/dist /out/api/dist \
 && cp -r apps/worker/dist /out/worker/dist

# --- Migration: prisma CLI ve migration'larla tek seferlik iş ---
FROM build AS migrate
CMD ["pnpm", "db:deploy"]

FROM base AS api
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out/api /app
USER node
EXPOSE 3000
CMD ["node", "dist/server.js"]

FROM base AS worker
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out/worker /app
USER node
CMD ["node", "dist/main.js"]

# --- Web: statik dosyalar Caddy'den; yapılandırma çalışma anında /config.js ---
FROM caddy:2.11.9-alpine AS web
COPY --from=build /app/apps/web/dist /srv/web
COPY infra/prod/Caddyfile /etc/caddy/Caddyfile
