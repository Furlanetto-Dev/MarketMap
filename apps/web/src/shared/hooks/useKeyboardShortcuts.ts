import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Point } from '../../features/heatmap/zoom'

export type ShortcutHandlers = {
  onEscape: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onPan: (direction: Point) => void
  onSearch: () => void
  onToggleHelp: () => void
}

const LARGE_PAN_MULTIPLIER = 3

const PAN_DIRECTIONS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)
}

function hasCommandModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers, mapShortcutsEnabled: boolean) {
  const handlersRef = useRef(handlers)
  const enabledRef = useRef(mapShortcutsEnabled)

  useLayoutEffect(() => {
    handlersRef.current = handlers
    enabledRef.current = mapShortcutsEnabled
  })

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return
      const current = handlersRef.current
      if (event.key === 'Escape') {
        current.onEscape()
        return
      }
      if (!enabledRef.current || hasCommandModifier(event)) return
      const direction = PAN_DIRECTIONS[event.key]
      if (direction) {
        event.preventDefault()
        const multiplier = event.shiftKey ? LARGE_PAN_MULTIPLIER : 1
        current.onPan({ x: direction.x * multiplier, y: direction.y * multiplier })
        return
      }
      const actions: Record<string, () => void> = {
        '+': current.onZoomIn,
        '=': current.onZoomIn,
        '-': current.onZoomOut,
        _: current.onZoomOut,
        '0': current.onReset,
        '/': current.onSearch,
        '?': current.onToggleHelp,
      }
      const action = actions[event.key]
      if (!action) return
      event.preventDefault()
      action()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])
}
