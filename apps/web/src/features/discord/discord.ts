import { sessionId } from '../../shared/api/analytics'
import { postJson } from '../../shared/api/api'

export async function signInWithDiscord(clientId: string): Promise<void> {
  const { DiscordSDK } = await import('@discord/embedded-app-sdk')
  const sdk = new DiscordSDK(clientId)
  await sdk.ready()
  const { code } = await sdk.commands.authorize({
    client_id: clientId,
    response_type: 'code',
    state: '',
    prompt: 'none',
    scope: ['identify', 'guilds.members.read'],
  })
  const { accessToken } = await postJson<{ accessToken: string }>('/api/discord/token', { code, guildId: sdk.guildId, sessionId })
  await sdk.commands.authenticate({ access_token: accessToken })
}
