export type KimiWindow = {
  id: string
  /** The service's own window name, kept verbatim (it distinguishes the two monthly pools). */
  label: string
  windowDurationMins: number | null
  remainingPercent: number
  /** Unix seconds, so the card's formatter stays shared with the GPT line. */
  resetsAt: number | null
}

export type KimiQuota = {
  status: 'ready' | 'signed-out' | 'unavailable'
  stale: boolean
  /** Every window the account reports, in the order the service lists them. */
  windows: KimiWindow[]
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/**
 * The Kimi contract states milliseconds. A real wall-clock millisecond value is >= 1e12;
 * anything below 1e11 can only be a seconds value, so both encodings survive the conversion.
 */
const SECONDS_CEILING = 100_000_000_000

function unixSeconds(value: unknown): number | null {
  if (!finiteNumber(value) || value <= 0) return null
  return Math.floor(value >= SECONDS_CEILING ? value / 1000 : value)
}

/** The DTO carries `usedPercent` for the card and `usedFraction` for the bars; either identifies the window. */
function percentUsed(window: Record<string, unknown>): number | null {
  if (finiteNumber(window.usedPercent)) return window.usedPercent
  if (finiteNumber(window.usedFraction)) return window.usedFraction * 100
  return null
}

/**
 * Extract every quota window of a Kimi Code `/kimi-code/api/status` envelope.
 *
 * Kimi reports four windows (5 hours, 7 days, two monthly pools), so nothing is selected here:
 * the card renders exactly what the account has. Unknown shapes degrade to `unavailable` rather
 * than to a fabricated 0%.
 */
export function parseKimiQuota(body: unknown): KimiQuota {
  const unavailable: KimiQuota = { status: 'unavailable', stale: false, windows: [] }
  const envelope = record(body)
  const value = record(envelope?.value)
  if (envelope?.ok !== true || !value || typeof value.authenticated !== 'boolean') return unavailable
  if (!value.authenticated) return { status: 'signed-out', stale: false, windows: [] }

  const quota = record(value.quota)
  if (!quota || !Array.isArray(quota.windows)) return unavailable

  const windows: KimiWindow[] = []
  const seen = new Set<string>()
  for (const item of quota.windows) {
    const window = record(item)
    if (!window || typeof window.id !== 'string' || window.id === '' || seen.has(window.id)) continue
    const used = percentUsed(window)
    if (used === null) continue
    seen.add(window.id)
    windows.push({
      id: window.id,
      label: typeof window.label === 'string' ? window.label.trim() : '',
      windowDurationMins: finiteNumber(window.windowDurationMins) && window.windowDurationMins > 0
        ? window.windowDurationMins
        : null,
      remainingPercent: Math.round(Math.max(0, Math.min(100, 100 - used)) * 10) / 10,
      resetsAt: unixSeconds(window.resetsAt),
    })
  }
  if (windows.length === 0) return unavailable

  // A snapshot kept alongside a fetch error is reported as-is, but never as a fresh reading.
  const stale = typeof value.quotaError === 'string' && value.quotaError.trim() !== ''
  return { status: 'ready', stale, windows }
}
