// The DeepSeek balance request must NOT depend on a proxy.
//
// Real-world bug (2026-09-28, user report): with Clash closed the balance stopped
// refreshing. Mechanism: the DSH process runs with `NODE_USE_ENV_PROXY=1` and
// `HTTPS_PROXY=http://127.0.0.1:7897` (Clash), so Node's global fetch routed the
// balance call through the proxy; `NO_PROXY` does not list deepseek.com (the
// Windows system-proxy bypass list does, but Node ignores that list). The fix is
// to issue that one request over node:http(s), which has no proxy support at all.
//
// The contrast case at the bottom runs only when this test process itself was
// started with NODE_USE_ENV_PROXY=1, and then proves the poisoned environment
// really does break global fetch while directGetJson still succeeds.
import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

const bundled = buildSync({
  entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', target: 'node20',
  external: ['@deepseek-ai/cordis'], charset: 'ascii', write: false,
  define: { __USG_VERSION__: JSON.stringify('test') },
}).outputFiles[0].text

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-usage-balance-'))
const bundleFile = path.join(scratch, 'index.mjs')
fs.writeFileSync(bundleFile, bundled)
const plugin = await import(pathToFileURL(bundleFile).href)

/** A local stand-in for api.deepseek.com. */
function serve(handler) {
  const server = http.createServer(handler)
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => server.close(done)),
    }))
  })
}

test('fetches and parses JSON directly even when HTTP(S)_PROXY point at a dead port', async () => {
  const previous = { http: process.env.HTTP_PROXY, https: process.env.HTTPS_PROXY }
  process.env.HTTP_PROXY = 'http://127.0.0.1:1'
  process.env.HTTPS_PROXY = 'http://127.0.0.1:1'
  const srv = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      balance_infos: [{ currency: 'CNY', total_balance: '12.34', granted_balance: '0.00', topped_up_balance: '12.34' }],
    }))
  })
  try {
    const json = await plugin.directGetJson(srv.url + '/user/balance', { accept: 'application/json' }, 4000)
    assert.equal(json.balance_infos[0].total_balance, '12.34')
  } finally {
    await srv.close()
    if (previous.http === undefined) delete process.env.HTTP_PROXY; else process.env.HTTP_PROXY = previous.http
    if (previous.https === undefined) delete process.env.HTTPS_PROXY; else process.env.HTTPS_PROXY = previous.https
  }
})

test('sends the caller headers verbatim', async () => {
  let seen = null
  const srv = await serve((req, res) => {
    seen = { auth: req.headers.authorization, accept: req.headers.accept, method: req.method }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{}')
  })
  try {
    await plugin.directGetJson(srv.url + '/user/balance', { authorization: 'Bearer sk-test', accept: 'application/json' }, 4000)
    assert.deepEqual(seen, { auth: 'Bearer sk-test', accept: 'application/json', method: 'GET' })
  } finally { await srv.close() }
})

test('rejects on a non-2xx response instead of returning a body', async () => {
  const srv = await serve((_req, res) => { res.writeHead(401); res.end('{"error":"bad key"}') })
  try {
    await assert.rejects(() => plugin.directGetJson(srv.url + '/user/balance', {}, 4000), /HTTP 401/)
  } finally { await srv.close() }
})

test('rejects when the server never answers (timeout)', async () => {
  const srv = await serve(() => { /* deliberately never respond */ })
  try {
    await assert.rejects(() => plugin.directGetJson(srv.url + '/user/balance', {}, 300), /timeout after 300ms/)
  } finally { await srv.close() }
})

// Contrast case: only meaningful when the environment is actually proxied.
const noProxy = (process.env.NO_PROXY ?? process.env.no_proxy ?? '')
const proxied = process.env.NODE_USE_ENV_PROXY === '1' && !noProxy.includes('127.0.0.1')
test('under NODE_USE_ENV_PROXY with a dead proxy, global fetch fails but directGetJson succeeds', { skip: !proxied }, async () => {
  const srv = await serve((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  try {
    let fetchFailed = false
    try { await fetch(srv.url + '/x') } catch { fetchFailed = true }
    assert.equal(fetchFailed, true, 'global fetch is expected to be routed into the dead proxy')
    assert.deepEqual(await plugin.directGetJson(srv.url + '/x', {}, 4000), { ok: true })
  } finally { await srv.close() }
})
