import { createApp } from './app'
import { startCloseRecorder } from './close-recorder'
import { config } from './config'
import { connectDatabase } from './db/client'
import { createPostgresHistory } from './db/postgres-history'
import { createPostgresVisitorLog } from './db/postgres-visitors'
import { createFakeMarketSource } from './fake-market'
import { createHeatmapService } from './heatmap-service'
import { createLiveMarketSource } from './market'

const database = config.databaseUrl ? connectDatabase(config.databaseUrl) : null
const history = database ? createPostgresHistory(database.db) : null
const visitors = database ? createPostgresVisitorLog(database.db) : null

const liveSource = createLiveMarketSource({ brapiToken: config.brapiToken })

const heatmap = config.fakeQuotes
  ? createHeatmapService({ source: createFakeMarketSource(), history, isTradingWindow: () => true })
  : createHeatmapService({ source: liveSource, history })

if (history && !config.fakeQuotes) startCloseRecorder({ source: liveSource, writer: history })

const app = createApp({
  heatmap,
  history,
  visitors,
  discord: config.discord ? { credentials: config.discord } : null,
  trustedProxyHops: config.trustedProxyHops,
})

const server = Bun.serve({ port: config.port, fetch: app.fetch })

const quotesDescription = config.fakeQuotes ? 'simuladas' : `brapi ${config.brapiToken ? 'com token' : 'sem token'}`
const historyDescription = history ? 'histórico no Postgres' : 'sem histórico (DATABASE_URL vazia)'
const discordDescription = config.discord ? 'login com Discord ativo' : 'login com Discord desligado'
console.log(`API no ar em ${server.url} (cotações ${quotesDescription}; ${historyDescription}; ${discordDescription})`)
