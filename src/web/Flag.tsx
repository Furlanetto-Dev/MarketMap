import type { Market } from '../shared/universes'

const US_STRIPE_ROWS = [0, 2, 4, 6, 8, 10, 12]

function UsFlag() {
  return (
    <>
      <rect width="19" height="13" fill="#fff" />
      {US_STRIPE_ROWS.map((row) => (
        <rect key={row} y={row} width="19" height="1" fill="#b22234" />
      ))}
      <rect width="7.6" height="7" fill="#3c3b6e" />
    </>
  )
}

function BrazilFlag() {
  return (
    <>
      <rect width="19" height="13" fill="#009c3b" />
      <polygon points="9.5,1.4 17.4,6.5 9.5,11.6 1.6,6.5" fill="#ffdf00" />
      <circle cx="9.5" cy="6.5" r="3.1" fill="#002776" />
    </>
  )
}

export function Flag({ market, className = 'h-3.5' }: { market: Market; className?: string }) {
  return (
    <svg viewBox="0 0 19 13" aria-hidden="true" className={`aspect-[19/13] shrink-0 rounded-[2px] ring-1 ring-white/10 ${className}`}>
      {market === 'us' ? <UsFlag /> : <BrazilFlag />}
    </svg>
  )
}
