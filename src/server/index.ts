import { createApp } from './app'
import { startCloseRecorder } from './close-recorder'
import { config } from './config'
import { connectDatabase } from './db/client'
import { createPostgresHistory } from './db/postgres-history'
import { createFakeMarketSource } from './fake-market'
import { createHeatmapService } from './heatmap-service'
import { createLiveMarketSource } from './market'

const history = config.databaseUrl ? createPostgresHistory(connectDatabase(config.databaseUrl).db) : null

const liveSource = createLiveMarketSource({ brapiToken: config.brapiToken })

const heatmap = config.fakeQuotes
  ? createHeatmapService({ source: createFakeMarketSource(), history, isTradingWindow: () => true })
  : createHeatmapService({ source: liveSource, history })

if (history && !config.fakeQuotes) startCloseRecorder({ source: liveSource, writer: history })

const server = Bun.serve({ port: config.port, fetch: createApp({ heatmap, history }).fetch })

const quotesDescription = config.fakeQuotes ? 'simuladas' : `brapi ${config.brapiToken ? 'com token' : 'sem token'}`
const historyDescription = history ? 'histórico no Postgres' : 'sem histórico (DATABASE_URL vazia)'
console.log(`API no ar em ${server.url} (cotações ${quotesDescription}; ${historyDescription})`)
