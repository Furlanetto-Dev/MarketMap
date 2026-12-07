import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export type AppVersionInfo = {
  version: string
  commit: string | null
  builtAt: string | null
}

type BuildMetaFile = {
  commit?: unknown
  builtAt?: unknown
}

const PACKAGE_JSON_PATH = resolve(__dirname, '../../../package.json')
const BUILD_META_PATH = resolve(__dirname, '../../build-meta.json')

function shortCommit(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed.slice(0, 7) : null
}

function isoString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed.length > 0 ? trimmed : null
}

function readPackageVersion(path: string): string {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' && parsed.version.trim() !== '' ? parsed.version.trim() : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function readBuildMeta(path: string): { commit: string | null; builtAt: string | null } {
  if (!existsSync(path)) return { commit: null, builtAt: null }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as BuildMetaFile
    return {
      commit: shortCommit(parsed.commit),
      builtAt: isoString(parsed.builtAt),
    }
  } catch {
    return { commit: null, builtAt: null }
  }
}

export function resolveAppVersionInfo(
  env: Record<string, string | undefined> = process.env,
  paths: { packageJsonPath?: string; buildMetaPath?: string } = {},
): AppVersionInfo {
  const version = readPackageVersion(paths.packageJsonPath ?? PACKAGE_JSON_PATH)
  const fileMeta = readBuildMeta(paths.buildMetaPath ?? BUILD_META_PATH)
  const commit =
    shortCommit(env.APP_COMMIT) ??
    shortCommit(env.SOURCE_COMMIT) ??
    shortCommit(env.GIT_SHA) ??
    shortCommit(env.COMMIT_SHA) ??
    fileMeta.commit
  const builtAt = isoString(env.APP_BUILT_AT) ?? fileMeta.builtAt
  return { version, commit, builtAt }
}

let cachedInfo: AppVersionInfo | null = null

export function appVersionInfo(): AppVersionInfo {
  cachedInfo ??= resolveAppVersionInfo()
  return cachedInfo
}
