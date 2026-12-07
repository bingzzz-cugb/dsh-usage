import assert from 'node:assert/strict'
import test from 'node:test'
import { parseKimiQuota } from './kimi-quota.ts'

/** One window exactly as `KimiCodeUsageWindow` reports it. */
const report = (overrides = {}) => ({
  id: 'five_hour',
  label: '5 小时',
  usedFraction: 0.2,
  usedPercent: 20,
  windowDurationMins: 300,
  resetsAt: 1_893_456_000_000,
  limit: null,
  used: null,
  remaining: null,
  ...overrides,
})
const status = (overrides = {}) => ({
  ok: true,
  value: {
    authenticated: true,
    quota: { planName: null, windows: [report()], extraUsage: null, fetchedAt: 1, sources: [] },
    ...overrides,
  },
})

test('reads every reported window in service order instead of picking two', () => {
  const parsed = parseKimiQuota(status({ quota: { windows: [
    report({ id: 'five_hour', label: '5 小时', usedPercent: 23, windowDurationMins: 300 }),
    report({ id: 'weekly', label: '每周', usedPercent: 58, windowDurationMins: 10080 }),
    report({ id: 'month_shared', label: '会员共享池', usedFraction: 0.316, usedPercent: undefined, windowDurationMins: 43200 }),
    report({ id: 'month_code', label: 'Kimi Code 池', usedPercent: 0, windowDurationMins: 43200 }),
  ] } }))
  assert.equal(parsed.status, 'ready')
  assert.deepEqual(parsed.windows.map(window => [window.id, window.remainingPercent]),
    [['five_hour', 77], ['weekly', 42], ['month_shared', 68.4], ['month_code', 100]])
})

test('converts millisecond reset stamps to seconds without mangling second-valued stamps', () => {
  const parsed = parseKimiQuota(status({ quota: { windows: [
    report({ id: 'ms', resetsAt: 1_893_456_000_000 }),
    report({ id: 'seconds', resetsAt: 1_893_456_000 }),
    report({ id: 'missing', resetsAt: null }),
    report({ id: 'zero', resetsAt: 0 }),
    report({ id: 'text', resetsAt: 'tomorrow' }),
  ] } }))
  assert.deepEqual(parsed.windows.map(window => window.resetsAt),
    [1_893_456_000, 1_893_456_000, null, null, null])
})

test('falls back to usedFraction and clamps values outside 0-100 instead of trusting them', () => {
  const parsed = parseKimiQuota(status({ quota: { windows: [
    report({ id: 'fraction', usedPercent: undefined, usedFraction: 0.456 }),
    report({ id: 'over', usedPercent: 140 }),
    report({ id: 'negative', usedPercent: -5 }),
  ] } }))
  assert.deepEqual(parsed.windows.map(window => window.remainingPercent), [54.4, 0, 100])
})

test('keeps the service label and duration, and normalizes missing or non-positive durations', () => {
  const parsed = parseKimiQuota(status({ quota: { windows: [
    report({ id: 'shared', label: '  会员共享池  ', windowDurationMins: null }),
    report({ id: 'zero', label: '', windowDurationMins: 0 }),
    report({ id: 'negative', windowDurationMins: -5 }),
  ] } }))
  assert.deepEqual(parsed.windows.map(window => [window.label, window.windowDurationMins]),
    [['会员共享池', null], ['', null], ['5 小时', null]])
})

test('drops duplicate ids and windows that state no usable usage', () => {
  const parsed = parseKimiQuota(status({ quota: { windows: [
    report({ id: 'dup', usedPercent: 10 }),
    report({ id: 'dup', usedPercent: 90 }),
    report({ id: '', usedPercent: 50 }),
    report({ id: 'text', usedPercent: '20', usedFraction: '0.2' }),
  ] } }))
  assert.deepEqual(parsed.windows.map(window => [window.id, window.remainingPercent]), [['dup', 90]])
})

test('reports signed-out when the account is not authenticated', () => {
  const parsed = parseKimiQuota(status({ authenticated: false }))
  assert.equal(parsed.status, 'signed-out')
  assert.deepEqual(parsed.windows, [])
})

test('never fabricates windows from a red envelope, a missing quota, or an empty list', () => {
  const cases = [
    { ok: false, value: { authenticated: true, quota: { windows: [report()] } } },
    { ok: true, value: { authenticated: 'yes', quota: { windows: [report()] } } },
    { ok: true, value: { authenticated: true, quota: null } },
    { ok: true, value: { authenticated: true, quota: { windows: [] } } },
    { ok: true, value: { authenticated: true, quota: { windows: 'nope' } } },
    { ok: true },
    null,
  ]
  for (const body of cases) {
    const parsed = parseKimiQuota(body)
    assert.equal(parsed.status, 'unavailable', JSON.stringify(body))
    assert.deepEqual(parsed.windows, [])
  }
})

test('marks the snapshot stale only when a quota error accompanies real data', () => {
  assert.equal(parseKimiQuota(status()).stale, false)
  assert.equal(parseKimiQuota(status({ quotaError: '   ' })).stale, false)
  const stale = parseKimiQuota(status({ quotaError: 'usage endpoint returned 502' }))
  assert.equal(stale.stale, true)
  assert.equal(stale.windows.length, 1)
})
