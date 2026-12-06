import { Inject, Injectable } from '@nestjs/common'
import type { AppEnv } from '@/config/env.schema'

export const APP_ENV = Symbol('APP_ENV')

@Injectable()
export class EnvService {
  constructor(@Inject(APP_ENV) private readonly values: AppEnv) {}

  get all(): AppEnv {
    return this.values
  }

  get nodeEnv() {
    return this.values.nodeEnv
  }

  get port() {
    return this.values.port
  }

  get host() {
    return this.values.host
  }

  get brapiToken() {
    return this.values.brapiToken
  }

  get fakeQuotes() {
    return this.values.fakeQuotes
  }

  get databaseUrl() {
    return this.values.databaseUrl
  }

  get discord() {
    return this.values.discord
  }

  get trustedProxyHops() {
    return this.values.trustedProxyHops
  }

  get clickhouse() {
    return this.values.clickhouse
  }

  get apiDocs() {
    return this.values.apiDocs
  }

  get throttle() {
    return this.values.throttle
  }

  get corsOrigin() {
    return this.values.corsOrigin
  }

  get webDistDir() {
    return this.values.webDistDir
  }

  get warmer() {
    return this.values.warmer
  }
}
