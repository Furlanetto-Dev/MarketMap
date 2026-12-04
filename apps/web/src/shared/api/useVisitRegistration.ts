import { useEffect } from 'react'
import { analyticsHeaders, track } from '@/shared/api/analytics'
import { fetchJson, messageOf } from '@/shared/api/api'
import { signInWithDiscord } from '@/features/discord/discord'
import { isInsideDiscord } from '@/features/discord/launch'

type ClientConfig = { discordClientId: string | null }

let registration: Promise<void> | null = null

async function registerVisit(): Promise<void> {
  if (isInsideDiscord()) {
    const { discordClientId } = await fetchJson<ClientConfig>('/api/client-config')
    if (discordClientId) await signInWithDiscord(discordClientId)
    return
  }
  await fetch('/api/visits', { method: 'POST', keepalive: true, headers: analyticsHeaders() })
}

function reportFailedRegistration(error: unknown) {
  console.warn(`Visita não registrada: ${messageOf(error)}`)
  if (isInsideDiscord()) track('discord_sign_in_failed', { message: messageOf(error) })
}

export function useVisitRegistration() {
  useEffect(() => {
    registration ??= registerVisit().catch(reportFailedRegistration)
  }, [])
}
