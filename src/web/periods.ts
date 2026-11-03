import type { Period, Universe } from '../shared/heatmap'

export const PERIOD_LABELS: Record<Period, string> = {
  '1d': '1D',
  '30d': '30D',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tudo',
}

export const PERIOD_DESCRIPTIONS: Record<Period, string> = {
  '1d': 'no dia',
  '30d': 'em 30 dias',
  ytd: 'no ano',
  '1y': 'em 12 meses',
  all: 'no histórico todo',
}

export const UNIVERSE_LABELS: Record<Universe, string> = {
  ibov: 'Ibovespa',
  b3: 'B3',
}

export const UNIVERSE_SIZE_DESCRIPTIONS: Record<Universe, string> = {
  ibov: 'tamanho = peso no índice',
  b3: 'tamanho = valor de mercado',
}
