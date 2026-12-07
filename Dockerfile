FROM oven/bun:1.3.14 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN bun install --frozen-lockfile
COPY packages ./packages
COPY apps ./apps
COPY drizzle ./drizzle
ARG SOURCE_COMMIT=""
ARG GIT_SHA=""
ENV SOURCE_COMMIT=$SOURCE_COMMIT
ENV GIT_SHA=$GIT_SHA
RUN bun run build && node -e "const fs=require('node:fs');const sha=(process.env.SOURCE_COMMIT||process.env.GIT_SHA||'').trim().slice(0,7)||null;fs.writeFileSync('apps/api/dist/build-meta.json',JSON.stringify({commit:sha,builtAt:new Date().toISOString()}));"

FROM oven/bun:1.3.14-alpine AS prod-deps
WORKDIR /app
COPY package.json bun.lock ./
COPY packages/contracts/package.json ./packages/contracts/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN bun install --frozen-lockfile --production

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY seed ./seed
USER node
EXPOSE 8811
HEALTHCHECK --interval=15s --timeout=5s --start-period=180s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8811) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["sh", "-c", "node apps/api/dist/database/migrate.js && node apps/api/dist/database/seed.js --if-empty && exec node apps/api/dist/main.js"]
