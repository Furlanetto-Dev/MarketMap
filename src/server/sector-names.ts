const OTHER_SECTOR = 'Outros'

const SECTOR_NAMES: Record<string, string> = {
  'Retail Trade': 'Varejo',
  'Energy Minerals': 'Petróleo, gás e carvão',
  'Health Services': 'Serviços de saúde',
  Utilities: 'Utilidade pública',
  Finance: 'Financeiro',
  'Consumer Services': 'Serviços ao consumidor',
  'Consumer Non-Durables': 'Consumo não duráveis',
  'Non-Energy Minerals': 'Mineração',
  'Commercial Services': 'Serviços comerciais',
  'Distribution Services': 'Distribuição',
  Transportation: 'Transporte',
  'Technology Services': 'Serviços de tecnologia',
  'Process Industries': 'Indústria de transformação',
  Communications: 'Comunicações',
  'Producer Manufacturing': 'Bens industriais',
  'Electronic Technology': 'Tecnologia eletrônica',
  'Industrial Services': 'Serviços industriais',
  'Health Technology': 'Tecnologia em saúde',
  'Consumer Durables': 'Consumo duráveis',
  Miscellaneous: 'Diversos',
  Government: 'Governo',
}

export function sectorName(raw: string | null | undefined): string {
  const trimmed = raw?.trim()
  return (trimmed && SECTOR_NAMES[trimmed]) || OTHER_SECTOR
}
