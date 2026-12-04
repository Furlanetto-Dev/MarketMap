import { isIP } from 'node:net'

const IPV4_MAPPED_IPV6_PREFIX = '::ffff:'

function withoutIpv4MappedPrefix(ip: string): string {
  const lowered = ip.toLowerCase()
  return lowered.startsWith(IPV4_MAPPED_IPV6_PREFIX) && lowered.includes('.')
    ? lowered.slice(IPV4_MAPPED_IPV6_PREFIX.length)
    : lowered
}

function forwardedHops(forwardedFor: string | undefined): string[] {
  return (forwardedFor ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter((hop) => hop !== '')
}

function validIp(candidate: string | null | undefined): string | null {
  if (!candidate) return null
  const ip = withoutIpv4MappedPrefix(candidate)
  return isIP(ip) === 0 ? null : ip
}

export function clientIpOf(
  forwardedFor: string | undefined,
  socketIp: string | null | undefined,
  trustedProxyHops: number,
): string | null {
  if (trustedProxyHops <= 0) return validIp(socketIp)
  const hops = forwardedHops(forwardedFor)
  return validIp(hops[hops.length - trustedProxyHops]) ?? validIp(socketIp)
}
