import type { Period } from '@hypeinvest/contracts/heatmap'
import type { SizeMeasure } from '@hypeinvest/contracts/universes'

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

export const SIZE_DESCRIPTIONS: Record<SizeMeasure, string> = {
  'index-weight': 'tamanho = peso no índice',
  'market-cap': 'tamanho = valor de mercado',
}
