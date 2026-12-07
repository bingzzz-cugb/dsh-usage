import type { QuotaWindow } from './gpt-quota.ts'

export type GemGroupKey = 'gemini' | 'claude'

export type GemGroupQuota = {
  fiveHour: QuotaWindow | null
  weekly: QuotaWindow | null
}

export type GemQuota = {
  status: 'ready' | 'signed-out' | 'disabled' | 'unavailable'
  stale: boolean
  gemini: GemGroupQuota | null
  claude: GemGroupQuota | null
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function parseWindow(raw: unknown): QuotaWindow | null {
  const win = record(raw)
  if (!win || !finiteNumber(win.remainingPercent)) return null
  const remainingPercent = Math.round(Math.max(0, Math.min(100, win.remainingPercent)) * 10) / 10
  const resetsAt = win.resetsAt === null || win.resetsAt === undefined
    ? null
    : finiteNumber(win.resetsAt) && Number.isInteger(win.resetsAt) && win.resetsAt >= 0
      ? win.resetsAt
      : null
  return { remainingPercent, resetsAt }
}

function parseGroup(raw: unknown): GemGroupQuota | null {
  const grp = record(raw)
  if (!grp) return null
  const fiveHour = parseWindow(grp.fiveHour)
  const weekly = parseWindow(grp.weekly)
  return fiveHour || weekly ? { fiveHour, weekly } : null
}

/**
 * Parse a `/api/usage/agy-quota` envelope into the Gem card view model.
 * Preserves both Gemini and Claude/GPT groups so inner tab switching needs no extra fetch.
 */
export function parseGemQuota(body: unknown): GemQuota {
  const unavailable: GemQuota = { status: 'unavailable', stale: false, gemini: null, claude: null }
  const envelope = record(body)
  const value = record(envelope?.value)
  if (envelope?.ok !== true || !value || typeof value.status !== 'string') return unavailable

  if (value.status === 'disabled') {
    return { status: 'disabled', stale: false, gemini: null, claude: null }
  }
  if (value.status === 'signed-out') {
    return { status: 'signed-out', stale: false, gemini: null, claude: null }
  }
  if (value.status !== 'ready') return unavailable

  const groups = record(value.groups)
  if (!groups) return unavailable
  const gemini = parseGroup(groups.gemini)
  const claude = parseGroup(groups.claude)
  if (!gemini && !claude) return unavailable

  return {
    status: 'ready',
    stale: value.stale === true,
    gemini,
    claude,
  }
}
