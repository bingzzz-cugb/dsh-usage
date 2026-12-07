import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, resolve as pathResolve } from 'node:path'

export type AgyWindowDto = {
  remainingPercent: number
  resetsAt: number | null
}

export type AgyGroupDto = {
  fiveHour: AgyWindowDto | null
  weekly: AgyWindowDto | null
}

export type AgyQuotaGroupsDto = {
  gemini: AgyGroupDto | null
  claude: AgyGroupDto | null
}

export type AgyQuotaValueDto = {
  status: 'ready' | 'signed-out' | 'disabled' | 'unavailable'
  stale: boolean
  fetchedAt: number | null
  groups: AgyQuotaGroupsDto | null
}

export type AgyQuotaEnvelopeDto = {
  ok: true
  value: AgyQuotaValueDto
}

export type AgyCliExecResult = {
  stdout: string
  stderr: string
  exitCode: number | null
}

export type ParsedAgyCliUsage =
  | { status: 'ready'; gemini: AgyGroupDto | null; claude: AgyGroupDto | null }
  | { status: 'signed-out'; gemini: null; claude: null }
  | { status: 'unavailable'; gemini: null; claude: null }

export const AGY_CACHE_TTL_MS = 10 * 60 * 1000
export const AGY_ERROR_TTL_MS = 60 * 1000
export const AGY_EXEC_TIMEOUT_MS = 20_000
export const BINARY_ENV_VAR = 'DSH_ANTIGRAVITY_ACP_BIN'
/**
 * The Gem view owns its own switch. It used to read the Antigravity ACP settings written by the
 * chat-subscription plugin, which made "switch to another Gemini plugin" look like "turn the quota
 * card off": disabling that ACP line (enabled:false) also silently disabled this view.
 *
 * Own file: <dsh>/storages/dsh-usage-gem-quota.json — { "enabled": boolean, "binaryPath": string }
 *   missing or unparsable -> enabled, no configured binary
 * Legacy file: <dsh>/storages/antigravity-acp-settings.json — only its binaryPath is still honoured
 *   as a hint; its enabled flag never gates this view.
 */
export const GEM_QUOTA_SETTINGS_FILE = 'dsh-usage-gem-quota.json'
export const LEGACY_ACP_SETTINGS_FILE = 'antigravity-acp-settings.json'

const AUTH_FAILURE_RE = /\b(?:not\s+(?:signed|logged)\s+in|please\s+(?:sign|log)\s+in|agy\s+(?:acp\s+--)?login|unauthenticated|authentication\s+required|login\s+required)\b/i

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function parseResetSeconds(value: unknown): number | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const ms = Date.parse(trimmed)
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null
  }
  if (finiteNumber(value) && value > 0) {
    return Math.floor(value >= 100_000_000_000 ? value / 1000 : value)
  }
  return null
}

function classifyWindow(bucket: Record<string, unknown>): 'fiveHour' | 'weekly' | null {
  const win = typeof bucket.window === 'string' ? bucket.window.trim().toLowerCase() : ''
  if (win === '5h') return 'fiveHour'
  if (win === 'weekly') return 'weekly'
  const id = typeof bucket.id === 'string' ? bucket.id.trim().toLowerCase() : ''
  if (id.endsWith('-5h')) return 'fiveHour'
  if (id.endsWith('-weekly')) return 'weekly'
  return null
}

function classifyGroup(group: Record<string, unknown>, bucket: Record<string, unknown>): 'gemini' | 'claude' | null {
  const id = typeof bucket.id === 'string' ? bucket.id.trim().toLowerCase() : ''
  if (id.startsWith('gemini-')) return 'gemini'
  if (id.startsWith('3p-') || id.startsWith('claude-')) return 'claude'
  const name = typeof group.name === 'string' ? group.name : ''
  if (/\bgemini\b/i.test(name)) return 'gemini'
  if (/\b(?:claude|anthropic|3p|gpt)\b/i.test(name)) return 'claude'
  return null
}

function parseJsonObject(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim()
  if (!trimmed) return null
  try {
    return record(JSON.parse(trimmed))
  } catch {
    const lines = trimmed.split(/\r?\n/)
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim()
      if (line.startsWith('{') && line.endsWith('}')) {
        try { return record(JSON.parse(line)) } catch { /* continue */ }
      }
    }
    return null
  }
}

/**
 * Parse the stdout/stderr of `agy -p "/usage" --output-format json`.
 * Never fabricates 0% from missing/corrupt fields; detects explicit sign-out messages.
 */
export function parseAgyCliUsage(exec: AgyCliExecResult): ParsedAgyCliUsage {
  const parsed = parseJsonObject(exec.stdout)
  const diagParts = [
    typeof parsed?.error === 'string' ? parsed.error : '',
    typeof parsed?.message === 'string' ? parsed.message : '',
    typeof parsed?.response === 'string' ? parsed.response : '',
    exec.stderr,
    parsed ? '' : exec.stdout,
  ].filter(Boolean).join('\n')

  if (exec.exitCode !== 0 || !parsed || parsed.status !== 'SUCCESS') {
    if (AUTH_FAILURE_RE.test(diagParts)) return { status: 'signed-out', gemini: null, claude: null }
    return { status: 'unavailable', gemini: null, claude: null }
  }

  const command = record(parsed.command)
  const data = record(command?.data)
  if (!data || !Array.isArray(data.groups)) {
    if (AUTH_FAILURE_RE.test(diagParts)) return { status: 'signed-out', gemini: null, claude: null }
    return { status: 'unavailable', gemini: null, claude: null }
  }

  const bucketsByGroup: Record<'gemini' | 'claude', AgyGroupDto> = {
    gemini: { fiveHour: null, weekly: null },
    claude: { fiveHour: null, weekly: null },
  }

  for (const rawGroup of data.groups) {
    const group = record(rawGroup)
    if (!group || !Array.isArray(group.buckets)) continue
    for (const rawBucket of group.buckets) {
      const bucket = record(rawBucket)
      if (!bucket || !finiteNumber(bucket.remaining_fraction)) continue
      const groupKey = classifyGroup(group, bucket)
      const winKey = classifyWindow(bucket)
      if (!groupKey || !winKey) continue
      if (bucketsByGroup[groupKey][winKey] !== null) continue
      const remainingPercent = Math.round(Math.max(0, Math.min(100, bucket.remaining_fraction * 100)))
      const resetsAt = parseResetSeconds(bucket.reset_time)
      bucketsByGroup[groupKey][winKey] = { remainingPercent, resetsAt }
    }
  }

  const gemini = bucketsByGroup.gemini.fiveHour || bucketsByGroup.gemini.weekly ? bucketsByGroup.gemini : null
  const claude = bucketsByGroup.claude.fiveHour || bucketsByGroup.claude.weekly ? bucketsByGroup.claude : null
  if (!gemini && !claude) return { status: 'unavailable', gemini: null, claude: null }
  return { status: 'ready', gemini, claude }
}

export async function readAntigravitySettings(
  filePath: string,
  readFileFn: (path: string) => Promise<string> = p => readFile(p, 'utf8'),
): Promise<{ enabled: boolean; binaryPath: string | null }> {
  try {
    const raw = await readFileFn(filePath)
    const clean = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
    const doc = record(JSON.parse(clean))
    if (!doc) return { enabled: true, binaryPath: null }
    const enabled = doc.enabled === false ? false : true
    const binaryPath = typeof doc.binaryPath === 'string' && doc.binaryPath.trim() !== ''
      ? doc.binaryPath.trim()
      : null
    return { enabled, binaryPath }
  } catch {
    return { enabled: true, binaryPath: null }
  }
}

export type GemQuotaSettings = {
  enabled: boolean
  binaryPath: string | null
  legacyBinaryPath: string | null
}

/**
 * Reads the view's own settings plus the legacy ACP settings file.
 * The legacy file contributes a binary hint only — its `enabled` flag is deliberately ignored so the
 * chat-subscription plugin can be disabled (or uninstalled) without taking this view down with it.
 */
export async function readGemQuotaSettings(
  ownPath: string,
  legacyPath: string,
  readFileFn: (path: string) => Promise<string> = p => readFile(p, 'utf8'),
): Promise<GemQuotaSettings> {
  const own = await readAntigravitySettings(ownPath, readFileFn)
  const legacy = await readAntigravitySettings(legacyPath, readFileFn)
  return { enabled: own.enabled, binaryPath: own.binaryPath, legacyBinaryPath: legacy.binaryPath }
}

export function candidateAgyPaths(
  configured: string | null,
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform,
  secondary: string | null = null,
): string[] {
  const list: string[] = []
  if (configured) list.push(configured)
  if (secondary) list.push(secondary)
  const fromEnv = env[BINARY_ENV_VAR]?.trim()
  if (fromEnv) list.push(fromEnv)
  if (platform === 'win32') {
    list.push(pathResolve(home, '.gemini', 'bin', 'agy.exe'))
    list.push(pathResolve(home, 'AppData', 'Local', 'Programs', 'Antigravity', 'bin', 'agy.exe'))
  } else {
    list.push(pathResolve(home, '.gemini', 'bin', 'agy'))
    list.push('/usr/local/bin/agy')
  }
  return list
}

export async function resolveAgyBinary(
  configured: string | null,
  options: {
    env?: NodeJS.ProcessEnv
    home?: string
    platform?: NodeJS.Platform
    isFileFn?: (path: string) => Promise<boolean>
    /** Lower-priority configured path (legacy ACP settings), probed after `configured`. */
    secondaryConfigured?: string | null
  } = {},
): Promise<string> {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const platform = options.platform ?? process.platform
  const isFile = options.isFileFn ?? (async (p: string) => {
    try { return (await stat(p)).isFile() } catch { return false }
  })

  for (const candidate of candidateAgyPaths(configured, env, home, platform, options.secondaryConfigured ?? null)) {
    if (await isFile(candidate)) return candidate
  }
  return platform === 'win32' ? 'agy.exe' : 'agy'
}

/**
 * Candidate `last_check.timestamp` locations that agy's internal auto-updater reads for its
 * `< 15m` fast-path skip. Refreshing both root and `updater/` keeps the check independent of
 * agy's per-platform layout.
 */
export function agyUpdateCheckPaths(
  env: NodeJS.ProcessEnv = process.env,
  home?: string,
): string[] {
  const explicit = env.ANTIGRAVITY_APP_DATA_DIR?.trim()
  let appData = explicit || ''
  if (!appData) {
    const geminiHome = env.GEMINI_CLI_HOME?.trim()
    if (geminiHome) appData = pathResolve(geminiHome, 'antigravity-cli')
  }
  if (!appData) {
    const resolvedHome = home?.trim() || env.HOME?.trim() || env.USERPROFILE?.trim() || homedir()
    if (!resolvedHome) return []
    appData = pathResolve(resolvedHome, '.gemini', 'antigravity-cli')
  }
  return [
    pathResolve(appData, 'last_check.timestamp'),
    pathResolve(appData, 'updater', 'last_check.timestamp'),
  ]
}

/**
 * Refresh agy's update-check timestamps before spawning `agy.exe` so its internal `--bg-updater`
 * child (which allocates a visible Windows console outside the parent's `windowsHide`) is never
 * spawned when `last_check.timestamp` is older than 15 minutes. Best-effort: never throws.
 */
export function preemptAgyAutoUpdate(
  options: { env?: NodeJS.ProcessEnv; home?: string; now?: number } = {},
): void {
  const env = options.env ?? process.env
  const seconds = Math.floor((options.now ?? Date.now()) / 1000)
  for (const stampPath of agyUpdateCheckPaths(env, options.home)) {
    try {
      mkdirSync(dirname(stampPath), { recursive: true })
      if (!existsSync(stampPath)) writeFileSync(stampPath, '')
      utimesSync(stampPath, seconds, seconds)
    } catch {
      // Best-effort: a read-only directory or permission error must never break quota reads.
    }
  }
}

/**
 * Spawn options for the agy CLI.
 *
 * The black box that flashed on Gem refreshes has two independent causes on Windows:
 * 1. `detached: true` (DETACHED_PROCESS) causes the CUI child to allocate a new console, which
 *    Windows Terminal shows (~286 ms). `windowsHide: true` (CREATE_NO_WINDOW) keeps the child's
 *    own console headless.
 * 2. Even with `windowsHide: true`, agy itself spawns a `--bg-updater` -> `agy --version` child
 *    whenever `last_check.timestamp` is >= 15 minutes old, and that grandchild allocates a visible
 *    console. Refreshing `last_check.timestamp` via `preemptAgyAutoUpdate()` plus passing quiet
 *    headless env vars prevents that grandchild chain from being created.
 */
export function agySpawnOptions(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): {
  timeout: number
  maxBuffer: number
  windowsHide: boolean
  env: NodeJS.ProcessEnv
} {
  void platform
  return {
    timeout: AGY_EXEC_TIMEOUT_MS,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...env,
      AGY_CLI_DISABLE_AUTO_UPDATE: env.AGY_CLI_DISABLE_AUTO_UPDATE ?? '1',
      AGY_CLI_INTERACTIVE_HEADLESS: env.AGY_CLI_INTERACTIVE_HEADLESS ?? '1',
      AGY_CLI_NONINTERACTIVE_HEADLESS: env.AGY_CLI_NONINTERACTIVE_HEADLESS ?? '1',
      BROWSER: env.BROWSER ?? 'none',
      CI: env.CI ?? '1',
    },
  }
}

export function defaultRunAgy(
  binary: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; home?: string; now?: number; platform?: NodeJS.Platform } = {},
): Promise<AgyCliExecResult> {
  const env = options.env ?? process.env
  preemptAgyAutoUpdate({ env, home: options.home, now: options.now })
  return new Promise(resolve => {
    execFile(binary, args, agySpawnOptions(options.platform, env), (err, stdout, stderr) => {
      if (err) {
        const code = typeof (err as any).code === 'number' ? (err as any).code : 1
        resolve({
          stdout: typeof stdout === 'string' ? stdout : '',
          stderr: [typeof stderr === 'string' ? stderr : '', String(err.message ?? err)].filter(Boolean).join('\n'),
          exitCode: code,
        })
        return
      }
      resolve({
        stdout: typeof stdout === 'string' ? stdout : '',
        stderr: typeof stderr === 'string' ? stderr : '',
        exitCode: 0,
      })
    })
  })
}

export type AgyQuotaServiceOptions = {
  now?: () => number
  ttlMs?: number
  errorTtlMs?: number
  home?: () => string
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  /** The view's own switch file (<dsh>/storages/dsh-usage-gem-quota.json). */
  settingsPath?: () => string
  /** Legacy ACP settings file — binary hint only, its enabled flag is ignored. */
  legacySettingsPath?: () => string
  readFileFn?: (path: string) => Promise<string>
  isFileFn?: (path: string) => Promise<boolean>
  runAgyFn?: (binary: string, args: string[]) => Promise<AgyCliExecResult>
}

export function createAgyQuotaService(options: AgyQuotaServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttlMs = options.ttlMs ?? AGY_CACHE_TTL_MS
  const errorTtlMs = options.errorTtlMs ?? AGY_ERROR_TTL_MS
  const home = options.home ?? homedir
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const settingsPath = options.settingsPath ?? (() => pathResolve(home(), '.dsh', 'storages', GEM_QUOTA_SETTINGS_FILE))
  const legacySettingsPath = options.legacySettingsPath ?? (() => pathResolve(home(), '.dsh', 'storages', LEGACY_ACP_SETTINGS_FILE))

  let cached: { envelope: AgyQuotaEnvelopeDto; at: number; ttl: number } | null = null
  let lastGood: { groups: AgyQuotaGroupsDto; fetchedAt: number } | null = null
  let inflight: Promise<AgyQuotaEnvelopeDto> | null = null

  async function read(force = false): Promise<AgyQuotaEnvelopeDto> {
    const settings = await readGemQuotaSettings(settingsPath(), legacySettingsPath(), options.readFileFn)
    if (!settings.enabled) {
      return {
        ok: true,
        value: { status: 'disabled', stale: false, fetchedAt: null, groups: null },
      }
    }

    if (!force && cached && now() - cached.at < cached.ttl) {
      return cached.envelope
    }
    if (inflight) return inflight

    inflight = (async (): Promise<AgyQuotaEnvelopeDto> => {
      let parsed: ParsedAgyCliUsage
      try {
        const binary = await resolveAgyBinary(settings.binaryPath, {
          env,
          home: home(),
          platform,
          isFileFn: options.isFileFn,
          secondaryConfigured: settings.legacyBinaryPath,
        })
        const runAgy = options.runAgyFn
          ?? ((bin: string, args: string[]) => defaultRunAgy(bin, args, { env, home: home(), now: now(), platform }))
        const execResult = await runAgy(binary, ['-p', '/usage', '--output-format', 'json'])
        parsed = parseAgyCliUsage(execResult)
      } catch {
        parsed = { status: 'unavailable', gemini: null, claude: null }
      }

      const ts = now()
      if (parsed.status === 'ready') {
        const groups: AgyQuotaGroupsDto = { gemini: parsed.gemini, claude: parsed.claude }
        lastGood = { groups, fetchedAt: ts }
        const envelope: AgyQuotaEnvelopeDto = {
          ok: true,
          value: { status: 'ready', stale: false, fetchedAt: ts, groups },
        }
        cached = { envelope, at: ts, ttl: ttlMs }
        return envelope
      }

      if (parsed.status === 'signed-out') {
        lastGood = null
        const envelope: AgyQuotaEnvelopeDto = {
          ok: true,
          value: { status: 'signed-out', stale: false, fetchedAt: ts, groups: null },
        }
        cached = { envelope, at: ts, ttl: errorTtlMs }
        return envelope
      }

      const envelope: AgyQuotaEnvelopeDto = lastGood
        ? {
            ok: true,
            value: { status: 'ready', stale: true, fetchedAt: lastGood.fetchedAt, groups: lastGood.groups },
          }
        : {
            ok: true,
            value: { status: 'unavailable', stale: false, fetchedAt: null, groups: null },
          }
      cached = { envelope, at: ts, ttl: errorTtlMs }
      return envelope
    })().finally(() => { inflight = null })

    return inflight
  }

  return { read }
}
