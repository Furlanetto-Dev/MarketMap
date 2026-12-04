import { useMemo, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react'
import type { Period } from '@hypeinvest/contracts/heatmap'
import { track } from '@/shared/api/analytics'
import { colorForChange } from '@/features/heatmap/colors'
import { formatChange } from '@/shared/format'
import { matchTicker, searchMatches } from '@/features/search/stock-search-match'
import type { SearchOption } from '@/features/search/stock-search-match'

const MAX_SUGGESTIONS = 8
const LISTBOX_ID = 'stock-search-suggestions'

type StockSearchProps = {
  options: SearchOption[]
  period: Period
  inputRef: RefObject<HTMLInputElement | null>
  onSearch: (ticker: string) => void
}

function optionId(ticker: string): string {
  return `${LISTBOX_ID}-${ticker}`
}

export function StockSearch({ options, period, inputRef, onSearch }: StockSearchProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [notFound, setNotFound] = useState(false)

  const suggestions = useMemo(() => searchMatches(options, query, MAX_SUGGESTIONS), [options, query])
  const showsSuggestions = open && suggestions.length > 0
  const highlightedIndex = Math.min(activeIndex, suggestions.length - 1)
  const highlighted = suggestions[highlightedIndex]

  function close() {
    setQuery('')
    setOpen(false)
    setNotFound(false)
    inputRef.current?.blur()
  }

  function reportSearch(ticker: string, method: 'enter' | 'click') {
    track('search_submitted', { query: query.trim(), suggestions: suggestions.length, ticker, method })
  }

  function pick(ticker: string, method: 'enter' | 'click') {
    reportSearch(ticker, method)
    onSearch(ticker)
    close()
  }

  function submit() {
    const ticker = highlighted?.ticker ?? matchTicker(options, query)
    if (!ticker && query.trim() !== '') reportSearch('', 'enter')
    if (ticker) pick(ticker, 'enter')
    else setNotFound(query.trim() !== '')
  }

  function moveHighlight(step: number) {
    if (suggestions.length === 0) return
    setOpen(true)
    setActiveIndex((highlightedIndex + step + suggestions.length) % suggestions.length)
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveHighlight(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveHighlight(-1)
    } else if (event.key === 'Escape') {
      close()
    }
  }

  return (
    <form
      role="search"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Buscar ação (atalho /)"
        aria-expanded={showsSuggestions}
        aria-controls={LISTBOX_ID}
        aria-autocomplete="list"
        aria-activedescendant={showsSuggestions && highlighted ? optionId(highlighted.ticker) : undefined}
        aria-invalid={notFound}
        value={query}
        placeholder="Buscar ação"
        autoComplete="off"
        spellCheck={false}
        className="w-36 rounded-md border border-line bg-panel py-1 pr-6 pl-2.5 text-xs text-ink transition-[width] placeholder:text-ink-muted focus:w-48 focus:outline-none focus:ring-1 focus:ring-ink-muted aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-amber-400"
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
          setActiveIndex(0)
          setNotFound(false)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 font-sans text-[10px] text-ink-muted">/</kbd>
      {showsSuggestions && (
        <ul
          id={LISTBOX_ID}
          role="listbox"
          aria-label="Sugestões de ações"
          className="absolute top-full left-0 z-30 mt-1 w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-md border border-line bg-panel py-1 shadow-xl"
        >
          {suggestions.map((option, index) => (
            <li
              key={option.ticker}
              id={optionId(option.ticker)}
              role="option"
              aria-selected={index === highlightedIndex}
              className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs aria-selected:bg-line"
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => {
                event.preventDefault()
                pick(option.ticker, 'click')
              }}
            >
              <span className="w-14 shrink-0 font-semibold text-ink">{option.ticker}</span>
              <span className="min-w-0 flex-1 truncate text-ink-muted">{option.name}</span>
              <span
                className="shrink-0 rounded px-1 py-px font-semibold tabular-nums text-white"
                style={{ backgroundColor: colorForChange(option.change, period) }}
              >
                {formatChange(option.change)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
