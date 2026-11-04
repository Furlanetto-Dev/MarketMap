import { postJson } from './api'

const DISCORD_FRAME_PARAM = 'frame_id'

export function isInsideDiscord(): boolean {
  return new URLSearchParams(window.location.search).has(DISCORD_FRAME_PARAM)
}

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
  const { accessToken } = await postJson<{ accessToken: string }>('/api/discord/token', { code, guildId: sdk.guildId })
  await sdk.commands.authenticate({ access_token: accessToken })
}
