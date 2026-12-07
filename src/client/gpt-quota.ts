export type QuotaWindow = { remainingPercent: number; resetsAt: number | null }
export type GptQuota = {
  status: 'ready' | 'signed-out' | 'unavailable'
  stale: boolean
  /** The plan the upstream reading states (e.g. "pro", "plus"); null when it states none.
   *  Pro seats have no 5-hour limit, so their rate-limit reading carries only the weekly window. */
  plan: string | null
  fiveHour: QuotaWindow | null
  weekly: QuotaWindow | null
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const planText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

/** Extract only the primary Codex 5-hour/7-day windows from a /status envelope. */
export function parseGptQuota(body: unknown): GptQuota {
  const unavailable: GptQuota = { status: 'unavailable', stale: false, plan: null, fiveHour: null, weekly: null }
  const envelope = record(body)
  const value = record(envelope?.value)
  if (envelope?.ok !== true || !value || typeof value.authenticated !== 'boolean') return unavailable
  if (!value.authenticated) return { ...unavailable, status: 'signed-out' }

  const quota = record(value.quota)
  if (!quota || (quota.state !== 'ready' && quota.state !== 'stale') || !Array.isArray(quota.buckets)) return unavailable
  const stale = quota.stale === true || quota.state === 'stale'
  let fiveHour: QuotaWindow | null = null
  let weekly: QuotaWindow | null = null
  let plan: string | null = null

  for (const item of quota.buckets) {
    const bucket = record(item)
    if (bucket === null) continue
    // Every bucket repeats the plan the reading was filed under; the Codex one is authoritative.
    const bucketPlan = planText(bucket.planType)
    if (bucketPlan !== null && (plan === null || bucket.id === 'codex')) plan = bucketPlan
    if (bucket.id !== 'codex' || !Array.isArray(bucket.windows)) continue
    for (const itemWindow of bucket.windows) {
      const window = record(itemWindow)
      if (!window || !finiteNumber(window.usedPercent)) continue
      const duration = window.windowDurationMins
      if (duration !== 300 && duration !== 10080) continue
      const resetsAt = window.resetsAt === null || window.resetsAt === undefined
        ? null
        : finiteNumber(window.resetsAt) && Number.isInteger(window.resetsAt) && window.resetsAt >= 0
          ? window.resetsAt
          : null
      const parsed = { remainingPercent: Math.max(0, Math.min(100, 100 - window.usedPercent)), resetsAt }
      if (duration === 300 && fiveHour === null) fiveHour = parsed
      if (duration === 10080 && weekly === null) weekly = parsed
    }
  }

  // The envelope repeats the plan too (oauth status then quota snapshot); only used when no bucket states one.
  const statedPlan = plan
    ?? planText(value.planType) ?? planText(value.planLabel) ?? planText(quota.planLabel)

  return { status: fiveHour || weekly ? 'ready' : 'unavailable', stale, plan: statedPlan, fiveHour, weekly }
}
