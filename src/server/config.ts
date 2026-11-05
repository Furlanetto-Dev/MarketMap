import { z } from 'zod'

const optionalText = z.preprocess((value) => (value === '' ? undefined : value), z.string().min(1).optional())

const flag = z.enum(['true', 'false']).default('false').transform((value) => value === 'true')

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8811),
  BRAPI_TOKEN: optionalText,
  QUOTES_FAKE: flag,
  DATABASE_URL: optionalText,
  DISCORD_CLIENT_ID: optionalText,
  DISCORD_CLIENT_SECRET: optionalText,
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  CLICKHOUSE_URL: optionalText,
  CLICKHOUSE_USER: optionalText,
  CLICKHOUSE_PASSWORD: optionalText,
  CLICKHOUSE_DATABASE: z.string().min(1).default('hypeinvest'),
  API_DOCS: flag,
})

const env = envSchema.parse(process.env)

export const config = {
  port: env.PORT,
  brapiToken: env.BRAPI_TOKEN,
  fakeQuotes: env.QUOTES_FAKE,
  databaseUrl: env.DATABASE_URL,
  discord: env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET ? { clientId: env.DISCORD_CLIENT_ID, clientSecret: env.DISCORD_CLIENT_SECRET } : null,
  trustedProxyHops: env.TRUSTED_PROXY_HOPS,
  clickhouse:
    env.CLICKHOUSE_URL && env.CLICKHOUSE_USER && env.CLICKHOUSE_PASSWORD
      ? { url: env.CLICKHOUSE_URL, user: env.CLICKHOUSE_USER, password: env.CLICKHOUSE_PASSWORD, database: env.CLICKHOUSE_DATABASE }
      : null,
  apiDocs: env.API_DOCS,
}
