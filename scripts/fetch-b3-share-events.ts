import { fetchB3ShareEvents, issuerOfTicker } from '../src/server/b3-share-events'
import type { TickerShareEvent } from '../src/server/b3-share-events'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, SHARE_EVENTS_SEED_FILE, SHARE_EVENTS_SEED_HEADER, seedRows, shareEventSeedLine, closeSeedRowOf } from '../src/server/db/seed-file'
import { defaultFetcher, messageOf } from '../src/server/http'

const PAUSE_BETWEEN_REQUESTS_MS = 250
const ATTEMPTS_PER_ISSUER = 2

async function seededTickers(): Promise<Set<string>> {
  const tickers = new Set<string>()
  for await (const row of seedRows(CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf)) {
    if (row) tickers.add(row.ticker)
  }
  return tickers
}

async function eventsOfIssuer(issuer: string): Promise<TickerShareEvent[]> {
  let lastError: unknown
  for (let attempt = 1; attempt <= ATTEMPTS_PER_ISSUER; attempt++) {
    try {
      return await fetchB3ShareEvents(defaultFetcher(), issuer)
    } catch (error) {
      lastError = error
      await Bun.sleep(PAUSE_BETWEEN_REQUESTS_MS * 4)
    }
  }
  throw lastError
}

function byTickerThenDate(a: TickerShareEvent, b: TickerShareEvent): number {
  return a.ticker.localeCompare(b.ticker) || a.lastDateWith.localeCompare(b.lastDateWith) || a.kind.localeCompare(b.kind)
}

const tickers = await seededTickers()
const issuers = [...new Set([...tickers].map(issuerOfTicker).filter((issuer): issuer is string => issuer !== null))].sort()
const events: TickerShareEvent[] = []
const failures: string[] = []

for (const [index, issuer] of issuers.entries()) {
  try {
    events.push(...(await eventsOfIssuer(issuer)).filter((event) => tickers.has(event.ticker)))
  } catch (error) {
    failures.push(`${issuer} (${messageOf(error)})`)
  }
  if ((index + 1) % 100 === 0) console.log(`${index + 1}/${issuers.length} emissores consultados`)
  await Bun.sleep(PAUSE_BETWEEN_REQUESTS_MS)
}

await Bun.write(SHARE_EVENTS_SEED_FILE, `${[SHARE_EVENTS_SEED_HEADER, ...events.sort(byTickerThenDate).map(shareEventSeedLine)].join('\n')}\n`)
console.log(`${events.length} eventos de ${issuers.length - failures.length}/${issuers.length} emissores gravados em ${SHARE_EVENTS_SEED_FILE}`)
if (failures.length > 0) console.warn(`Emissores sem resposta: ${failures.join(', ')}`)
