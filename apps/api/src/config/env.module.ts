import { Global, Module } from '@nestjs/common'
import type { DynamicModule } from '@nestjs/common'
import { parseEnv } from './env.schema'
import type { AppEnv } from './env.schema'
import { APP_ENV, EnvService } from './env.service'

@Global()
@Module({})
export class EnvModule {
  static forRoot(overrides?: Partial<Record<string, string | undefined>>): DynamicModule {
    const env: AppEnv = parseEnv(overrides ? { ...process.env, ...overrides } : process.env)
    return {
      module: EnvModule,
      providers: [
        { provide: APP_ENV, useValue: env },
        EnvService,
      ],
      exports: [APP_ENV, EnvService],
    }
  }
}
