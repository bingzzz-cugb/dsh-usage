// Regression tests for the balance source.
//
// Real-world bug being locked down (2026-10-26): the card's DS 余额 sat at ¥17.52 for
// half a day. DSH had switched to account login and rewritten ~/.dsh/.credentials.yaml
// without the DEEPSEEK_API_KEY ref the plugin used to read, so every poll silently found
// no key, kept the last successful reading, and served it as fresh (`stale: false`).
// The fix reads the DSH account grant and asks Platform's wallet endpoint first; these
// tests pin both halves of that: the grant parser and the summary normalizer.
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

const bundled = buildSync({
  entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', target: 'node20',
  external: ['@deepseek-ai/cordis'], charset: 'ascii', write: false,
  define: { __USG_VERSION__: JSON.stringify('test') },
}).outputFiles[0].text

const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-usage-balance-'))
const bundleFile = path.join(bundleDir, 'index.mjs')
fs.writeFileSync(bundleFile, bundled)
const plugin = await import(pathToFileURL(bundleFile).href)

/** The real file layout: `refs` holds API keys, `records` holds the account grants. */
const credentials = ({ token = 'grant-token-value', issuer = 'https://platform.deepseek.com' } = {}) => `version: 1
refs:
  BAILIAN_TPP_API_KEY: sk-bailian-123
records:
  client-connection/browser-session:
    kind: secret
    payload:
      secret: browser-secret
  deepseek-account-platform/device:
    kind: device
    payload:
      id: 11111111-2222-3333-4444-555555555555
  deepseek-account-platform/default:
    kind: account
    payload:
      version: 1
      token: ${token}
      issuer: ${issuer}
`

test('reads the account grant even though refs, devices and browser sessions share the file', () => {
  assert.deepEqual(plugin.parseAccountGrant(credentials()),
    { token: 'grant-token-value', issuer: 'https://platform.deepseek.com' })
})

test('never mistakes a device or browser-session record for the account grant', () => {
  assert.equal(plugin.parseAccountGrant('version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-key\n'), null)
  const withoutToken = credentials().replace('      token: grant-token-value\n', '')
  assert.equal(plugin.parseAccountGrant(withoutToken), null)
  const notAUrl = credentials({ issuer: 'platform.deepseek.com' })
  assert.equal(plugin.parseAccountGrant(notAUrl), null)
})

test('strips quotes and a trailing slash so the request URL is well formed', () => {
  const quoted = credentials({ token: '"quoted-token"', issuer: 'https://platform.deepseek.com/' })
  assert.deepEqual(plugin.parseAccountGrant(quoted),
    { token: 'quoted-token', issuer: 'https://platform.deepseek.com' })
})

test('reads the live wallet shape and keeps recharge and bonus balances apart', () => {
  const live = { code: 0, msg: '', data: { biz_code: 0, biz_msg: '', biz_data: {
    normal_wallets: [{ currency: 'CNY', balance: '9.6677955400000000', token_estimation: '0' }],
    bonus_wallets: [{ currency: 'CNY', balance: '0', token_estimation: '0' }],
    total_costs: [{ currency: 'CNY', amount: '453.7081826600000000' }],
  } } }
  const parsed = plugin.balanceFromSummary(live)
  assert.equal(parsed.currency, 'CNY')
  assert.equal(parsed.toppedUp, 9.66779554)
  assert.equal(parsed.granted, 0)
  assert.equal(parsed.total, 9.66779554)
  assert.ok(parsed.updatedAt > 0)
})

test('adds the bonus wallet to the total, like /user/balance does with granted + topped up', () => {
  const parsed = plugin.balanceFromSummary({ normal_wallets: [{ currency: 'CNY', balance: 4 }],
    bonus_wallets: [{ currency: 'CNY', balance: '3.5' }] })
  assert.equal(parsed.total, 7.5)
  assert.equal(parsed.toppedUp, 4)
  assert.equal(parsed.granted, 3.5)
})

test('picks the CNY wallet when the summary lists several currencies', () => {
  const parsed = plugin.balanceFromSummary({ normal_wallets: [
    { currency: 'USD', balance: '1.00' },
    { currency: 'CNY', balance: '9.67' },
  ] })
  assert.equal(parsed.currency, 'CNY')
  assert.equal(parsed.total, 9.67)
})

test('returns null instead of a zero balance when no wallet carries a number', () => {
  for (const body of [
    {},
    { data: { biz_data: {} } },
    { normal_wallets: [], bonus_wallets: [] },
    { normal_wallets: [{ currency: 'CNY', balance: 'n/a' }] },
    { normal_wallets: 'nope' },
    null,
  ]) {
    assert.equal(plugin.balanceFromSummary(body), null, JSON.stringify(body))
  }
})
