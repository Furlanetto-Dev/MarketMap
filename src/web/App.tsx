import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PERIODS, UNIVERSES, changeFor, isPeriod, isUniverse, locateStock, weightedChangePercent } from '../shared/heatmap'
import type { HeatmapSector, HeatmapSnapshot, HeatmapStock, Period, Universe } from '../shared/heatmap'
import { setAnalyticsContext, startAnalytics, track } from './analytics'
import { changeScaleGradient, colorForChange, scaleBounds } from './colors'
import { formatChange, formatTime } from './format'
import { Heatmap } from './Heatmap'
import type { FocusRequest, HeatmapHandle } from './Heatmap'
import { PERIOD_DESCRIPTIONS, PERIOD_LABELS, UNIVERSE_LABELS, UNIVERSE_SIZE_DESCRIPTIONS } from './periods'
import { SegmentedControl } from './SegmentedControl'
import type { SearchOption } from './stock-search-match'
import { StockSearch } from './StockSearch'
import { useHeatmap } from './useHeatmap'
import { useKeyboardShortcuts } from './useKeyboardShortcuts'
import { usePersistentState } from './usePersistentState'
import { useCompactLayout } from './useCompactLayout'
import { useVisitRegistration } from './useVisitRegistration'

const StockPanel = lazy(() => import('./StockPanel').then((module) => ({ default: module.StockPanel })))

const UNIVERSE_OPTIONS = UNIVERSES.map((universe) => ({ value: universe, label: UNIVERSE_LABELS[universe], title: UNIVERSE_SIZE_DESCRIPTIONS[universe] }))

function wholeNumberPercent(changePercent: number): string {
  return formatChange(changePercent).replace(',00', '')
}

function Legend({ period }: { period: Period }) {
  const { lower, upper } = scaleBounds(period)
  return (
    <div className="flex items-center gap-1.5 tabular-nums" aria-label="Escala de cores da variação">
      <span>{wholeNumberPercent(Math.round(lower))}</span>
      <div className="h-2 w-24 rounded-full" style={{ background: changeScaleGradient() }} />
      <span>{wholeNumberPercent(upper)}</span>
    </div>
  )
}

function ScopeChange({ stocks, period, universe, compact }: { stocks: HeatmapStock[]; period: Period; universe: Universe; compact: boolean }) {
  const change = weightedChangePercent(stocks, period)
  if (change === null) return null
  return (
    <span
      className={`shrink-0 rounded font-semibold tabular-nums text-white ${compact ? 'px-1 py-px text-xs' : 'px-1.5 py-0.5 text-sm'}`}
      style={{ backgroundColor: colorForChange(change, period) }}
      title={`Média da variação ponderada pelo ${universe === 'ibov' ? 'peso no índice' : 'valor de mercado'}`}
    >
      ≈ {formatChange(change)}
    </span>
  )
}

type BreadcrumbProps = { universe: Universe; zoomedSector: HeatmapSector | null; compact: boolean; onZoomOut: () => void }

function Breadcrumb({ universe, zoomedSector, compact, onZoomOut }: BreadcrumbProps) {
  const root = UNIVERSE_LABELS[universe]
  const textSize = compact ? 'text-sm' : 'text-lg'
  if (!zoomedSector) return <h1 className={`shrink-0 font-semibold tracking-tight ${textSize}`}>{root}</h1>
  return (
    <nav aria-label="Navegação do mapa" className={`flex min-w-0 items-center gap-1.5 font-semibold tracking-tight ${textSize}`}>
      <button type="button" className="text-ink-muted hover:text-ink" onClick={onZoomOut} title="Voltar para todos os setores (Esc)">
        {root}
      </button>
      <span className="text-ink-muted">/</span>
      <h1 className="truncate">{zoomedSector.name}</h1>
    </nav>
  )
}

function CenteredMessage({ children }: { children: string }) {
  return <div className="grid h-full place-items-center text-sm text-ink-muted">{children}</div>
}

function searchOptionsOf(snapshot: HeatmapSnapshot | null, period: Period): SearchOption[] {
  if (!snapshot) return []
  const byTicker = new Map<string, SearchOption>()
  for (const universe of UNIVERSES) {
    for (const sector of snapshot.universes[universe]) {
      for (const stock of sector.stocks) {
        if (!byTicker.has(stock.ticker)) byTicker.set(stock.ticker, { ticker: stock.ticker, name: stock.name, change: changeFor(stock, period), marketCap: stock.marketCap })
      }
    }
  }
  return [...byTicker.values()].sort((a, b) => a.ticker.localeCompare(b.ticker))
}

export function App() {
  useVisitRegistration()
  const compact = useCompactLayout()
  const { snapshot, error } = useHeatmap()
  const [period, setPeriod] = usePersistentState<Period>('hypeinvest:period', '1d', isPeriod)
  const [universe, setUniverse] = usePersistentState<Universe>('hypeinvest:universe', 'b3', isUniverse)
  const [zoomedSectorName, setZoomedSectorName] = useState<string | null>(null)
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const heatmapRef = useRef<HeatmapHandle>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const historyAvailable = snapshot?.historyAvailable ?? false
  const effectivePeriod = historyAvailable ? period : '1d'
  const sectors = snapshot?.universes[universe] ?? []
  const zoomedSector = sectors.find((sector) => sector.name === zoomedSectorName) ?? null
  const scopeStocks = zoomedSector?.stocks ?? sectors.flatMap((sector) => sector.stocks)
  const selection = snapshot && selectedTicker ? locateStock(snapshot, selectedTicker, universe) : null
  const searchOptions = useMemo(() => searchOptionsOf(snapshot, effectivePeriod), [snapshot, effectivePeriod])

  const periodOptions = PERIODS.map((option) => {
    const unavailable = option !== '1d' && !historyAvailable
    return {
      value: option,
      label: PERIOD_LABELS[option],
      title: unavailable ? 'Histórico indisponível' : `Variação ${PERIOD_DESCRIPTIONS[option]}`,
      disabled: unavailable,
    }
  })

  useEffect(() => setAnalyticsContext({ universe, period: effectivePeriod }), [universe, effectivePeriod])

  useEffect(() => startAnalytics(), [])

  const toggleHelp = useCallback(() => {
    track('help_toggled', { open: !helpOpen })
    setHelpOpen(!helpOpen)
  }, [helpOpen])

  const zoomSector = useCallback(
    (sector: string | null) => {
      track('sector_zoomed', { sector: sector ?? zoomedSectorName ?? '', action: sector ? 'in' : 'out' })
      setZoomedSectorName(sector)
    },
    [zoomedSectorName],
  )

  function changePeriod(next: Period) {
    track('period_changed', { from: effectivePeriod, to: next })
    setPeriod(next)
  }

  function switchUniverse(next: Universe, via: 'toggle' | 'search') {
    if (next !== universe) track('universe_changed', { from: universe, to: next, via })
    setUniverse(next)
    setZoomedSectorName(null)
  }

  function searchStock(ticker: string) {
    if (!snapshot) return
    const located = locateStock(snapshot, ticker, universe)
    if (!located) return
    switchUniverse(located.universe, 'search')
    setFocusRequest({ ticker, id: Date.now() })
  }

  function shortcut(key: string, action: () => void) {
    return () => {
      track('shortcut_used', { key })
      action()
    }
  }

  useKeyboardShortcuts(
    {
      onEscape: shortcut('escape', () => {
        if (selectedTicker) setSelectedTicker(null)
        else if (helpOpen) setHelpOpen(false)
        else if (zoomedSectorName) zoomSector(null)
        else heatmapRef.current?.reset()
      }),
      onZoomIn: shortcut('zoom_in', () => heatmapRef.current?.zoomIn()),
      onZoomOut: shortcut('zoom_out', () => heatmapRef.current?.zoomOut()),
      onReset: shortcut('reset_zoom', () => heatmapRef.current?.reset()),
      onPan: (direction) => {
        track('shortcut_used', { key: 'pan' })
        heatmapRef.current?.pan(direction)
      },
      onSearch: shortcut('search', () => searchRef.current?.focus()),
      onToggleHelp: shortcut('help', toggleHelp),
    },
    selection === null,
  )

  return (
    <div className={`flex h-full flex-col ${compact ? 'gap-1 p-1' : 'gap-2 p-2 sm:p-3'}`}>
      {compact ? (
        <header className="flex items-center gap-1.5 px-0.5">
          <Breadcrumb universe={universe} zoomedSector={zoomedSector} compact onZoomOut={() => setZoomedSectorName(null)} />
          {snapshot && <ScopeChange stocks={scopeStocks} period={effectivePeriod} universe={universe} compact />}
          <div className="ml-auto shrink-0">
            <SegmentedControl label="Período" options={periodOptions} value={effectivePeriod} onChange={changePeriod} size="small" />
          </div>
        </header>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <Breadcrumb universe={universe} zoomedSector={zoomedSector} compact={false} onZoomOut={() => setZoomedSectorName(null)} />
            {snapshot && <ScopeChange stocks={scopeStocks} period={effectivePeriod} universe={universe} compact={false} />}
            <span className="hidden text-xs text-ink-muted xl:inline">
              {PERIOD_DESCRIPTIONS[effectivePeriod]} · {UNIVERSE_SIZE_DESCRIPTIONS[universe]} · role para dar zoom
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
            <StockSearch options={searchOptions} period={effectivePeriod} inputRef={searchRef} onSearch={searchStock} />
            <SegmentedControl label="Ações no mapa" options={UNIVERSE_OPTIONS} value={universe} onChange={(next) => switchUniverse(next, 'toggle')} />
            <SegmentedControl label="Período" options={periodOptions} value={effectivePeriod} onChange={changePeriod} />
            <Legend period={effectivePeriod} />
            {snapshot && (
              <span className="tabular-nums">
                {snapshot.source === 'fake' ? 'Dados simulados · ' : ''}Atualizado às {formatTime(snapshot.fetchedAt)}
              </span>
            )}
          </div>
        </header>
      )}
      {snapshot && error && (
        <p className="px-1 text-xs text-amber-400">
          Não deu para atualizar ({error}). Mostrando os dados das {formatTime(snapshot.fetchedAt)}.
        </p>
      )}
      <main className="min-h-0 flex-1">
        {snapshot ? (
          <Heatmap
            ref={heatmapRef}
            snapshot={snapshot}
            universe={universe}
            period={effectivePeriod}
            zoomedSector={zoomedSector?.name ?? null}
            focusRequest={focusRequest}
            compact={compact}
            helpOpen={helpOpen}
            onToggleHelp={toggleHelp}
            onZoomSector={zoomSector}
            onSelectStock={setSelectedTicker}
          />
        ) : (
          <CenteredMessage>{error ? `Mapa indisponível: ${error}` : 'Carregando o mapa…'}</CenteredMessage>
        )}
      </main>
      {snapshot && selection && (
        <Suspense fallback={null}>
          <StockPanel
            key={selection.stock.ticker}
            stock={selection.stock}
            sectorName={selection.sectorName}
            period={effectivePeriod}
            historyAvailable={historyAvailable}
            onClose={() => setSelectedTicker(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
