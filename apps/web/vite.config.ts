import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { z } from 'zod'

const devEnv = z.object({
  PORT: z.coerce.number().int().positive().default(8811),
})

const BUILD_TIMESTAMP_LENGTH = 16
const REPO_ROOT = resolve(import.meta.dirname, '../..')
const WEB_PACKAGE_JSON = resolve(import.meta.dirname, 'package.json')

function readAppVersion(): string {
  const parsed = JSON.parse(readFileSync(WEB_PACKAGE_JSON, 'utf8')) as { version?: string }
  return parsed.version?.trim() || '0.0.0'
}

function resolveGitCommit(): string {
  const fromEnv = (process.env.SOURCE_COMMIT || process.env.GIT_SHA || process.env.APP_COMMIT || '').trim()
  if (fromEnv) return fromEnv.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').trim()
  } catch {
    return ''
  }
}

export default defineConfig(({ mode }) => {
  const { PORT } = devEnv.parse(loadEnv(mode, REPO_ROOT, ''))
  const appVersion = readAppVersion()
  const appCommit = resolveGitCommit()
  const appBuiltAt = new Date().toISOString().slice(0, BUILD_TIMESTAMP_LENGTH)
  const appBuild = appCommit ? `${appVersion}+${appCommit}` : `${appVersion}@${appBuiltAt}`

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': resolve(import.meta.dirname, 'src'),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_COMMIT__: JSON.stringify(appCommit),
      __APP_BUILT_AT__: JSON.stringify(appBuiltAt),
      __APP_BUILD__: JSON.stringify(appBuild),
    },
    build: {
      outDir: resolve(REPO_ROOT, 'dist'),
      emptyOutDir: true,
    },
    server: {
      port: 5200,
      strictPort: true,
      proxy: { '/api': `http://localhost:${PORT}` },
    },
  }
})
