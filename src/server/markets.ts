import { locateStock } from '../shared/heatmap'
import type { HeatmapSnapshot, HistoryRange, StockHistory } from '../shared/heatmap'
import { isUsUniverse } from '../shared/universes'
import type { B3Universe, Universe } from '../shared/universes'
import { brazilMarketDateOf } from './dates'
import type { HeatmapService } from './heatmap-service'
import { stockHistory } from './price-history'
import type { PriceHistory } from './price-history'
import type { UsMarket } from './us-market'

export type Markets = {
  heatmap(universe: Universe): Promise<HeatmapSnapshot>
  history(universe: Universe, ticker: string, range: HistoryRange): Promise<StockHistory | null>
}

export type MarketsDependencies = {
  b3: HeatmapService
  b3History: PriceHistory | null
  us: UsMarket
  now?: () => Date
}

export function createMarkets({ b3, b3History, us, now = () => new Date() }: MarketsDependencies): Markets {
  async function b3Heatmap(universe: B3Universe): Promise<HeatmapSnapshot> {
    const snapshot = await b3.snapshot()
    return {
      universe,
      source: snapshot.source,
      currency: 'BRL',
      fetchedAt: snapshot.fetchedAt,
      historyAvailable: snapshot.historyAvailable,
      sectors: snapshot.universes[universe],
    }
  }

  async function b3StockHistory(universe: B3Universe, ticker: string, range: HistoryRange): Promise<StockHistory | null> {
    if (!b3History) throw new Error('histórico indisponível: configure DATABASE_URL')
    const located = locateStock((await b3Heatmap(universe)).sectors, ticker)
    if (!located) return null
    return stockHistory(b3History, located.stock, range, brazilMarketDateOf(now()))
  }

  return {
    heatmap: (universe) => (isUsUniverse(universe) ? us.snapshot(universe) : b3Heatmap(universe)),
    history: (universe, ticker, range) => (isUsUniverse(universe) ? us.history(universe, ticker, range) : b3StockHistory(universe, ticker, range)),
  }
}
