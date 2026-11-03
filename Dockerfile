FROM oven/bun:1.3.14 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.3.14
WORKDIR /app
ENV NODE_ENV=production
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY --from=build /app/dist ./dist
COPY src/server ./src/server
COPY src/shared ./src/shared
COPY scripts ./scripts
COPY drizzle ./drizzle
COPY seed ./seed
EXPOSE 8811
CMD ["sh", "-c", "bun src/server/db/migrate.ts && exec bun src/server/index.ts"]
