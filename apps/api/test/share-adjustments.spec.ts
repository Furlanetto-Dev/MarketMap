import { describe, expect, it } from 'vitest'
import { addDays } from '../src/common/time/dates'
import { issuerOfTicker, shareEventsOf, tickerOfIsin } from '../src/modules/markets/b3/b3-share-events.client'
import { adjustedClose, reliableHistoryStart, resolveShareAdjustments } from '../src/modules/markets/b3/share-adjustments'
import type { RawClose } from '../src/modules/markets/b3/share-adjustments'

const NORMAL_VOLUME = 1_000_000

function sessions(prices: number[], { start = '2017-08-01', volumes }: { start?: string; volumes?: number[] } = {}): RawClose[] {
  return prices.map((close, index) => ({ date: addDays(start, index), close, financialVolume: volumes?.[index] ?? NORMAL_VOLUME }))
}

function flat(price: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => price * (1 + ((index % 3) - 1) * 0.01))
}

const SPLIT_DAY_INDEX = 30

describe('resolveShareAdjustments', () => {
  it('infers a split the B3 list is missing when prices drop by a split ratio and stay there', () => {
    const closes = sessions([...flat(620, SPLIT_DAY_INDEX), ...flat(82, 30)])
    const adjustments = resolveShareAdjustments(closes, [])
    expect(adjustments).toEqual([{ lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 8, source: 'inferred' }])
    const before = closes[SPLIT_DAY_INDEX - 1]!
    expect(adjustedClose(before.date, before.close, adjustments)).toBeCloseTo(before.close / 8)
  })

  it('ignores a B3 event that the prices do not show', () => {
    const closes = sessions(flat(32, 60))
    const spuriousGrouping = { lastDateWith: closes[SPLIT_DAY_INDEX]!.date, sharesMultiplier: 0.01 }
    expect(resolveShareAdjustments(closes, [spuriousGrouping])).toEqual([])
  })

  it('keeps a B3 split confirmed by the prices without inferring it twice', () => {
    const closes = sessions([...flat(100, SPLIT_DAY_INDEX), ...flat(26, 30)])
    const split = { lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 4 }
    expect(resolveShareAdjustments(closes, [split])).toEqual([{ ...split, source: 'b3' }])
  })

  it('applies small B3 bonuses that are invisible in prices, but not pending ones', () => {
    const closes = sessions(flat(10, 60))
    const bonus = { lastDateWith: closes[20]!.date, sharesMultiplier: 1.05 }
    const pendingBonus = { lastDateWith: addDays(closes.at(-1)!.date, 5), sharesMultiplier: 1.1 }
    expect(resolveShareAdjustments(closes, [bonus, pendingBonus])).toEqual([{ ...bonus, source: 'b3' }])
  })

  it('nets out a split and a grouping on the same day', () => {
    const closes = sessions(flat(10, 60))
    const date = closes[20]!.date
    expect(
      resolveShareAdjustments(closes, [
        { lastDateWith: date, sharesMultiplier: 50 },
        { lastDateWith: date, sharesMultiplier: 0.02 },
      ]),
    ).toEqual([])
  })

  it('does not mistake a crash on heavy volume for a split', () => {
    const volumes = Array.from({ length: 60 }, (_, index) => (index === SPLIT_DAY_INDEX ? NORMAL_VOLUME * 10 : NORMAL_VOLUME))
    const closes = sessions([...flat(10, SPLIT_DAY_INDEX), ...flat(5.1, 30)], { volumes })
    expect(resolveShareAdjustments(closes, [])).toEqual([])
  })

  it('does not mistake a market-wide crash day for a split, even on ordinary volume', () => {
    const closes = sessions([...flat(10, SPLIT_DAY_INDEX), ...flat(5.1, 30)])
    const crashDay = closes[SPLIT_DAY_INDEX]!.date
    expect(resolveShareAdjustments(closes, [], { marketShockDates: new Set([crashDay]) })).toEqual([])
  })

  it('still infers a grouping traded on heavier volume than usual', () => {
    const volumes = Array.from({ length: 60 }, (_, index) => (index === SPLIT_DAY_INDEX ? NORMAL_VOLUME * 3.5 : NORMAL_VOLUME))
    const closes = sessions([...flat(1.8, SPLIT_DAY_INDEX), ...flat(14, 30)], { volumes })
    expect(resolveShareAdjustments(closes, [])).toEqual([{ lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 1 / 8, source: 'inferred' }])
  })

  it('does not mistake a rally on news, with heavy volume, for a grouping', () => {
    const volumes = Array.from({ length: 60 }, (_, index) => (index === SPLIT_DAY_INDEX ? NORMAL_VOLUME * 7 : NORMAL_VOLUME))
    const closes = sessions([...flat(3.36, SPLIT_DAY_INDEX), ...flat(9.41, 30)], { volumes })
    expect(resolveShareAdjustments(closes, [])).toEqual([])
  })

  it('does not mistake a collapse that keeps sliding, on ordinary volume, for a split', () => {
    const volumes = Array.from({ length: 60 }, (_, index) => (index === SPLIT_DAY_INDEX ? NORMAL_VOLUME * 2.8 : NORMAL_VOLUME))
    const collapse = [2.72, 3.15, 1.94, 1.9, 1.74, 1, 0.71, ...flat(0.7, 23)]
    expect(resolveShareAdjustments(sessions([...flat(12, SPLIT_DAY_INDEX), ...collapse], { volumes }), [])).toEqual([])
  })

  it('does not read tick-size jumps of a penny stock as splits or groupings', () => {
    const closes = sessions([...flat(0.05, SPLIT_DAY_INDEX), ...flat(0.1, 30)])
    expect(resolveShareAdjustments(closes, [])).toEqual([])
  })

  it('confirms a B3 grouping on a penny stock even when the tick size blurs the ratio', () => {
    const closes = sessions([...flat(0.04, SPLIT_DAY_INDEX), ...flat(4.09, 30)])
    const grouping = { lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 1 / 150 }
    expect(resolveShareAdjustments(closes, [grouping])).toEqual([{ ...grouping, source: 'b3' }])
  })

  it('infers a split even when the stock rallies right after it', () => {
    const afterSplit = [46, 50.6, 53.2, 53.97, 54.84, ...flat(55, 25)]
    const closes = sessions([...flat(144, SPLIT_DAY_INDEX), ...afterSplit])
    expect(resolveShareAdjustments(closes, [])).toEqual([{ lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 3, source: 'inferred' }])
  })

  it('does not treat a one-day spike that reverts as a grouping', () => {
    const prices = flat(10, 60)
    prices[SPLIT_DAY_INDEX] = 20
    expect(resolveShareAdjustments(sessions(prices), [])).toEqual([])
  })

  it('infers a quotation unit change of ten thousand to one', () => {
    const closes = sessions([...flat(0.0143, SPLIT_DAY_INDEX), ...flat(139, 30)])
    expect(resolveShareAdjustments(closes, [])).toEqual([{ lastDateWith: closes[SPLIT_DAY_INDEX - 1]!.date, sharesMultiplier: 1 / 10000, source: 'inferred' }])
  })
})

describe('reliableHistoryStart', () => {
  it('starts the history after a jump nothing explains, even if volume jumped with it', () => {
    const volumes = Array.from({ length: 60 }, (_, index) => (index < SPLIT_DAY_INDEX ? 10_000 : NORMAL_VOLUME * 50))
    const closes = sessions([...flat(0.06, SPLIT_DAY_INDEX), ...flat(38.5, 30)], { volumes })
    const adjustments = resolveShareAdjustments(closes, [])
    expect(adjustments).toEqual([])
    expect(reliableHistoryStart(closes, adjustments, { marketShockDates: new Set() })).toBe(closes[SPLIT_DAY_INDEX]!.date)
  })

  it('starts the history after quotes below the minimum tick, which are not per-share prices', () => {
    const closes = sessions([...flat(0.001, SPLIT_DAY_INDEX), 0.002, ...flat(0.13, 29)])
    expect(reliableHistoryStart(closes, [], { marketShockDates: new Set() })).toBe(closes[SPLIT_DAY_INDEX + 1]!.date)
  })

  it('keeps the whole history when the jumps are explained or real', () => {
    const split = sessions([...flat(620, SPLIT_DAY_INDEX), ...flat(82, 30)])
    expect(reliableHistoryStart(split, resolveShareAdjustments(split, []), { marketShockDates: new Set() })).toBeNull()
    const crash = sessions([...flat(10, SPLIT_DAY_INDEX), ...flat(4.2, 30)])
    expect(reliableHistoryStart(crash, [], { marketShockDates: new Set([crash[SPLIT_DAY_INDEX]!.date]) })).toBeNull()
    const pennyStock = sessions([...flat(0.05, SPLIT_DAY_INDEX), ...flat(0.1, 30)])
    expect(reliableHistoryStart(pennyStock, [], { marketShockDates: new Set() })).toBeNull()
  })
})

describe('B3 share events', () => {
  it('maps ISINs to tickers and issuers to tickers', () => {
    expect(tickerOfIsin('BRMGLUACNOR2')).toBe('MGLU3')
    expect(tickerOfIsin('BRITUBACNPR1')).toBe('ITUB4')
    expect(tickerOfIsin('BRUSIMACNPA6')).toBe('USIM5')
    expect(tickerOfIsin('BRSANBCDAM13')).toBe('SANB11')
    expect(tickerOfIsin('BRCSNAACPPB2')).toBeNull()
    expect(issuerOfTicker('SANB11')).toBe('SANB')
    expect(issuerOfTicker('PETR4F')).toBeNull()
  })

  it('reads splits, groupings and bonuses, skipping other events and undefined dates', () => {
    const payload = [
      {
        stockDividends: [
          { isinCode: 'BRMGLUACNOR2', label: 'DESDOBRAMENTO', factor: '300,00000000000', lastDatePrior: '13/10/2020' },
          { isinCode: 'BRMGLUACNOR2', label: 'GRUPAMENTO', factor: '0,10000000000', lastDatePrior: '24/05/2024' },
          { isinCode: 'BRMGLUACNOR2', label: 'BONIFICACAO', factor: '5,00000000000', lastDatePrior: '29/12/2025' },
          { isinCode: 'BRMGLUACNOR2', label: 'CIS RED CAP', factor: '100,00000000000', lastDatePrior: '01/10/2021' },
          { isinCode: 'BRMGLUACNOR2', label: 'DESDOBRAMENTO', factor: '100,0', lastDatePrior: '01/01/9999' },
          { isinCode: 'BRBBDCACNOR1', label: 'DESDOBRAMENTO', factor: '4.900,00000000000', lastDatePrior: '08/06/2009' },
        ],
      },
    ]
    expect(shareEventsOf(payload)).toEqual([
      { ticker: 'MGLU3', lastDateWith: '2020-10-13', kind: 'split', sharesMultiplier: 4 },
      { ticker: 'MGLU3', lastDateWith: '2024-05-24', kind: 'reverse-split', sharesMultiplier: 0.1 },
      { ticker: 'MGLU3', lastDateWith: '2025-12-29', kind: 'bonus', sharesMultiplier: 1.05 },
      { ticker: 'BBDC3', lastDateWith: '2009-06-08', kind: 'split', sharesMultiplier: 50 },
    ])
  })
})
