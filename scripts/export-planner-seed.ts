import { Database } from 'bun:sqlite'
import { resolve } from 'node:path'
import { addYears, brazilMarketDateOf } from '../apps/api/src/common/time/dates'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedLine } from '../apps/api/src/database/seed-file'

const PLANNER_DATABASE_PATH = resolve(import.meta.dir, '../../../planner/apps/api/planner.db')
const TRADED_SINCE = addYears(brazilMarketDateOf(new Date()), -1)

type PlannerClose = { ticker: string; date: string; close: string; financial_volume: string | null }

const planner = new Database(PLANNER_DATABASE_PATH, { readonly: true })
const closes = planner.query<PlannerClose, [string]>(`
  select p.code as ticker, p.date, p.close, p.financial_volume
  from market_prices p
  where p.code in (
    select distinct recent.code
    from market_prices recent
    join market_instruments instrument on instrument.code = recent.code
    where instrument.instrument_class = 'stock' and recent.date >= ?1
  )
  order by p.code, p.date
`)

const lines = [CLOSES_SEED_HEADER]
const tickers = new Set<string>()
let lastDate = ''
for (const row of closes.iterate(TRADED_SINCE)) {
  lines.push(closeSeedLine(row.ticker, row.date, row.close, row.financial_volume))
  tickers.add(row.ticker)
  if (row.date > lastDate) lastDate = row.date
}
planner.close()

const bytes = await Bun.write(CLOSES_SEED_FILE, Bun.gzipSync(`${lines.join('\n')}\n`))
console.log(
  `Seed gerada em ${CLOSES_SEED_FILE}: ${lines.length - 1} fechamentos brutos de ${tickers.size} ações até ${lastDate} (${(bytes / 1_048_576).toFixed(1)} MB)`,
)
