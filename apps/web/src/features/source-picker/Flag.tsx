import type { Market } from '@hypeinvest/contracts/universes'
import { marketInfo } from '@hypeinvest/contracts/universes'

const FLAG_URLS: Record<string, string> = import.meta.glob('/node_modules/flag-icons/flags/4x3/{ae,ar,au,be,br,ca,ch,cl,cn,co,cy,de,dk,ee,eg,es,eu,fi,fr,gb,gr,hk,hu,id,ie,il,in,is,it,jp,kr,kw,lt,lu,lv,ma,mx,my,ng,nl,no,nz,pe,ph,pk,pl,pt,qa,ro,rs,ru,sa,se,sg,sk,th,tr,tw,us,vn,za}.svg', {
  eager: true,
  import: 'default',
  query: '?url',
})

function flagUrlOf(market: Market): string | null {
  return FLAG_URLS[`/node_modules/flag-icons/flags/4x3/${marketInfo(market).flag}.svg`] ?? null
}

export function Flag({ market, className = 'h-3.5' }: { market: Market; className?: string }) {
  const url = flagUrlOf(market)
  if (!url) return <span aria-hidden="true" className={`aspect-[4/3] shrink-0 rounded-[2px] bg-line ${className}`} />
  return <img src={url} alt="" loading="lazy" className={`aspect-[4/3] shrink-0 rounded-[2px] object-cover ring-1 ring-white/10 ${className}`} />
}
