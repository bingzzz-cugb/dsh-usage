import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
const entry = fileURLToPath(new URL('./index.tsx', import.meta.url))
const flush = async () => { await new Promise(resolve => setImmediate(resolve)) }

function harness(preference = null) {
  const saved = new Map(preference ? [['dsh.usage.view.v1', preference]] : [])
  const pending = []
  const intervals = new Map()
  const state = []
  const refs = []
  const effects = []
  let cursor = 0
  let component
  let tree
  let mounted = true
  let nextInterval = 0
  const jsx = (type, props) => ({ type, props: props ?? {} })
  const same = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]))
  const useState = init => {
    const i = cursor++
    if (!(i in state)) state[i] = typeof init === 'function' ? init() : init
    return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
  }
  const useRef = init => { const i = cursor++; return refs[i] ??= { current: init } }
  const queueEffect = (fn, deps) => {
    const i = cursor++
    if (!same(effects[i]?.deps, deps)) effects[i] = { fn, deps, cleanup: effects[i]?.cleanup, dirty: true }
  }
  const callbacks = []
  const useCallback = (fn, deps) => {
    const i = cursor++
    if (!same(callbacks[i]?.deps, deps)) callbacks[i] = { fn, deps }
    return callbacks[i].fn
  }
  const runtime = { useState, useRef, useEffect: queueEffect, useLayoutEffect: queueEffect, useCallback }
  const esbuild = buildSync({ entryPoints: [entry], bundle: true, format: 'cjs', platform: 'browser',
    jsx: 'automatic', external: ['react', 'react/jsx-runtime'], write: false })
  const module = { exports: {} }
  const context = { module, exports: module.exports, AbortController, URL, Date, console,
    localStorage: { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) },
    window: { innerHeight: 800, setInterval: (fn, ms) => { const id = ++nextInterval; intervals.set(id, { fn, ms }); return id }, clearInterval: id => intervals.delete(id) },
    fetch: (url, options) => new Promise(resolve => pending.push({ url, options, resolve })),
    require: id => id === 'react' ? runtime : id === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : (() => { throw Error(id) })(),
  }
  vm.runInNewContext(esbuild.outputFiles[0].text, context, { filename: 'usage-card-compiled.cjs' })
  module.exports.apply({ effect() {}, locale: {}, slots: { inject(_slot, factory) {
    factory()
  }, register(_options, card) { component = card } } })
  function render() {
    assert.ok(mounted)
    cursor = 0
    tree = component({})
    for (const effect of effects) if (effect?.dirty) {
      effect.cleanup?.()
      effect.cleanup = effect.fn()
      effect.dirty = false
    }
    return tree
  }
  function walk(node, visitor) {
    if (Array.isArray(node)) { for (const child of node) walk(child, visitor); return }
    if (node === null || node === undefined || typeof node === 'boolean') return
    if (typeof node !== 'object' || !('type' in node)) { visitor(node); return }
    visitor(node)
    walk(node.props.children, visitor)
  }
  const elements = (type, className) => {
    const results = []
    walk(tree, node => { if (typeof node === 'object' && node.type === type &&
      (!className || node.props.className?.split(' ').includes(className))) results.push(node) })
    return results
  }
  const text = node => { let value = ''; walk(node, child => {
    if (typeof child === 'string' || typeof child === 'number') value += child
  }); return value }
  const row = label => {
    const match = elements('div', 'dsh-usg_row').find(item => text(item).startsWith(label))
    assert.ok(match, `Missing ${label} row`)
    return text(match)
  }
  return { render, elements, row, text, saved, pending, intervals,
    unmount() { mounted = false; for (const effect of effects) effect?.cleanup?.(); intervals.clear() },
  }
}

const stats = (today, month) => ({ ok: true, today: { tokens: { total: today } },
  month: { tokens: { total: month } }, balance: { total: 12.5, currency: 'USD' } })
const quota = { ok: true, value: { authenticated: true, quota: { state: 'ready', stale: false,
  buckets: [{ id: 'codex', windows: [{ windowDurationMins: 300, usedPercent: 23, resetsAt: null },
    { windowDurationMins: 10080, usedPercent: 40, resetsAt: null }] }] } } }
const kimi = { ok: true, value: { authenticated: true, quota: { planName: null, windows: [
  { id: 'five_hour', label: '5 小时', usedPercent: 23, usedFraction: 0.23, windowDurationMins: 300, resetsAt: null },
  { id: 'weekly', label: '每周', usedPercent: 40, usedFraction: 0.4, windowDurationMins: 10080, resetsAt: null },
  { id: 'month_code', label: 'Kimi Code 池', usedPercent: 10, usedFraction: 0.1, windowDurationMins: 43200, resetsAt: null },
], extraUsage: null, fetchedAt: 1, sources: [] } } }
const reply = (pending, value) => pending.resolve({ ok: true, json: async () => value })

test('compiled component exposes accessible DS/GPT/Kimi buttons and keeps token rows unchanged across click', async () => {
  const h = harness()
  h.render()
  assert.deepEqual(h.elements('button', 'dsh-usg_view').map(b => [h.text(b), b.props['aria-pressed']]),
    [['DS', true], ['GPT', false], ['Kimi', false], ['Gem', false]])
  assert.equal(h.pending.length, 1)
  reply(h.pending[0], stats(1234, 2_345_678))
  await flush()
  h.render()
  assert.equal(h.row('今日用量'), '今日用量1.2K')
  assert.equal(h.row('本月用量'), '本月用量2.35M')
  h.elements('button', 'dsh-usg_view')[1].props.onClick()
  h.render()
  h.render() // flush the previous view's effect update before receiving the new status
  assert.equal(h.saved.get('dsh.usage.view.v1'), 'gpt')
  assert.deepEqual(h.elements('button', 'dsh-usg_view').map(b => b.props['aria-pressed']), [false, true, false, false])
  assert.equal(h.pending.filter(p => p.url === '/api/dsh-chatgpt-subscription/status').length, 1)
  assert.equal(h.row('今日用量'), '今日用量1.2K')
  assert.equal(h.row('本月用量'), '本月用量2.35M')
  reply(h.pending[1], quota)
  await flush()
  h.render()
  assert.equal(h.row('5 小时'), '5 小时77%')
  assert.equal(h.row('7 天'), '7 天60%')
  h.unmount()
})

test('refresh button uses view-aware accessible label and refreshes both statistics and GPT quota', async () => {
  const h = harness('gpt')
  h.render()
  const button = h.elements('button', 'dsh-usg_refresh')[0]
  assert.match(button.props['aria-label'], /额度|GPT/)
  assert.equal(button.props.title, button.props['aria-label'])
  button.props.onClick()
  assert.ok(h.pending.some(p => p.url === '/api/usage/stats?refresh=1'))
  assert.equal(h.pending.filter(p => p.url === '/api/dsh-chatgpt-subscription/status').length, 2)
  h.unmount()
})

test('older stats response never overwrites newer forced refresh, even after abort is ignored', async () => {
  const h = harness()
  h.render()
  const first = h.pending[0]
  h.elements('button', 'dsh-usg_refresh')[0].props.onClick()
  const second = h.pending[1]
  assert.equal(first.options.signal.aborted, true)
  reply(second, stats(9000, 8000))
  await flush()
  h.render()
  assert.equal(h.row('今日用量'), '今日用量9.0K')
  reply(first, stats(100, 200))
  await flush()
  h.render()
  assert.equal(h.row('今日用量'), '今日用量9.0K')
  h.unmount()
})

test('a poll tick during an in-flight forced refresh neither cancels it nor leaves the button stuck', async () => {
  const h = harness()
  h.render()
  reply(h.pending[0], stats(1000, 2000))
  await flush()
  h.render()
  assert.equal(h.row('今日用量'), '今日用量1.0K')

  // 手动刷新：强制请求在途（?refresh=1 绕过服务端缓存）
  const clickRefresh = () => h.elements('button', 'dsh-usg_refresh')[0].props.onClick()
  clickRefresh()
  const forced = h.pending.find(p => p.url === '/api/usage/stats?refresh=1')
  assert.ok(forced, 'forced refresh request must be in flight')
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_refresh')[0].props.disabled, true)

  // 60s 轮询 tick 落在强制刷新期间：必须跳过，不得取消更新的强制请求
  const issued = h.pending.length
  for (const { fn } of h.intervals.values()) fn()
  assert.equal(h.pending.length, issued, 'poll tick must not issue another stats request')
  assert.equal(h.pending.filter(p => p.url === '/api/usage/stats').length, 1)
  assert.equal(forced.options.signal.aborted, false, 'poll tick must not abort the forced request')

  // 强制响应落地：按钮必须恢复可用，且 busyRef 已清空（后续点击能再发请求）
  reply(forced, stats(9000, 8000))
  await flush()
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_refresh')[0].props.disabled, false)
  assert.equal(h.row('今日用量'), '今日用量9.0K')
  clickRefresh()
  assert.equal(h.pending.filter(p => p.url === '/api/usage/stats?refresh=1').length, 2)
  h.unmount()
})

test('unmount and StrictMode-like cleanup invalidate outstanding stats responses', async () => {
  const h = harness()
  h.render()
  const first = h.pending[0]
  h.unmount()
  assert.equal(first.options.signal.aborted, true)
  reply(first, stats(999, 888))
  await flush()
})

test('GPT-to-DS-to-GPT clicks clear previous quota before a new response arrives', async () => {
  const h = harness('gpt')
  h.render()
  reply(h.pending[1], quota)
  await flush()
  h.render()
  assert.equal(h.row('5 小时'), '5 小时77%')
  h.elements('button', 'dsh-usg_view')[0].props.onClick()
  h.render()
  h.elements('button', 'dsh-usg_view')[1].props.onClick()
  h.render()
  assert.equal(h.row('5 小时'), '5 小时…')
  h.unmount()
})

test('the Kimi button polls its own route and renders every reported window', async () => {
  const h = harness()
  h.render()
  reply(h.pending[0], stats(1000, 2000))
  await flush()
  h.render()
  h.elements('button', 'dsh-usg_view')[2].props.onClick()
  h.render()
  h.render() // flush the previous view's effect update before receiving the new status
  assert.equal(h.saved.get('dsh.usage.view.v1'), 'kimi')
  assert.deepEqual(h.elements('button', 'dsh-usg_view').map(b => b.props['aria-pressed']), [false, false, true, false])
  const statuses = h.pending.filter(p => p.url === '/kimi-code/api/status')
  assert.equal(statuses.length, 1, 'the Kimi view must poll its provider route once')
  assert.equal(h.row('5 小时'), '5 小时…')
  reply(statuses[0], kimi)
  await flush()
  h.render()
  assert.equal(h.row('5 小时'), '5 小时77%')
  assert.equal(h.row('7 天'), '7 天60%')
  assert.equal(h.row('Kimi Code 池'), 'Kimi Code 池90%')
  assert.equal(h.row('今日用量'), '今日用量1.0K')
  h.unmount()
})

test('the refresh label names the active provider, including Kimi', () => {
  const h = harness('kimi')
  h.render()
  const button = h.elements('button', 'dsh-usg_refresh')[0]
  assert.match(button.props['aria-label'], /Kimi/)
  assert.equal(button.props.title, button.props['aria-label'])
  h.unmount()
})

test('a stale balance shows the refresh notice instead of passing the frozen number off as fresh', async () => {
  const h = harness()
  h.render()
  reply(h.pending[0], { ok: true, today: { tokens: { total: 10 } }, month: { tokens: { total: 20 } },
    balance: { currency: 'CNY', total: 9.67, granted: 0, toppedUp: 9.67, stale: true } })
  await flush()
  h.render()
  assert.equal(h.row('余额'), '余额¥9.67')
  const notice = h.elements('div', 'dsh-usg_notice')
  assert.equal(notice.length, 1)
  assert.match(h.text(notice[0]), /余额未刷新/)
  h.unmount()
})

test('Gem view shows 2 quota rows, switches inner Gemini/Claude tabs without extra fetches, and refreshes with ?refresh=1', async () => {
  const gemPayload = {
    ok: true,
    value: {
      status: 'ready',
      stale: false,
      groups: {
        gemini: {
          fiveHour: { remainingPercent: 90, resetsAt: null },
          weekly: { remainingPercent: 95, resetsAt: null },
        },
        claude: {
          fiveHour: { remainingPercent: 100, resetsAt: null },
          weekly: { remainingPercent: 36, resetsAt: null },
        },
      },
    },
  }
  const h = harness()
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_subview').length, 0, 'non-Gem views must not show Gem sub-tabs')
  assert.equal(h.pending.filter(p => p.url.startsWith('/api/usage/agy-quota')).length, 0)
  reply(h.pending[0], stats(1000, 2000))
  await flush()
  h.render()

  // Switch to Gem tab
  h.elements('button', 'dsh-usg_view')[3].props.onClick()
  h.render()
  h.render()
  assert.equal(h.saved.get('dsh.usage.view.v1'), 'gem')
  assert.deepEqual(h.elements('button', 'dsh-usg_view').map(b => b.props['aria-pressed']), [false, false, false, true])

  const subtabs = h.elements('button', 'dsh-usg_subview')
  assert.deepEqual(subtabs.map(b => [h.text(b), b.props['aria-pressed']]), [['Gemini', true], ['Claude', false]])

  const agyReqs = h.pending.filter(p => p.url === '/api/usage/agy-quota')
  assert.equal(agyReqs.length, 1)
  assert.equal(h.row('5 小时'), '5 小时…')
  assert.equal(h.row('7 天'), '7 天…')

  reply(agyReqs[0], gemPayload)
  await flush()
  h.render()
  assert.equal(h.elements('div', 'dsh-usg_quota').length, 2, 'Gem must render 2 quota rows')
  assert.equal(h.row('5 小时'), '5 小时90%')
  assert.equal(h.row('7 天'), '7 天95%')
  assert.equal(h.row('今日用量'), '今日用量1.0K')

  // Switch inner sub-tab to Claude: instant 2-row swap, zero extra network requests
  const beforeSwitchCount = h.pending.length
  h.elements('button', 'dsh-usg_subview')[1].props.onClick()
  h.render()
  assert.equal(h.saved.get('dsh.usage.gem.group.v1'), 'claude')
  assert.equal(h.pending.length, beforeSwitchCount, 'switching inner sub-tab must not re-fetch agy')
  assert.deepEqual(h.elements('button', 'dsh-usg_subview').map(b => b.props['aria-pressed']), [false, true])
  assert.equal(h.elements('div', 'dsh-usg_quota').length, 2)
  assert.equal(h.row('5 小时'), '5 小时100%')
  assert.equal(h.row('7 天'), '7 天36%')

  // Manual refresh in Gem view requests ?refresh=1 and keeps button disabled until agy-quota finishes
  const refreshBtn = h.elements('button', 'dsh-usg_refresh')[0]
  assert.match(refreshBtn.props['aria-label'], /Gem/)
  refreshBtn.props.onClick()
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_refresh')[0].props.disabled, true)
  const forcedStats = h.pending.find(p => p.url === '/api/usage/stats?refresh=1')
  const forcedAgy = h.pending.find(p => p.url === '/api/usage/agy-quota?refresh=1')
  assert.ok(forcedStats)
  assert.ok(forcedAgy)

  // Stats resolves first; button stays disabled while slow agy-quota?refresh=1 is still running
  reply(forcedStats, stats(3000, 4000))
  await flush()
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_refresh')[0].props.disabled, true)

  // agy-quota?refresh=1 resolves; button re-enables and updates Claude reading
  reply(forcedAgy, {
    ok: true,
    value: {
      status: 'ready',
      stale: false,
      groups: {
        gemini: { fiveHour: { remainingPercent: 85, resetsAt: null }, weekly: { remainingPercent: 94, resetsAt: null } },
        claude: { fiveHour: { remainingPercent: 88, resetsAt: null }, weekly: { remainingPercent: 35, resetsAt: null } },
      },
    },
  })
  await flush()
  h.render()
  assert.equal(h.elements('button', 'dsh-usg_refresh')[0].props.disabled, false)
  assert.equal(h.row('5 小时'), '5 小时88%')
  assert.equal(h.row('7 天'), '7 天35%')
  h.unmount()
})
