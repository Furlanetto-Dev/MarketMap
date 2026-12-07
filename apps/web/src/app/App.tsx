import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PERIODS, changeFor, isPeriod, locateStock, weightedChangePercent } from '@hypeinvest/contracts/heatmap'
import type { HeatmapSector, HeatmapStock, Period } from '@hypeinvest/contracts/heatmap'
import { DEFAULT_UNIVERSE, isUniverse, universeInfo } from '@hypeinvest/contracts/universes'
import type { Universe } from '@hypeinvest/contracts/universes'
import { setAnalyticsContext, startAnalytics, track } from '@/shared/api/analytics'
import { changeScaleGradient, colorForChange, scaleBounds } from '@/features/heatmap/colors'
import { formatChange, formatTime } from '@/shared/format'
import { Heatmap } from '@/features/heatmap/Heatmap'
import type { FocusRequest, HeatmapHandle } from '@/features/heatmap/Heatmap'
import { PERIOD_DESCRIPTIONS, PERIOD_LABELS, SIZE_DESCRIPTIONS } from '@/features/heatmap/periods'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { SourcePicker } from '@/features/source-picker/SourcePicker'
import type { SourceChoice } from '@/features/source-picker/SourcePicker'
import type { SearchOption } from '@/features/search/stock-search-match'
import { StockSearch } from '@/features/search/StockSearch'
import { useHeatmap } from '@/features/heatmap/useHeatmap'
import { useKeyboardShortcuts } from '@/shared/hooks/useKeyboardShortcuts'
import { usePersistentState } from '@/shared/hooks/usePersistentState'
import { useCompactLayout } from '@/shared/hooks/useCompactLayout'
import { useVisitRegistration } from '@/shared/api/useVisitRegistration'

const StockPanel = lazy(() => import('@/features/stock-panel/StockPanel').then((module) => ({ default: module.StockPanel })))

const UNIVERSE_STORAGE_KEY = 'hypeinvest:universe'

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
      title={`Média da variação ponderada pelo ${universeInfo(universe).sizedBy === 'index-weight' ? 'peso no índice' : 'valor de mercado'}`}
    >
      ≈ {formatChange(change)}
    </span>
  )
}

type BreadcrumbProps = {
  universe: Universe
  zoomedSector: HeatmapSector | null
  compact: boolean
  onChangeUniverse: (next: Universe, choice: SourceChoice) => void
  onZoomOut: () => void
}

function Breadcrumb({ universe, zoomedSector, compact, onChangeUniverse, onZoomOut }: BreadcrumbProps) {
  const textSize = compact ? 'text-sm' : 'text-lg'
  return (
    <nav aria-label="Navegação do mapa" className="flex min-w-0 items-center gap-1.5">
      <SourcePicker value={universe} compact={compact} onChange={onChangeUniverse} />
      {zoomedSector && (
        <>
          <span className={`text-ink-muted ${textSize}`}>/</span>
          <h1 className={`truncate font-semibold tracking-tight ${textSize}`}>{zoomedSector.name}</h1>
          <button
            type="button"
            aria-label="Voltar para todos os setores (Esc)"
            title="Voltar para todos os setores (Esc)"
            className="shrink-0 rounded p-1 text-ink-muted hover:bg-line hover:text-ink"
            onClick={onZoomOut}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </>
      )}
    </nav>
  )
}

function CenteredMessage({ children }: { children: string }) {
  return <div className="grid h-full place-items-center text-sm text-ink-muted">{children}</div>
}

function searchOptionsOf(sectors: HeatmapSector[], period: Period): SearchOption[] {
  return sectors
    .flatMap((sector) => sector.stocks.map((stock) => ({ ticker: stock.ticker, name: stock.name, change: changeFor(stock, period), marketCap: stock.marketCap })))
    .sort((a, b) => a.ticker.localeCompare(b.ticker))
}

export function App() {
  useVisitRegistration()
  const compact = useCompactLayout()
  const [period, setPeriod] = usePersistentState<Period>('hypeinvest:period', '1d', isPeriod)
  const [universe, setUniverse] = usePersistentState<Universe>(UNIVERSE_STORAGE_KEY, DEFAULT_UNIVERSE, isUniverse)
  const { snapshot, error } = useHeatmap(universe)
  const [zoomedSectorName, setZoomedSectorName] = useState<string | null>(null)
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const heatmapRef = useRef<HeatmapHandle>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const historyAvailable = snapshot?.historyAvailable ?? false
  const effectivePeriod = historyAvailable ? period : '1d'
  const sectors = useMemo(() => snapshot?.sectors ?? [], [snapshot])
  const zoomedSector = sectors.find((sector) => sector.name === zoomedSectorName) ?? null
  const scopeStocks = zoomedSector?.stocks ?? sectors.flatMap((sector) => sector.stocks)
  const selection = selectedTicker ? locateStock(sectors, selectedTicker) : null
  const searchOptions = useMemo(() => searchOptionsOf(sectors, effectivePeriod), [sectors, effectivePeriod])
  const sizeDescription = SIZE_DESCRIPTIONS[universeInfo(universe).sizedBy]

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

  function switchUniverse(next: Universe, { query, position }: SourceChoice) {
    if (next === universe) return
    track('universe_changed', { from: universe, to: next, via: 'picker', query, position })
    setUniverse(next)
    setZoomedSectorName(null)
    setSelectedTicker(null)
    setFocusRequest(null)
  }

  function searchStock(ticker: string) {
    if (locateStock(sectors, ticker)) setFocusRequest({ ticker, id: Date.now() })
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
          <Breadcrumb universe={universe} zoomedSector={zoomedSector} compact onChangeUniverse={switchUniverse} onZoomOut={() => zoomSector(null)} />
          {snapshot && <ScopeChange stocks={scopeStocks} period={effectivePeriod} universe={universe} compact />}
          <div className="ml-auto shrink-0">
            <SegmentedControl label="Período" options={periodOptions} value={effectivePeriod} onChange={changePeriod} size="small" />
          </div>
        </header>
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <Breadcrumb universe={universe} zoomedSector={zoomedSector} compact={false} onChangeUniverse={switchUniverse} onZoomOut={() => zoomSector(null)} />
            {snapshot && <ScopeChange stocks={scopeStocks} period={effectivePeriod} universe={universe} compact={false} />}
            <span className="hidden min-w-0 truncate text-xs text-ink-muted xl:inline">
              {PERIOD_DESCRIPTIONS[effectivePeriod]} · {sizeDescription} · role para dar zoom
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
            <StockSearch options={searchOptions} period={effectivePeriod} inputRef={searchRef} onSearch={searchStock} />
            <SegmentedControl label="Período" options={periodOptions} value={effectivePeriod} onChange={changePeriod} />
            <Legend period={effectivePeriod} />
            {snapshot && (
              <span className="tabular-nums">
                {snapshot.source === 'fake' ? 'Dados simulados · ' : ''}Atualizado às {formatTime(snapshot.fetchedAt)}
              </span>
            )}
            <a
              href="https://github.com/Furlanetto-Dev/MarketMap/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="tabular-nums text-ink-muted/75 transition-colors hover:text-ink"
              title={`v${__APP_VERSION__}${__APP_COMMIT__ ? ` (${__APP_COMMIT__})` : ''} · build ${__APP_BUILT_AT__}Z`}
            >
              v{__APP_VERSION__}
            </a>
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
          <CenteredMessage>{error ? `Mapa indisponível: ${error}` : `Carregando ${universeInfo(universe).label}…`}</CenteredMessage>
        )}
      </main>
      {snapshot && selection && (
        <Suspense fallback={null}>
          <StockPanel
            key={selection.stock.ticker}
            stock={selection.stock}
            sectorName={selection.sectorName}
            universe={universe}
            currency={snapshot.currency}
            period={effectivePeriod}
            chartAvailable={snapshot.chartAvailable}
            onClose={() => setSelectedTicker(null)}
          />
        </Suspense>
      )}
    </div>
  )
}
