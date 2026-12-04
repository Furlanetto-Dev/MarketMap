import { parseEnv } from '@/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '@/database/database.client'
import { replaceB3ShareEvents } from '@/database/share-events'
import { readjustShareHistory } from '@/modules/markets/b3/b3-readjust'

async function main(): Promise<void> {
  const env = parseEnv(process.env)
  const { db, close } = connectDatabase(requireDatabaseUrl(env.databaseUrl))
  try {
    console.log(`Eventos da B3 carregados: ${await replaceB3ShareEvents(db)}`)
    const summary = await readjustShareHistory(db)
    console.log(`Histórico reajustado: ${summary.changed} de ${summary.tickers} ações mudaram, ${summary.adjustments} ajustes no total`)
  } finally {
    await close()
  }
}

void main()
