import assert from 'node:assert/strict'
import test from 'node:test'
import { GEM_POLL_INTERVAL_MS, loadGemGroup, loadUsageView, quotaPresentation, saveGemGroup, saveUsageView, startQuotaPolling } from './usage-card-view.ts'
import { zh, en } from './locales.ts'

const ready = (overrides = {}) => ({ status: 'ready', stale: false, plan: null,
  fiveHour: { remainingPercent: 77, resetsAt: 1_893_456_000 },
  weekly: { remainingPercent: 42.5, resetsAt: null }, ...overrides })
const response = (value, ok = true) => ({ ok, json: async () => value })
const body = (usedPercent = 23) => ({ ok: true, value: { authenticated: true,
  quota: { state: 'ready', stale: false, buckets: [{ id: 'codex', windows: [
    { windowDurationMins: 300, usedPercent, resetsAt: 1_893_456_000 },
    { windowDurationMins: 10080, usedPercent: 58, resetsAt: null },
  ] }] },
} })
const kimiBody = () => ({ ok: true, value: { authenticated: true,
  quota: { planName: null, windows: [
    { id: 'five_hour', label: '5 小时', usedFraction: 0.23, usedPercent: 23, windowDurationMins: 300, resetsAt: 1_893_456_000_000 },
    { id: 'weekly', label: '每周', usedFraction: 0.58, usedPercent: 58, windowDurationMins: 10080, resetsAt: null },
    { id: 'month_code', label: 'Kimi Code 池', usedFraction: 0.1, usedPercent: 10, windowDurationMins: 43200, resetsAt: null },
  ], extraUsage: null, fetchedAt: 1, sources: [] } } })
const storage = (value) => ({ value, getItem(key) {
  assert.equal(key, 'dsh.usage.view.v1'); return this.value
}, setItem(key, next) { assert.equal(key, 'dsh.usage.view.v1'); this.value = next } })
const clock = () => { let tick; let cleared = false; return {
  setInterval(fn, duration) { assert.equal(duration, 60_000); tick = fn; return 17 },
  clearInterval(id) { assert.equal(id, 17); cleared = true },
  tick() { tick() }, get cleared() { return cleared },
} }
const flush = async () => { await new Promise(resolve => setImmediate(resolve)) }

test('defaults to DS on missing or invalid preference and restores a persisted quota view', () => {
  for (const value of [null, '', 'other', 'GPT', 'kimi ']) assert.equal(loadUsageView(storage(value)), 'ds')
  assert.equal(loadUsageView(storage('gpt')), 'gpt')
  assert.equal(loadUsageView(storage('kimi')), 'kimi')
  assert.equal(loadUsageView(storage('gem')), 'gem')
  assert.equal(loadUsageView({ getItem() { throw Error('blocked') } }), 'ds')
})

test('click selection stores the chosen view, not quota data', () => {
  const store = storage(null)
  saveUsageView('gpt', store)
  assert.equal(store.value, 'gpt')
  assert.equal(loadUsageView(store), 'gpt')
  saveUsageView('kimi', store)
  assert.equal(store.value, 'kimi')
  assert.equal(loadUsageView(store), 'kimi')
  saveUsageView('ds', store)
  assert.equal(store.value, 'ds')
  assert.doesNotThrow(() => saveUsageView('gpt', { setItem() { throw Error('blocked') } }))
})

test('presents two Codex quota rows with local reset time and keeps partial row unknown', () => {
  const shown = quotaPresentation(ready(), en)
  assert.deepEqual(shown.rows.map(row => [row.label, row.value]), [['5 hours', '77%'], ['7 days', '42.5%']])
  assert.equal(shown.rows[0].reset, new Date(1_893_456_000_000).toLocaleString())
  assert.equal(shown.rows[1].reset, null)
  assert.equal(shown.notice, null)
  const partial = quotaPresentation(ready({ weekly: null, fiveHour: { remainingPercent: 0, resetsAt: null } }), zh)
  assert.deepEqual(partial.rows.map(row => [row.label, row.value]), [['5 小时', '0%'], ['7 天', '—']])
})

test('a Pro seat without a 5-hour window says Pro instead of an unknown dash', () => {
  const pro = quotaPresentation({ status: 'ready', stale: false, plan: 'pro',
    fiveHour: null, weekly: { remainingPercent: 62, resetsAt: null } }, en)
  assert.deepEqual(pro.rows.map(row => [row.label, row.value]), [['5 hours', 'Pro'], ['7 days', '62%']])
  assert.equal(pro.notice, null)
  // The plan is not always stated: an empty 5-hour slot still reads as the Pro layout, per the card's contract.
  const unstated = quotaPresentation(ready({ plan: null, fiveHour: null }), zh)
  assert.deepEqual(unstated.rows.map(row => [row.label, row.value]), [['5 小时', 'Pro'], ['7 天', '42.5%']])
  // "pro" is a family: the live Pro account states "prolite" (JWT claim chatgpt_plan_type=prolite, 2026-11-20).
  for (const plan of ['prolite', 'pro_lite', 'PRO-LITE', 'Pro']) {
    const seat = quotaPresentation({ status: 'ready', stale: false, plan,
      fiveHour: null, weekly: { remainingPercent: 62, resetsAt: null } }, en)
    assert.deepEqual(seat.rows.map(row => row.value), ['Pro', '62%'], `plan ${plan} must read as a Pro seat`)
  }
  // A stated non-Pro plan keeps the honest dash: there a missing 5-hour window is missing data, not the plan.
  const plus = quotaPresentation(ready({ plan: 'plus', fiveHour: null }), en)
  assert.deepEqual(plus.rows.map(row => [row.label, row.value]), [['5 hours', '—'], ['7 days', '42.5%']])
  // Other views never borrow the Pro wording, even when a row is empty.
  const kimi = quotaPresentation({ status: 'ready', stale: false, windows: [] }, en)
  assert.deepEqual(kimi.rows.map(row => row.value), ['—', '—'])
})

test('never formats timestamps outside JavaScript Date range as Invalid Date', () => {
  for (const resetsAt of [8_640_000_000_001, Number.MAX_SAFE_INTEGER, -8_640_000_000_001]) {
    const shown = quotaPresentation(ready({ fiveHour: { remainingPercent: 77, resetsAt } }), en)
    assert.equal(shown.rows[0].value, '77%')
    assert.equal(shown.rows[0].reset, null)
  }
  assert.equal(quotaPresentation(ready({ fiveHour: { remainingPercent: 77, resetsAt: 8_640_000_000_000 } }), en).rows[0].reset, null)
})

test('signed-out, unavailable, missing and stale quotas never become false 0%', () => {
  assert.deepEqual(quotaPresentation(null, en).rows.map(row => row.value), ['…', '…'])
  assert.deepEqual(quotaPresentation(ready({ status: 'signed-out', fiveHour: null, weekly: null }), en).rows.map(row => row.value), ['Sign in to the subscription plugin', 'Sign in to the subscription plugin'])
  assert.deepEqual(quotaPresentation(ready({ status: 'unavailable', fiveHour: null, weekly: null }), en).rows.map(row => row.value), ['Quota unavailable', 'Quota unavailable'])
  const stale = quotaPresentation(ready({ stale: true }), zh)
  assert.equal(stale.notice, '旧数据')
  assert.equal(stale.rows[0].value, '77%')
})

test('DS polling never requests GPT; GPT starts, polls, and manual refresh reads status without touching stats', async () => {
  const calls = []
  const updates = []
  const time = clock()
  const fetchStatus = async (url, options) => {
    calls.push([url, options.cache, options.signal])
    return response(body())
  }
  const ds = startQuotaPolling('ds', value => updates.push(value), fetchStatus, time)
  await flush()
  assert.equal(calls.length, 0)
  ds.refresh()
  assert.equal(calls.length, 0)
  const gpt = startQuotaPolling('gpt', value => updates.push(value), fetchStatus, time)
  await flush()
  assert.equal(updates.at(-1).fiveHour.remainingPercent, 77)
  time.tick()
  await flush()
  await gpt.refresh()
  assert.equal(calls.length, 3)
  for (const [url, cache, signal] of calls) {
    assert.equal(url, '/api/dsh-chatgpt-subscription/status')
    assert.equal(cache, 'no-store')
    assert.equal(typeof signal.aborted, 'boolean')
  }
  gpt.dispose()
  assert.equal(time.cleared, true)
})

test('errors and failed HTTP responses replace old quota with unavailable', async () => {
  const updates = []
  let count = 0
  const session = startQuotaPolling('gpt', value => updates.push(value), async () => {
    if (++count === 1) return response(body())
    if (count === 2) return response(body(), false)
    throw Error('offline')
  }, clock())
  await flush()
  assert.equal(updates.at(-1).status, 'ready')
  await session.refresh()
  assert.equal(updates.at(-1).status, 'unavailable')
  await session.refresh()
  assert.equal(updates.at(-1).status, 'unavailable')
  session.dispose()
})

test('late replies after a newer refresh or mode switch/dispose cannot overwrite quota', async () => {
  const updates = []
  const pending = []
  const session = startQuotaPolling('gpt', value => updates.push(value), (_url, options) =>
    new Promise(resolve => pending.push({ resolve, signal: options.signal })), clock())
  assert.equal(pending.length, 1)
  const fresh = session.refresh()
  assert.equal(pending[0].signal.aborted, true)
  pending[1].resolve(response(body(10)))
  await fresh
  assert.equal(updates.at(-1).fiveHour.remainingPercent, 90)
  pending[0].resolve(response(body(99)))
  await flush()
  assert.equal(updates.at(-1).fiveHour.remainingPercent, 90)
  const afterSwitch = session.refresh()
  session.dispose()
  assert.equal(pending[2].signal.aborted, true)
  pending[2].resolve(response(body(1)))
  await afterSwitch
  assert.equal(updates.at(-1).fiveHour.remainingPercent, 90)
})

test('Kimi polling reads its own route and renders every window the account reports', async () => {
  const calls = []
  const updates = []
  const time = clock()
  const session = startQuotaPolling('kimi', value => updates.push(value), async url => {
    calls.push(url)
    return response(kimiBody())
  }, time)
  await flush()
  assert.deepEqual(calls, ['/kimi-code/api/status'])
  const shown = quotaPresentation(updates.at(-1), zh)
  assert.deepEqual(shown.rows.map(row => [row.label, row.value]),
    [['5 小时', '77%'], ['7 天', '42%'], ['Kimi Code 池', '90%']])
  assert.equal(shown.rows[0].reset, new Date(1_893_456_000_000).toLocaleString())
  assert.equal(shown.notice, null)
  session.dispose()
  assert.equal(time.cleared, true)
})

test('an unnamed monthly window falls back to the card copy instead of a blank label', () => {
  const shown = quotaPresentation({ status: 'ready', stale: false, windows: [
    { id: 'month', label: '', windowDurationMins: 43200, remainingPercent: 50, resetsAt: null },
  ] }, en)
  assert.deepEqual(shown.rows.map(row => [row.label, row.value]), [['Monthly', '50%']])
})

test('a Kimi fetch failure degrades to the card copy, never to a fabricated window', async () => {
  const updates = []
  const session = startQuotaPolling('kimi', value => updates.push(value), async () => {
    throw Error('offline')
  }, clock())
  await flush()
  assert.equal(updates.at(-1).status, 'unavailable')
  assert.deepEqual(updates.at(-1).windows, [])
  const shown = quotaPresentation(updates.at(-1), en)
  assert.deepEqual(shown.rows.map(row => row.value), ['Quota unavailable', 'Quota unavailable'])
  session.dispose()
})

test('Gem sub-group preference defaults to gemini and switches 2-row presentation between Gemini and Claude', () => {
  const gemStore = {
    value: null,
    getItem(key) { assert.equal(key, 'dsh.usage.gem.group.v1'); return this.value },
    setItem(key, next) { assert.equal(key, 'dsh.usage.gem.group.v1'); this.value = next },
  }
  assert.equal(loadGemGroup(gemStore), 'gemini')
  saveGemGroup('claude', gemStore)
  assert.equal(loadGemGroup(gemStore), 'claude')
  gemStore.value = 'unknown'
  assert.equal(loadGemGroup(gemStore), 'gemini')

  const gemReady = {
    status: 'ready',
    stale: false,
    gemini: {
      fiveHour: { remainingPercent: 90, resetsAt: 1_893_456_000 },
      weekly: { remainingPercent: 95, resetsAt: null },
    },
    claude: {
      fiveHour: { remainingPercent: 100, resetsAt: null },
      weekly: { remainingPercent: 36, resetsAt: 1_893_500_000 },
    },
  }
  const gemView = quotaPresentation(gemReady, zh, 'gemini')
  assert.deepEqual(gemView.rows.map(r => [r.label, r.value]), [['5 小时', '90%'], ['7 天', '95%']])
  const claudeView = quotaPresentation(gemReady, zh, 'claude')
  assert.deepEqual(claudeView.rows.map(r => [r.label, r.value]), [['5 小时', '100%'], ['7 天', '36%']])

  assert.deepEqual(
    quotaPresentation({ status: 'disabled', stale: false, gemini: null, claude: null }, zh, 'gemini').rows.map(r => r.value),
    ['线路已停用', '线路已停用'],
  )
  assert.deepEqual(
    quotaPresentation({ status: 'signed-out', stale: false, gemini: null, claude: null }, zh, 'gemini').rows.map(r => r.value),
    ['请先登录 Antigravity', '请先登录 Antigravity'],
  )
})

test('Gem polling uses 10-minute interval, cached URL on auto-poll, and ?refresh=1 on manual refresh', async () => {
  const calls = []
  let tickFn
  let cleared = false
  const gemClock = {
    setInterval(fn, duration) {
      assert.equal(duration, GEM_POLL_INTERVAL_MS)
      assert.equal(duration, 600_000)
      tickFn = fn
      return 29
    },
    clearInterval(id) { assert.equal(id, 29); cleared = true },
  }
  const gemEnvelope = {
    ok: true,
    value: {
      status: 'ready',
      stale: false,
      groups: {
        gemini: { fiveHour: { remainingPercent: 91, resetsAt: null }, weekly: { remainingPercent: 95, resetsAt: null } },
        claude: { fiveHour: { remainingPercent: 100, resetsAt: null }, weekly: { remainingPercent: 36, resetsAt: null } },
      },
    },
  }
  const updates = []
  const session = startQuotaPolling('gem', value => updates.push(value), async url => {
    calls.push(url)
    return response(gemEnvelope)
  }, gemClock)
  await flush()
  assert.deepEqual(calls, ['/api/usage/agy-quota'])
  assert.equal(updates.at(-1).gemini.fiveHour.remainingPercent, 91)

  tickFn()
  await flush()
  assert.deepEqual(calls, ['/api/usage/agy-quota', '/api/usage/agy-quota'])

  await session.refresh()
  assert.deepEqual(calls, ['/api/usage/agy-quota', '/api/usage/agy-quota', '/api/usage/agy-quota?refresh=1'])

  session.dispose()
  assert.equal(cleared, true)
})
