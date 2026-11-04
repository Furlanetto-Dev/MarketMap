import { useEffect, useState } from 'react'

const COMPACT_LAYOUT_QUERY = '(max-height: 480px)'

function matchesCompactLayout(): boolean {
  return window.matchMedia(COMPACT_LAYOUT_QUERY).matches
}

export function useCompactLayout(): boolean {
  const [compact, setCompact] = useState(matchesCompactLayout)
  useEffect(() => {
    const query = window.matchMedia(COMPACT_LAYOUT_QUERY)
    const update = () => setCompact(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return compact
}
