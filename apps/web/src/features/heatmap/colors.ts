import type { Period } from '@hypeinvest/contracts/heatmap'

type Rgb = readonly [number, number, number]

const COLOR_STOPS: ReadonlyArray<readonly [number, Rgb]> = [
  [-1, [246, 53, 56]],
  [-2 / 3, [191, 64, 69]],
  [-1 / 3, [139, 68, 78]],
  [0, [65, 69, 84]],
  [1 / 3, [53, 118, 78]],
  [2 / 3, [47, 158, 79]],
  [1, [48, 204, 90]],
]

const MISSING_CHANGE_COLOR = 'rgb(43 47 56)'

export const RISING_COLOR = 'rgb(48 204 90)'
export const FALLING_COLOR = 'rgb(246 53 56)'

const SCALE_LIMIT_PERCENT: Record<Period, number> = {
  '1d': 3,
  '30d': 10,
  ytd: 25,
  '1y': 40,
  all: 300,
}

function cssRgb([red, green, blue]: Rgb): string {
  return `rgb(${Math.round(red)} ${Math.round(green)} ${Math.round(blue)})`
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [from[0] + (to[0] - from[0]) * amount, from[1] + (to[1] - from[1]) * amount, from[2] + (to[2] - from[2]) * amount]
}

function logReturn(changePercent: number): number {
  return Math.log1p(changePercent / 100)
}

function scalePosition(changePercent: number, period: Period): number {
  const position = logReturn(changePercent) / logReturn(SCALE_LIMIT_PERCENT[period])
  return Math.max(-1, Math.min(1, position))
}

export function colorForChange(changePercent: number | null, period: Period): string {
  if (changePercent === null) return MISSING_CHANGE_COLOR
  const position = scalePosition(changePercent, period)
  for (let index = 1; index < COLOR_STOPS.length; index++) {
    const [upperAt, upperColor] = COLOR_STOPS[index]!
    if (position <= upperAt) {
      const [lowerAt, lowerColor] = COLOR_STOPS[index - 1]!
      return cssRgb(mix(lowerColor, upperColor, (position - lowerAt) / (upperAt - lowerAt)))
    }
  }
  return cssRgb(COLOR_STOPS[COLOR_STOPS.length - 1]![1])
}

export function scaleBounds(period: Period): { lower: number; upper: number } {
  const upper = SCALE_LIMIT_PERCENT[period]
  return { lower: (1 / (1 + upper / 100) - 1) * 100, upper }
}

export function changeScaleGradient(): string {
  const stops = COLOR_STOPS.map(([at, color]) => `${cssRgb(color)} ${((at + 1) / 2) * 100}%`)
  return `linear-gradient(to right, ${stops.join(', ')})`
}
