import { useEffect, useRef, useState } from 'react'
import { Area, AreaChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts'
import { HISTORY_RANGES, changeFor } from '@hypeinvest/contracts/heatmap'
import type { HeatmapStock, HistoryPoint, HistoryRange, Period } from '@hypeinvest/contracts/heatmap'
import type { Currency, Universe } from '@hypeinvest/contracts/universes'
import { track } from '@/shared/api/analytics'
import { FALLING_COLOR, RISING_COLOR, colorForChange } from '@/features/heatmap/colors'
import { formatAxisDate, formatChange, formatDate, formatMarketCap, formatPrice, formatWeight } from '@/shared/format'
import { PERIOD_LABELS } from '@/features/heatmap/periods'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { useElementSize } from '@/shared/hooks/useElementSize'
import { useStockHistory } from '@/features/stock-panel/useStockHistory'

const AXIS_TICK = { fill: 'var(--color-ink-muted)', fontSize: 11 }
const Y_AXIS_WIDTH = 72
const MIN_X_TICK_GAP = 48

type StockPanelProps = {
  stock: HeatmapStock
  sectorName: string
  universe: Universe
  currency: Currency
  period: Period
  chartAvailable: boolean
  onClose: () => void
}

function initialRange(period: Period): HistoryRange {
  return period === '1d' ? '30d' : period
}

function rangeChangePercent(points: HistoryPoint[]): number | null {
  const first = points[0]
  const last = points.at(-1)
  if (!first || !last || first.close <= 0) return null
  return (last.close / first.close - 1) * 100
}

type ChartTooltipProps = { currency: Currency; active?: boolean; payload?: ReadonlyArray<{ payload?: HistoryPoint }> }

function ChartTooltip({ currency, active, payload }: ChartTooltipProps) {
  const point = payload?.[0]?.payload
  if (!active || !point) return null
  return (
    <div className="rounded border border-line bg-surface/95 px-2 py-1 text-xs tabular-nums shadow-lg">
      <div className="text-ink-muted">{formatDate(point.date)}</div>
      <div className="font-semibold">{formatPrice(point.close, currency)}</div>
    </div>
  )
}

function HistoryChart({ points, range, currency }: { points: HistoryPoint[]; range: HistoryRange; currency: Currency }) {
  const [containerRef, size] = useElementSize<HTMLDivElement>()
  const change = rangeChangePercent(points)
  const lineColor = change !== null && change < 0 ? FALLING_COLOR : RISING_COLOR
  return (
    <div ref={containerRef} className="h-full w-full">
      {size.width > 0 && size.height > 0 && (
        <AreaChart width={size.width} height={size.height} data={points} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="history-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity={0.35} />
              <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--color-line)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(date: string) => formatAxisDate(date, range)}
            minTickGap={MIN_X_TICK_GAP}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            orientation="right"
            domain={['auto', 'auto']}
            tickFormatter={(price: number) => formatPrice(price, currency)}
            width={Y_AXIS_WIDTH}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip content={<ChartTooltip currency={currency} />} cursor={{ stroke: 'var(--color-ink-muted)', strokeDasharray: '3 3' }} />
          <Area type="monotone" dataKey="close" stroke={lineColor} strokeWidth={1.75} fill="url(#history-fill)" dot={false} isAnimationActive={false} />
        </AreaChart>
      )}
    </div>
  )
}

const RANGE_OPTIONS = HISTORY_RANGES.map((range) => ({ value: range, label: PERIOD_LABELS[range] }))

function PeriodSummary({ stock }: { stock: HeatmapStock }) {
  return (
    <>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        {HISTORY_RANGES.map((range) => (
          <ChangeBadge key={range} label={PERIOD_LABELS[range]} change={changeFor(stock, range)} period={range} />
        ))}
      </div>
      <p className="text-[11px] text-ink-muted">O gráfico desta bolsa ainda não está disponível; as variações acima são atualizadas junto com o mapa.</p>
    </>
  )
}

function sizeDescription(stock: HeatmapStock, currency: Currency): string | null {
  if (stock.indexWeight !== null) return `${formatWeight(stock.indexWeight)} do Ibovespa`
  if (stock.marketCap !== null) return `valor de mercado ${formatMarketCap(stock.marketCap, currency)}`
  return null
}

function ChangeBadge({ label, change, period }: { label: string; change: number | null; period: Period }) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <span className="text-[11px] uppercase tracking-wide text-ink-muted">{label}</span>
      <span className="rounded px-1.5 py-0.5 text-sm font-semibold tabular-nums text-white" style={{ backgroundColor: colorForChange(change, period) }}>
        {formatChange(change)}
      </span>
    </div>
  )
}

type HistoryBodyProps = { ticker: string; range: HistoryRange; universe: Universe; currency: Currency }

function HistoryBody({ ticker, range, universe, currency }: HistoryBodyProps) {
  const state = useStockHistory(ticker, range, universe)
  if (state.status === 'loading') return <div className="grid h-72 place-items-center text-sm text-ink-muted">Carregando histórico…</div>
  if (state.status === 'error') return <div className="grid h-72 place-items-center text-sm text-amber-400">Não deu para carregar: {state.message}</div>

  const { points, low, high } = state.history
  const first = points[0]
  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <ChangeBadge label={PERIOD_LABELS[range]} change={rangeChangePercent(points)} period={range} />
        {low !== null && high !== null && (
          <dl className="flex gap-4 text-xs tabular-nums">
            <div>
              <dt className="text-ink-muted">Mínima</dt>
              <dd>{formatPrice(low, currency)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Máxima</dt>
              <dd>{formatPrice(high, currency)}</dd>
            </div>
          </dl>
        )}
      </div>
      <div className="h-72 min-h-0">
        {points.length > 1 ? <HistoryChart points={points} range={range} currency={currency} /> : <p className="text-sm text-ink-muted">Sem histórico para esse período.</p>}
      </div>
      {first && (
        <p className="text-[11px] text-ink-muted">
          Fechamentos diários ajustados por desdobramento e grupamento, desde {formatDate(first.date)}.
        </p>
      )}
    </>
  )
}

export function StockPanel({ stock, sectorName, universe, currency, period, chartAvailable, onClose }: StockPanelProps) {
  const [range, setRange] = useState<HistoryRange>(() => initialRange(period))
  const priceCurrency = stock.currency ?? currency

  useEffect(() => {
    const openedAt = performance.now()
    return () => track('stock_panel_closed', { ticker: stock.ticker, seconds: Math.round((performance.now() - openedAt) / 1000) })
  }, [stock.ticker])

  function changeRange(next: HistoryRange) {
    track('history_range_changed', { ticker: stock.ticker, from: range, to: next })
    setRange(next)
  }
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  return (
    <div className="fixed inset-0 z-20 flex justify-end bg-black/50" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Histórico de ${stock.ticker}`}
        className="flex h-full w-full max-w-xl flex-col gap-4 overflow-y-auto border-l border-line bg-panel p-4 shadow-2xl sm:p-5"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start gap-3">
          {stock.logoUrl && (
            <img
              src={stock.logoUrl}
              alt=""
              className="size-10 shrink-0 rounded bg-white/90 p-1"
              onError={(event) => {
                event.currentTarget.style.display = 'none'
              }}
            />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-tight">{stock.ticker}</h2>
            <p className="truncate text-sm text-ink-muted">{[stock.name, sectorName, sizeDescription(stock, stock.marketCapCurrency ?? currency)].filter(Boolean).join(' · ')}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Fechar"
            className="rounded p-1.5 text-ink-muted hover:bg-line hover:text-ink"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-muted">Preço</div>
            <div className="text-2xl font-semibold tabular-nums">{formatPrice(stock.price, priceCurrency)}</div>
          </div>
          <ChangeBadge label="Hoje" change={changeFor(stock, '1d')} period="1d" />
        </div>

        {chartAvailable ? (
          <>
            <SegmentedControl label="Período do gráfico" options={RANGE_OPTIONS} value={range} onChange={changeRange} tone="surface" />
            <HistoryBody ticker={stock.ticker} range={range} universe={universe} currency={priceCurrency} />
          </>
        ) : (
          <PeriodSummary stock={stock} />
        )}
      </section>
    </div>
  )
}
