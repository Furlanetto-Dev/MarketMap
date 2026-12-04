import { Global, Module } from '@nestjs/common'
import type { DynamicModule } from '@nestjs/common'
import { parseEnv } from '@/config/env.schema'
import type { AppEnv } from '@/config/env.schema'
import { APP_ENV, EnvService } from '@/config/env.service'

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
