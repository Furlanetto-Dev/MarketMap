import { Logger } from '@nestjs/common'
import { API_DOCS_PATH, createNestApp } from '@/bootstrap'
import { EnvService } from '@/config/env.service'

async function main(): Promise<void> {
  const logger = new Logger('Bootstrap')
  const app = await createNestApp()
  const env = app.get(EnvService)

  await app.listen(env.port, env.host)
  const url = await app.getUrl()

  const dbStatus = env.databaseUrl ? 'Postgres configurado' : 'sem Postgres (DATABASE_URL vazia)'
  const docsStatus = env.apiDocs ? `Swagger em ${url}${API_DOCS_PATH}` : 'Swagger desligado'
  logger.log(`NestJS API no ar em ${url} (Fastify + Node ${process.version}; ${dbStatus}; ${docsStatus})`)
}

void main()
