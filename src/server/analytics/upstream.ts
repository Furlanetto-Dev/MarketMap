import type { UpstreamReport } from '../tradingview-market'
import { emptyEventRow } from './rows'
import type { EventRow } from './rows'

export function upstreamEventRow({ provider, universe, ticker, ms, rows, error }: UpstreamReport, receivedAt: Date): EventRow {
  return {
    ...emptyEventRow('upstream_fetched', receivedAt),
    universe,
    properties: { provider, ticker: ticker ?? '', ms: String(ms), rows: String(rows), ok: String(error === null), error: error ?? '' },
  }
}
