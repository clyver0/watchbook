# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps

RUN npm run build -w @watchbook/shared \
  && npm run build -w @watchbook/server \
  && npm run build -w @watchbook/web

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_URL=file:/data/watchbook.db
ENV DEFAULT_COUNTRY=BR
ENV WEB_DIST_DIR=/app/apps/web/dist

COPY package.json package-lock.json* ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /data

VOLUME ["/data"]
EXPOSE 3000

CMD ["node", "apps/server/dist/index.js"]
