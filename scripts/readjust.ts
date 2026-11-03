import { config } from '../src/server/config'
import { connectDatabase, requireDatabaseUrl } from '../src/server/db/client'
import { readjustShareHistory } from '../src/server/db/readjust'
import { replaceB3ShareEvents } from '../src/server/db/share-events'

const { db, close } = connectDatabase(requireDatabaseUrl(config.databaseUrl))
try {
  console.log(`Eventos da B3 carregados: ${await replaceB3ShareEvents(db)}`)
  const summary = await readjustShareHistory(db)
  console.log(`Histórico reajustado: ${summary.changed} de ${summary.tickers} ações mudaram, ${summary.adjustments} ajustes no total`)
} finally {
  await close()
}
