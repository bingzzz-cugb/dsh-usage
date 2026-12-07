import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGptQuota } from './gpt-quota.ts'

const ready = (buckets, overrides = {}) => ({
  ok: true,
  value: {
    authenticated: true,
    quota: { state: 'ready', stale: false, buckets, ...overrides },
  },
})
const window = (windowDurationMins, usedPercent, resetsAt = 1_800_000_000) => ({
  windowDurationMins, usedPercent, resetsAt,
})

const empty = { status: 'unavailable', stale: false, plan: null, fiveHour: null, weekly: null }

test('selects only the exact codex bucket and maps the two exact window durations', () => {
  const body = ready([
    { id: 'code-review', windows: [window(300, 1), window(10080, 2)] },
    { id: 'spark', windows: [window(300, 3), window(10080, 4)] },
    { id: 'codex-extra', windows: [window(300, 5)] },
    { id: 'codex', windows: [window(10080, 23, 1_800_000_100), window(300, 23, 1_800_000_200)] },
  ])
  assert.deepEqual(parseGptQuota(body), {
    status: 'ready', stale: false, plan: null,
    fiveHour: { remainingPercent: 77, resetsAt: 1_800_000_200 },
    weekly: { remainingPercent: 77, resetsAt: 1_800_000_100 },
  })
})

test('clamps out-of-range used percentages to remaining 100 and 0', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [window(300, -10), window(10080, 110)] }])), {
    status: 'ready', stale: false, plan: null,
    fiveHour: { remainingPercent: 100, resetsAt: 1_800_000_000 },
    weekly: { remainingPercent: 0, resetsAt: 1_800_000_000 },
  })
})

test('ignores missing, invalid and unknown durations without guessing their window', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [
    { usedPercent: 10, resetsAt: 1_800_000_000 },
    window('300', 20), window(60, 30), window(Number.NaN, 40), window(10080, 25),
  ] }])), {
    status: 'ready', stale: false, plan: null,
    fiveHour: null,
    weekly: { remainingPercent: 75, resetsAt: 1_800_000_000 },
  })
})

test('retains a valid partial window and treats a missing reset timestamp as unknown', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [window(300, 25, null)] }])), {
    status: 'ready', stale: false, plan: null,
    fiveHour: { remainingPercent: 75, resetsAt: null }, weekly: null,
  })
})

test('never coerces invalid used percentages or reset timestamps into zero', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [
    window(300, '0', 1_800_000_000), window(10080, 12, '1800000000'),
  ] }])), {
    status: 'ready', stale: false, plan: null,
    fiveHour: null, weekly: { remainingPercent: 88, resetsAt: null },
  })
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [window(300, Number.NaN)] }])), empty)
})

test('returns unavailable instead of substituting another bucket or empty quota', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'code-review', windows: [window(300, 10)] }])), empty)
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [] }])), empty)
  assert.deepEqual(parseGptQuota(ready([], { state: 'ready' })), empty)
})

test('does not report ready from quota explicitly marked unavailable', () => {
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [window(300, 5)] }], { state: 'unavailable' })), empty)
})

test('reports signed-out accounts even if an old quota is present', () => {
  assert.deepEqual(parseGptQuota({ ok: true, value: { authenticated: false, quota: { state: 'stale', stale: true, buckets: [{ id: 'codex', windows: [window(300, 5)] }] } } }), {
    status: 'signed-out', stale: false, plan: null, fiveHour: null, weekly: null,
  })
})

test('rejects invalid envelopes and malformed quota shapes', () => {
  for (const body of [null, [], {}, { ok: false, value: {} }, { ok: true },
    { ok: true, value: { authenticated: 'true', quota: {} } },
    { ok: true, value: { authenticated: true, quota: null } },
    { ok: true, value: { authenticated: true, quota: { buckets: 'codex' } } },
    ready([{ id: 'codex', windows: null }])]) {
    assert.deepEqual(parseGptQuota(body), empty)
  }
})

test('flags stale quota from either the stale boolean or state stale', () => {
  for (const overrides of [{ stale: true }, { state: 'stale' }]) {
    assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [window(300, 23)] }], overrides)), {
      status: 'ready', stale: true, plan: null, fiveHour: { remainingPercent: 77, resetsAt: 1_800_000_000 }, weekly: null,
    })
  }
  assert.deepEqual(parseGptQuota(ready([{ id: 'codex', windows: [] }], { state: 'stale' })), {
    ...empty, stale: true,
  })
})

test('reads the plan the reading states and never invents one', () => {
  // Pro seats state "pro" on every bucket and carry no 300-minute window at all.
  const pro = parseGptQuota(ready([{ id: 'codex', planType: 'pro', windows: [window(10080, 58)] }]))
  assert.deepEqual(pro, {
    status: 'ready', stale: false, plan: 'pro',
    fiveHour: null, weekly: { remainingPercent: 42, resetsAt: 1_800_000_000 },
  })
  assert.equal(parseGptQuota(ready([{ id: 'codex', planType: '  plus  ', windows: [window(10080, 58)] }])).plan, 'plus')
  // The envelope repeats the plan when the bucket does not state it.
  const envelope = ready([{ id: 'codex', windows: [window(10080, 58)] }])
  envelope.value.planType = 'pro'
  assert.equal(parseGptQuota(envelope).plan, 'pro')
  const label = ready([{ id: 'codex', windows: [window(10080, 58)] }], { planLabel: 'pro' })
  assert.equal(parseGptQuota(label).plan, 'pro')
  // Nothing stated anywhere stays null instead of being guessed from the missing window.
  assert.equal(parseGptQuota(ready([{ id: 'codex', windows: [window(10080, 58)] }])).plan, null)
})
