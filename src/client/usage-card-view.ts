import { parseGptQuota, type GptQuota, type QuotaWindow } from './gpt-quota.ts'
import { parseKimiQuota, type KimiQuota, type KimiWindow } from './kimi-quota.ts'
import { parseGemQuota, type GemQuota, type GemGroupKey } from './agy-quota.ts'
import type { UsageKey } from './locales.ts'

export type UsageView = 'ds' | 'gpt' | 'kimi' | 'gem'
export type QuotaSnapshot = GptQuota | KimiQuota | GemQuota
const VIEW_KEY = 'dsh.usage.view.v1'
const GEM_GROUP_KEY = 'dsh.usage.gem.group.v1'
const GPT_STATUS_URL = '/api/dsh-chatgpt-subscription/status'
/** The subscription plugin mounts each provider under its own root prefix. */
const KIMI_STATUS_URL = '/kimi-code/api/status'
const GEM_QUOTA_URL = '/api/usage/agy-quota'
const GEM_QUOTA_REFRESH_URL = '/api/usage/agy-quota?refresh=1'
export const GEM_POLL_INTERVAL_MS = 600_000

const unavailableGpt: GptQuota = { status: 'unavailable', stale: false, plan: null, fiveHour: null, weekly: null }
const unavailableKimi: KimiQuota = { status: 'unavailable', stale: false, windows: [] }
const unavailableGem: GemQuota = { status: 'unavailable', stale: false, gemini: null, claude: null }

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>
type Labels = Record<UsageKey, string>
type Bar = { label: string; window: QuotaWindow | null; kind?: 'fiveHour' | 'weekly' }

export function loadUsageView(store?: StoragePort): UsageView {
  try {
    const saved = (store ?? localStorage).getItem(VIEW_KEY)
    return saved === 'gpt' || saved === 'kimi' || saved === 'gem' ? saved : 'ds'
  } catch { return 'ds' }
}

export function saveUsageView(view: UsageView, store?: StoragePort): void {
  try { (store ?? localStorage).setItem(VIEW_KEY, view) }
  catch { /* Disabled storage does not block the toggle. */ }
}

export function loadGemGroup(store?: StoragePort): GemGroupKey {
  try {
    const saved = (store ?? localStorage).getItem(GEM_GROUP_KEY)
    return saved === 'claude' ? 'claude' : 'gemini'
  } catch { return 'gemini' }
}

export function saveGemGroup(group: GemGroupKey, store?: StoragePort): void {
  try { (store ?? localStorage).setItem(GEM_GROUP_KEY, group) }
  catch { /* Disabled storage does not block the toggle. */ }
}

function resetTime(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0 || seconds >= 8_640_000_000_000) return null
  const date = new Date(seconds * 1000)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString()
}

/**
 * The two standard windows keep the card's own copy; anything else (the monthly pools) is
 * named by the service, because only it knows which pool the row belongs to.
 */
function windowLabel(window: KimiWindow, labels: Labels): string {
  if (window.windowDurationMins === 300) return labels.fiveHour
  if (window.windowDurationMins === 10080) return labels.weekly
  if (window.label !== '') return window.label
  return window.windowDurationMins !== null && window.windowDurationMins >= 1440 ? labels.quotaMonth : labels.quotaWindow
}

/** Kimi reports a variable number of windows; Gem selects one 2-row group (Gemini or Claude). */
function bars(quota: QuotaSnapshot | null, labels: Labels, gemGroup: GemGroupKey): Bar[] {
  if (quota !== null && 'windows' in quota) {
    return quota.windows.length === 0
      ? [{ label: labels.fiveHour, window: null }, { label: labels.weekly, window: null }]
      : quota.windows.map(window => ({
        label: windowLabel(window, labels),
        window: { remainingPercent: window.remainingPercent, resetsAt: window.resetsAt },
      }))
  }
  if (quota !== null && 'gemini' in quota) {
    const group = gemGroup === 'claude' ? quota.claude : quota.gemini
    return [
      { label: labels.fiveHour, window: group?.fiveHour ?? null },
      { label: labels.weekly, window: group?.weekly ?? null },
    ]
  }
  return [
    { label: labels.fiveHour, window: quota?.fiveHour ?? null, kind: 'fiveHour' as const },
    { label: labels.weekly, window: quota?.weekly ?? null, kind: 'weekly' as const },
  ]
}

/**
 * A Pro seat has no 5-hour limit, so the rate-limit reading carries no 300-minute window at all.
 * That absence is the plan, not missing data — say so instead of printing an unknown dash.
 *
 * "Pro" is a family, not one literal: the upstream states "pro" for some seats and "prolite"
 * for others (measured on a live Pro account 2026-11-20, whose JWT claim reads
 * `chatgpt_plan_type=prolite`). Comparing against the single string "pro" left the real account
 * showing "—", so every plan id whose normalized form starts with "pro" counts as this family.
 * A plan the reading does state (plus, team, …) still means a missing 5-hour window is real data loss.
 */
function proSeatWithoutFiveHour(quota: QuotaSnapshot | null, kind: Bar['kind']): boolean {
  if (quota === null || kind !== 'fiveHour' || !('plan' in quota)) return false
  if (quota.plan === null) return true
  const normalized = String(quota.plan).toLowerCase().replace(/[^a-z0-9]/g, '')
  return normalized.startsWith('pro')
}

export function quotaPresentation(quota: QuotaSnapshot | null, labels: Labels, gemGroup: GemGroupKey = 'gemini') {
  const isGem = quota !== null && 'gemini' in quota
  const row = (bar: Bar) => ({
    label: bar.label,
    value: quota === null ? '…'
      : quota.status === 'disabled' ? labels.quotaDisabled
        : quota.status === 'signed-out' ? (isGem ? labels.gemQuotaLogin : labels.quotaLogin)
          : quota.status !== 'ready' ? labels.quotaUnavailable
            : bar.window !== null ? `${bar.window.remainingPercent}%`
              : proSeatWithoutFiveHour(quota, bar.kind) ? labels.quotaPro : '—',
    reset: quota?.status === 'ready' && bar.window ? resetTime(bar.window.resetsAt) : null,
  })
  return {
    rows: bars(quota, labels, gemGroup).map(bar => row(bar)),
    notice: quota?.stale ? labels.quotaStale : null,
  }
}

type FetchPort = (url: string, options: { cache: 'no-store'; signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>
type ClockPort = Pick<Window, 'setInterval' | 'clearInterval'>
type Feed = {
  url: string
  refreshUrl?: string
  pollMs: number
  parse: (body: unknown) => QuotaSnapshot
  fallback: QuotaSnapshot
}

const FEEDS: Record<'gpt' | 'kimi' | 'gem', Feed> = {
  gpt: { url: GPT_STATUS_URL, pollMs: 60_000, parse: parseGptQuota, fallback: unavailableGpt },
  kimi: { url: KIMI_STATUS_URL, pollMs: 60_000, parse: parseKimiQuota, fallback: unavailableKimi },
  gem: {
    url: GEM_QUOTA_URL,
    refreshUrl: GEM_QUOTA_REFRESH_URL,
    pollMs: GEM_POLL_INTERVAL_MS,
    parse: parseGemQuota,
    fallback: unavailableGem,
  },
}

/** A session owns its timer and requests; disposing it invalidates even non-cooperative fetches. */
export function startQuotaPolling(view: UsageView, onQuota: (quota: QuotaSnapshot) => void,
  fetchStatus: FetchPort = fetch, clock: ClockPort = window) {
  if (view === 'ds') return { refresh: async () => {}, dispose: () => {} }
  const feed = FEEDS[view]
  let active = true
  let generation = 0
  let controller: AbortController | null = null
  let forcedInFlight = false
  const poll = async (force: boolean) => {
    if (!active) return
    if (!force && forcedInFlight) return
    controller?.abort()
    controller = new AbortController()
    const current = ++generation
    if (force) forcedInFlight = true
    const targetUrl = force && feed.refreshUrl ? feed.refreshUrl : feed.url
    try {
      const response = await fetchStatus(targetUrl, { cache: 'no-store', signal: controller.signal })
      if (!response.ok) throw new Error('Quota status unavailable')
      const parsed = feed.parse(await response.json())
      if (active && current === generation) onQuota(parsed)
    } catch {
      if (active && current === generation) onQuota(feed.fallback)
    } finally {
      if (current === generation && force) forcedInFlight = false
    }
  }
  void poll(false)
  const interval = clock.setInterval(() => { void poll(false) }, feed.pollMs)
  return {
    refresh: () => poll(true),
    dispose: () => { active = false; forcedInFlight = false; generation++; controller?.abort(); clock.clearInterval(interval) },
  }
}
