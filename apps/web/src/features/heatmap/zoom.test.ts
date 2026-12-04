import { describe, expect, test } from 'bun:test'
import { matchTicker, searchMatches } from '@/features/search/stock-search-match'
import { IDENTITY_VIEW, cameraMovedBy, clampedView, contentPointAt, interpolatedView, viewFocusing, zoomedAround } from '@/features/heatmap/zoom'

const SIZE = { width: 1000, height: 800 }
const MAX_SCALE = 8

describe('zoom', () => {
  test('keeps the content under the cursor in place while zooming', () => {
    const anchor = { x: 700, y: 300 }
    const before = contentPointAt(IDENTITY_VIEW, anchor)
    const zoomed = zoomedAround(IDENTITY_VIEW, 3, anchor, SIZE, MAX_SCALE)
    expect(zoomed.scale).toBe(3)
    expect(contentPointAt(zoomed, anchor).x).toBeCloseTo(before.x)
    expect(contentPointAt(zoomed, anchor).y).toBeCloseTo(before.y)
  })

  test('never zooms past the limits nor shows space outside the map', () => {
    expect(zoomedAround(IDENTITY_VIEW, 0.2, { x: 0, y: 0 }, SIZE, MAX_SCALE)).toEqual(IDENTITY_VIEW)
    expect(zoomedAround(IDENTITY_VIEW, 100, { x: 500, y: 400 }, SIZE, MAX_SCALE).scale).toBe(MAX_SCALE)
    expect(clampedView({ scale: 2, offsetX: -50, offsetY: 5_000 }, SIZE, MAX_SCALE)).toEqual({ scale: 2, offsetX: 0, offsetY: 800 })
    expect(cameraMovedBy(IDENTITY_VIEW, { x: 300, y: 300 }, SIZE, MAX_SCALE)).toEqual(IDENTITY_VIEW)
  })

  test('animates from the start view to the target view', () => {
    const target = zoomedAround(IDENTITY_VIEW, 4, { x: 900, y: 700 }, SIZE, MAX_SCALE)
    expect(interpolatedView(IDENTITY_VIEW, target, 0, SIZE, MAX_SCALE)).toEqual(IDENTITY_VIEW)
    const end = interpolatedView(IDENTITY_VIEW, target, 1, SIZE, MAX_SCALE)
    expect(end.scale).toBeCloseTo(target.scale)
    expect(end.offsetX).toBeCloseTo(target.offsetX)
    expect(end.offsetY).toBeCloseTo(target.offsetY)
  })

  test('focuses a tiny tile so it fills a fraction of the viewport, centered', () => {
    const view = viewFocusing({ x0: 600, y0: 400, x1: 620, y1: 410 }, 0.25, SIZE, 64)
    expect(view.scale).toBeCloseTo(12.5)
    expect(contentPointAt(view, { x: 500, y: 400 }).x).toBeCloseTo(610)
    expect(contentPointAt(view, { x: 500, y: 400 }).y).toBeCloseTo(405)
  })
})

describe('matchTicker', () => {
  const options = [
    { ticker: 'PEAB3', name: 'PARTICIPACOES ALIANCA', change: null, marketCap: 1 },
    { ticker: 'PETR3', name: 'PETROBRAS', change: null, marketCap: 700 },
    { ticker: 'PETR4', name: 'PETROBRAS', change: null, marketCap: 700 },
    { ticker: 'VALE3', name: 'VALE', change: null, marketCap: 300 },
    { ticker: 'COGN3', name: 'COGNA EDUCAÇÃO S.A.', change: null, marketCap: 3 },
    { ticker: 'BRAP4', name: 'BRADESPAR', change: null, marketCap: 20 },
  ]

  test('prefers an exact ticker, then a ticker prefix, then a name match ignoring accents', () => {
    expect(matchTicker(options, 'petr4')).toBe('PETR4')
    expect(matchTicker(options, 'pet')).toBe('PETR3')
    expect(matchTicker(options, 'educacao')).toBe('COGN3')
    expect(matchTicker(options, 'xpto')).toBeNull()
    expect(matchTicker(options, '  ')).toBeNull()
  })

  test('lists a short ranked set of suggestions: ticker matches first, bigger companies first within a match kind', () => {
    expect(searchMatches(options, 'p', 2).map((option) => option.ticker)).toEqual(['PETR3', 'PETR4'])
    expect(searchMatches(options, 'p', 10).map((option) => option.ticker)).toEqual(['PETR3', 'PETR4', 'PEAB3', 'BRAP4'])
    expect(searchMatches(options, 'bras', 10).map((option) => option.ticker)).toEqual(['PETR3', 'PETR4'])
  })
})
