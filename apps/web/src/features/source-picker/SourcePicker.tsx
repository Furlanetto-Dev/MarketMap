import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { marketInfo, universeInfo } from '@hypeinvest/contracts/universes'
import type { Universe } from '@hypeinvest/contracts/universes'
import { track } from '@/shared/api/analytics'
import { Flag } from '@/features/source-picker/Flag'
import { groupedByMarket, matchingSources } from '@/features/source-picker/source-search'

const SEARCH_REPORT_DELAY_MS = 800
const POPOVER_BOTTOM_MARGIN_PX = 12
const MIN_POPOVER_HEIGHT_PX = 160

export type SourceChoice = { query: string; position: number }

type SourcePickerProps = {
  value: Universe
  compact: boolean
  onChange: (next: Universe, choice: SourceChoice) => void
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className={`size-3.5 shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`}>
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CheckMark() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="ml-auto size-3.5 shrink-0">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function wrappedIndex(index: number, length: number): number {
  return (index + length) % length
}

export function SourcePicker({ value, compact, onChange }: SourcePickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const optionRefs = useRef(new Map<Universe, HTMLButtonElement>())
  const listId = useId()
  const current = universeInfo(value)
  const matches = useMemo(() => matchingSources(query), [query])
  const groups = useMemo(() => groupedByMarket(matches), [matches])
  const active = matches[activeIndex] ?? null

  function openPicker(method: 'click' | 'keyboard') {
    const bottom = triggerRef.current?.getBoundingClientRect().bottom ?? 0
    setMaxHeight(Math.max(MIN_POPOVER_HEIGHT_PX, window.innerHeight - bottom - POPOVER_BOTTOM_MARGIN_PX))
    setQuery('')
    setActiveIndex(Math.max(0, matchingSources('').findIndex((source) => source.id === value)))
    setOpen(true)
    track('source_picker_opened', { from: value, method })
  }

  function closePicker(chosen: Universe | null) {
    setOpen(false)
    track('source_picker_closed', { chosen: chosen ?? '', query })
    triggerRef.current?.focus()
  }

  function choose(next: Universe) {
    const position = matches.findIndex((source) => source.id === next)
    closePicker(next)
    onChange(next, { query, position })
  }

  useEffect(() => {
    if (!open) return
    function closeOnOutsidePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        track('source_picker_closed', { chosen: '', query, reason: 'outside' })
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer)
  }, [open, query])

  useEffect(() => {
    if (!open || query.trim() === '') return
    const timer = setTimeout(() => track('source_picker_searched', { query: query.trim(), results: matches.length }), SEARCH_REPORT_DELAY_MS)
    return () => clearTimeout(timer)
  }, [open, query, matches.length])

  useEffect(() => {
    if (active) optionRefs.current.get(active.id)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 }
    if (event.key === 'Escape') {
      event.stopPropagation()
      closePicker(null)
      return
    }
    const step = steps[event.key]
    if (step !== undefined && matches.length > 0) {
      event.preventDefault()
      event.stopPropagation()
      setActiveIndex(wrappedIndex(activeIndex + step, matches.length))
      return
    }
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement && active) {
      event.preventDefault()
      choose(active.id)
    }
  }

  return (
    <div ref={rootRef} className={`relative ${compact ? 'min-w-0' : 'shrink-0'}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Trocar a fonte do mapa"
        className={`flex max-w-full items-center gap-2 rounded-md px-1.5 py-0.5 font-semibold tracking-tight hover:bg-line aria-expanded:bg-line ${compact ? 'text-sm' : 'text-lg'}`}
        onClick={(event) => (open ? closePicker(null) : openPicker(event.detail === 0 ? 'keyboard' : 'click'))}
      >
        <Flag market={current.market} className={compact ? 'h-3' : 'h-3.5'} />
        <span className="truncate">{current.title}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <div
          className="absolute top-full left-0 z-30 mt-1.5 flex w-80 max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-lg border border-line bg-panel text-sm shadow-2xl"
          style={{ maxHeight }}
          onKeyDown={handleKeyDown}
        >
          <div className="px-3 pt-2.5 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">Fonte</div>
          <div className="p-2">
            <input
              autoFocus
              type="search"
              value={query}
              placeholder="Buscar índice ou país"
              aria-label="Buscar índice ou país"
              aria-controls={listId}
              aria-activedescendant={active ? `${listId}-${active.id}` : undefined}
              className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm text-ink outline-none placeholder:text-ink-muted focus:border-ink-muted"
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
            />
          </div>
          <div id={listId} role="listbox" aria-label="Fontes" className="min-h-0 overflow-y-auto px-1.5 pb-1.5">
            {groups.map((group) => (
              <div key={group.market} role="group" aria-label={marketInfo(group.market).name}>
                <div className="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-ink-muted uppercase">{marketInfo(group.market).name}</div>
                {group.sources.map((source) => (
                  <button
                    key={source.id}
                    ref={(element) => {
                      if (element) optionRefs.current.set(source.id, element)
                      else optionRefs.current.delete(source.id)
                    }}
                    id={`${listId}-${source.id}`}
                    type="button"
                    role="option"
                    aria-selected={source.id === value}
                    data-active={source.id === active?.id}
                    className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-ink hover:bg-line data-[active=true]:bg-line aria-selected:font-semibold"
                    onPointerEnter={() => setActiveIndex(matches.indexOf(source))}
                    onClick={() => choose(source.id)}
                  >
                    <Flag market={source.market} />
                    <span className="truncate">{source.label}</span>
                    {source.id === value && <CheckMark />}
                  </button>
                ))}
              </div>
            ))}
            {matches.length === 0 && <p className="px-2 py-3 text-ink-muted">Nada encontrado para “{query}”.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
