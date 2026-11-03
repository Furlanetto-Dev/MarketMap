import { z } from 'zod'

const optionalText = z.preprocess((value) => (value === '' ? undefined : value), z.string().min(1).optional())

const flag = z.enum(['true', 'false']).default('false').transform((value) => value === 'true')

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8811),
  BRAPI_TOKEN: optionalText,
  QUOTES_FAKE: flag,
  DATABASE_URL: optionalText,
})

const env = envSchema.parse(process.env)

export const config = {
  port: env.PORT,
  brapiToken: env.BRAPI_TOKEN,
  fakeQuotes: env.QUOTES_FAKE,
  databaseUrl: env.DATABASE_URL,
}
