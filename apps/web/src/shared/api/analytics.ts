import { EVENTS_PATH, SESSION_HEADER, SURFACE_HEADER } from '@hypeinvest/contracts/analytics'
import type { ClientEvent, ClientEventName, EventBatch, EventContext, EventProperties, Surface } from '@hypeinvest/contracts/analytics'
import { discordLaunch, isInsideDiscord } from '../../features/discord/launch'

const FLUSH_INTERVAL_MS = 5_000
const HEARTBEAT_INTERVAL_MS = 30_000
const MAX_EVENTS_PER_BATCH = 50
const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']

export const sessionId = crypto.randomUUID()

export const surface: Surface = isInsideDiscord() ? 'discord' : 'web'

let queue: ClientEvent[] = []
let context: EventContext = { universe: '', period: '', zoom: 1 }
let started = false

type NavigatorWithConnection = Navigator & { connection?: { effectiveType?: string } }

export function analyticsHeaders(): Record<string, string> {
  return { [SESSION_HEADER]: sessionId, [SURFACE_HEADER]: surface }
}

export function setAnalyticsContext(changes: Partial<EventContext>) {
  context = { ...context, ...changes }
}

export function track(name: ClientEventName, properties: EventProperties = {}) {
  queue.push({ name, at: Date.now(), context: { ...context }, properties })
  if (queue.length >= MAX_EVENTS_PER_BATCH) flushAnalytics()
}

function batchOf(events: ClientEvent[]): EventBatch {
  return { sessionId, surface, appBuild: __APP_BUILD__, discord: discordLaunch(), events }
}

function sendWithBeacon(body: string): boolean {
  return typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(EVENTS_PATH, new Blob([body], { type: 'application/json' }))
}

export function flushAnalytics({ leavingPage = false }: { leavingPage?: boolean } = {}) {
  while (queue.length > 0) {
    const body = JSON.stringify(batchOf(queue.splice(0, MAX_EVENTS_PER_BATCH)))
    if (leavingPage && sendWithBeacon(body)) continue
    void fetch(EVENTS_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined)
  }
}

function utmProperties(params: URLSearchParams): EventProperties {
  return Object.fromEntries(UTM_PARAMS.flatMap((name) => (params.get(name) ? [[name, params.get(name)]] : [])))
}

function sessionProperties(): EventProperties {
  const params = new URLSearchParams(window.location.search)
  return {
    path: window.location.pathname,
    referrer: document.referrer,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: `${window.screen.width}x${window.screen.height}`,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    pixel_ratio: window.devicePixelRatio,
    touch: navigator.maxTouchPoints > 0,
    connection: (navigator as NavigatorWithConnection).connection?.effectiveType ?? '',
    discord_platform: params.get('platform') ?? '',
    ...utmProperties(params),
  }
}

function isPageVisible(): boolean {
  return document.visibilityState === 'visible'
}

export function startAnalytics() {
  if (started) return
  started = true
  track('session_started', sessionProperties())
  setInterval(() => flushAnalytics(), FLUSH_INTERVAL_MS)
  setInterval(() => {
    if (isPageVisible()) track('heartbeat', { seconds: HEARTBEAT_INTERVAL_MS / 1000 })
  }, HEARTBEAT_INTERVAL_MS)
  document.addEventListener('visibilitychange', () => {
    track(isPageVisible() ? 'tab_visible' : 'tab_hidden')
    if (!isPageVisible()) flushAnalytics({ leavingPage: true })
  })
  window.addEventListener('pagehide', () => flushAnalytics({ leavingPage: true }))
}
