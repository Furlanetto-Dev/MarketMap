import { useEffect } from 'react'
import { fetchJson, messageOf } from './api'
import { isInsideDiscord, signInWithDiscord } from './discord'

type ClientConfig = { discordClientId: string | null }

let registration: Promise<void> | null = null

async function registerVisit(): Promise<void> {
  if (isInsideDiscord()) {
    const { discordClientId } = await fetchJson<ClientConfig>('/api/client-config')
    if (discordClientId) await signInWithDiscord(discordClientId)
    return
  }
  await fetch('/api/visits', { method: 'POST', keepalive: true })
}

export function useVisitRegistration() {
  useEffect(() => {
    registration ??= registerVisit().catch((error: unknown) => console.warn(`Visita não registrada: ${messageOf(error)}`))
  }, [])
}
