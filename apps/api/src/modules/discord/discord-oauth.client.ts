import { Logger } from '@nestjs/common'
import { z } from 'zod'
import type { Fetcher } from '../../common/http/provider-http'
import { messageOf, readJson, requestProvider } from '../../common/http/provider-http'

const PROVIDER_LABEL = 'Discord'
const DISCORD_API = 'https://discord.com/api'
const REQUEST_TIMEOUT_MS = 10_000

export type DiscordCredentials = { clientId: string; clientSecret: string }

export type DiscordIdentity = {
  userId: string
  username: string
  globalName: string | null
  guildId: string | null
  guildNick: string | null
}

export const discordTokenRequestSchema = z.object({
  code: z.string().min(1),
  guildId: z
    .string()
    .regex(/^\d{5,25}$/)
    .nullish(),
  sessionId: z.uuid().nullish(),
})

const tokenResponse = z.object({ access_token: z.string().min(1) })

const discordUser = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  global_name: z.string().nullish(),
})

const guildMember = z.object({ nick: z.string().nullish() })

function bearer(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` }
}

export async function exchangeDiscordCode(
  fetcher: Fetcher,
  { clientId, clientSecret }: DiscordCredentials,
  code: string,
): Promise<string> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, `${DISCORD_API}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
    }),
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  const parsed = tokenResponse.safeParse(await readJson(response, PROVIDER_LABEL))
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada ao trocar o código`)
  return parsed.data.access_token
}

async function guildNickOf(fetcher: Fetcher, accessToken: string, guildId: string, logger?: Pick<Logger, 'warn'>): Promise<string | null> {
  try {
    const url = `${DISCORD_API}/users/@me/guilds/${encodeURIComponent(guildId)}/member`
    const response = await requestProvider(fetcher, PROVIDER_LABEL, url, {
      headers: bearer(accessToken),
      timeoutMs: REQUEST_TIMEOUT_MS,
    })
    const parsed = guildMember.safeParse(await readJson(response, PROVIDER_LABEL))
    return parsed.success ? (parsed.data.nick ?? null) : null
  } catch (error) {
    const msg = `Apelido no servidor ${guildId} indisponível: ${messageOf(error)}`
    if (logger) logger.warn(msg)
    else console.warn(msg)
    return null
  }
}

export async function fetchDiscordIdentity(
  fetcher: Fetcher,
  accessToken: string,
  guildId: string | null,
  logger?: Pick<Logger, 'warn'>,
): Promise<DiscordIdentity> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, `${DISCORD_API}/users/@me`, {
    headers: bearer(accessToken),
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  const user = discordUser.safeParse(await readJson(response, PROVIDER_LABEL))
  if (!user.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada do usuário`)
  return {
    userId: user.data.id,
    username: user.data.username,
    globalName: user.data.global_name ?? null,
    guildId,
    guildNick: guildId ? await guildNickOf(fetcher, accessToken, guildId, logger) : null,
  }
}
