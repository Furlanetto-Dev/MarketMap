import type { DiscordLaunch } from '@hypeinvest/contracts/analytics'

const DISCORD_FRAME_PARAM = 'frame_id'

function launchParams(): URLSearchParams {
  return new URLSearchParams(window.location.search)
}

export function isInsideDiscord(): boolean {
  return launchParams().has(DISCORD_FRAME_PARAM)
}

export function discordLaunch(): DiscordLaunch | null {
  if (!isInsideDiscord()) return null
  const params = launchParams()
  return { guildId: params.get('guild_id'), channelId: params.get('channel_id'), instanceId: params.get('instance_id') }
}
