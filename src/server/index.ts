import { createAnalytics, disabledAnalytics } from './analytics/analytics'
import { createClickHouse } from './analytics/clickhouse'
import { bundledMigrations, migrateAnalytics } from './analytics/migrate'
import { upstreamEventRow } from './analytics/upstream'
import { API_DOCS_PATH } from './api-docs'
import { createApp } from './app'
import { startCloseRecorder } from './close-recorder'
import { config } from './config'
import { connectDatabase } from './db/client'
import { createPostgresHistory } from './db/postgres-history'
import { createPostgresUsCloses } from './db/postgres-us-closes'
import { createPostgresVisitorLog } from './db/postgres-visitors'
import { createFakeMarketSource } from './fake-market'
import { createHeatmapService } from './heatmap-service'
import { messageOf } from './http'
import { createLiveMarketSource } from './market'
import { createMarkets } from './markets'
import { createTradingViewMarket } from './tradingview-market'

const database = config.databaseUrl ? connectDatabase(config.databaseUrl) : null
const history = database ? createPostgresHistory(database.db) : null
const visitors = database ? createPostgresVisitorLog(database.db) : null
const clickhouse = config.clickhouse ? createClickHouse(config.clickhouse) : null
const analytics = clickhouse ? createAnalytics(clickhouse) : disabledAnalytics

if (clickhouse) {
  bundledMigrations()
    .then((migrations) => migrateAnalytics(clickhouse, migrations))
    .then((applied) => applied.length > 0 && console.log(`Analytics: migrations aplicadas ${applied.join(', ')}`))
    .catch((error: unknown) => console.error(`Analytics: migrations falharam (${messageOf(error)})`))
}

const liveSource = createLiveMarketSource({ brapiToken: config.brapiToken })

const heatmap = config.fakeQuotes
  ? createHeatmapService({ source: createFakeMarketSource(), history, isTradingWindow: () => true })
  : createHeatmapService({ source: liveSource, history })

if (history && !config.fakeQuotes) startCloseRecorder({ source: liveSource, writer: history })

const tradingView = createTradingViewMarket({
  closes: database ? createPostgresUsCloses(database.db) : undefined,
  onUpstream: (report) => analytics.recordEvents([upstreamEventRow(report, new Date())]),
})

const app = createApp({
  markets: createMarkets({ b3: heatmap, b3History: history, tradingView }),
  visitors,
  discord: config.discord ? { credentials: config.discord } : null,
  analytics,
  trustedProxyHops: config.trustedProxyHops,
  apiDocs: config.apiDocs,
})

process.on('SIGTERM', () => {
  analytics.stop().finally(() => process.exit(0))
})

const server = Bun.serve({ port: config.port, fetch: app.fetch })

const quotesDescription = config.fakeQuotes ? 'simuladas' : `brapi ${config.brapiToken ? 'com token' : 'sem token'}`
const historyDescription = history ? 'histórico no Postgres' : 'sem histórico (DATABASE_URL vazia)'
const discordDescription = config.discord ? 'login com Discord ativo' : 'login com Discord desligado'
const analyticsDescription = clickhouse ? 'analytics no ClickHouse' : 'analytics desligado'
const docsDescription = config.apiDocs ? `Swagger em ${new URL(API_DOCS_PATH, server.url)}` : 'Swagger desligado'
console.log(`API no ar em ${server.url} (cotações ${quotesDescription}; ${historyDescription}; ${discordDescription}; ${analyticsDescription}; ${docsDescription})`)
