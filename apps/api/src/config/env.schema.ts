import { isUniverse } from '@hypeinvest/contracts'
import type { Universe } from '@hypeinvest/contracts'
import { z } from 'zod'

const DEFAULT_WARMER_TOP_UNIVERSES = 5
const DEFAULT_WARMER_INTERVAL_MS = 45_000
const DEFAULT_WARMER_SEED_UNIVERSES = 'b3,sp500,nasdaq100'

const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value)

const optionalText = z.preprocess(emptyToUndefined, z.string().min(1).optional())

const positiveIntWithDefault = (fallback: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(fallback))

const nonNegativeIntWithDefault = (fallback: number) =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).default(fallback))

const booleanFlag = z.preprocess(
  emptyToUndefined,
  z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
)

export const envSchema = z.object({
  NODE_ENV: z.preprocess(emptyToUndefined, z.enum(['development', 'test', 'production']).default('development')),
  PORT: positiveIntWithDefault(8811),
  HOST: z.preprocess(emptyToUndefined, z.string().min(1).default('0.0.0.0')),
  BRAPI_TOKEN: optionalText,
  QUOTES_FAKE: booleanFlag,
  DATABASE_URL: optionalText,
  DISCORD_CLIENT_ID: optionalText,
  DISCORD_CLIENT_SECRET: optionalText,
  TRUSTED_PROXY_HOPS: nonNegativeIntWithDefault(0),
  CLICKHOUSE_URL: optionalText,
  CLICKHOUSE_USER: optionalText,
  CLICKHOUSE_PASSWORD: optionalText,
  CLICKHOUSE_DATABASE: z.preprocess(emptyToUndefined, z.string().min(1).default('hypeinvest')),
  API_DOCS: booleanFlag,
  THROTTLE_TTL_MS: positiveIntWithDefault(60_000),
  THROTTLE_LIMIT: positiveIntWithDefault(120),
  CORS_ORIGIN: optionalText,
  WEB_DIST_DIR: optionalText,
  WARMER_TOP_UNIVERSES: nonNegativeIntWithDefault(DEFAULT_WARMER_TOP_UNIVERSES),
  WARMER_INTERVAL_MS: positiveIntWithDefault(DEFAULT_WARMER_INTERVAL_MS),
  WARMER_SEED_UNIVERSES: z.preprocess(emptyToUndefined, z.string().min(1).default(DEFAULT_WARMER_SEED_UNIVERSES)),
})

export type RawEnv = z.infer<typeof envSchema>

export type DiscordConfig = {
  clientId: string
  clientSecret: string
}

export type ClickHouseConfig = {
  url: string
  user: string
  password: string
  database: string
}

export type WarmerConfig = {
  topUniverses: number
  intervalMs: number
  seedUniverses: Universe[]
}

export type AppEnv = {
  nodeEnv: RawEnv['NODE_ENV']
  port: number
  host: string
  brapiToken: string | undefined
  fakeQuotes: boolean
  databaseUrl: string | undefined
  discord: DiscordConfig | null
  trustedProxyHops: number
  clickhouse: ClickHouseConfig | null
  apiDocs: boolean
  throttle: {
    ttlMs: number
    limit: number
  }
  corsOrigin: string | undefined
  webDistDir: string | undefined
  warmer: WarmerConfig
}

function parseSeedUniverses(raw: string): Universe[] {
  const unique = new Set<Universe>()
  for (const part of raw.split(',')) {
    const candidate = part.trim()
    if (candidate && isUniverse(candidate)) unique.add(candidate)
  }
  return [...unique]
}

export function parseEnv(source: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    const fields = result.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`).join('; ')
    throw new Error(`Invalid environment configuration: ${fields}`)
  }

  const env = result.data
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    host: env.HOST,
    brapiToken: env.BRAPI_TOKEN,
    fakeQuotes: env.QUOTES_FAKE,
    databaseUrl: env.DATABASE_URL,
    discord:
      env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
        ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET }
        : null,
    trustedProxyHops: env.TRUSTED_PROXY_HOPS,
    clickhouse:
      env.CLICKHOUSE_URL && env.CLICKHOUSE_USER && env.CLICKHOUSE_PASSWORD
        ? {
            url: env.CLICKHOUSE_URL,
            user: env.CLICKHOUSE_USER,
            password: env.CLICKHOUSE_PASSWORD,
            database: env.CLICKHOUSE_DATABASE,
          }
        : null,
    apiDocs: env.API_DOCS,
    throttle: {
      ttlMs: env.THROTTLE_TTL_MS,
      limit: env.THROTTLE_LIMIT,
    },
    corsOrigin: env.CORS_ORIGIN,
    webDistDir: env.WEB_DIST_DIR,
    warmer: {
      topUniverses: env.WARMER_TOP_UNIVERSES,
      intervalMs: env.WARMER_INTERVAL_MS,
      seedUniverses: parseSeedUniverses(env.WARMER_SEED_UNIVERSES),
    },
  }
}
