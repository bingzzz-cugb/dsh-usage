// Reproduction + regression tests for the session-log scanner.
//
// Real-world bug being locked down (2026-09-28): the card's 今日用量 showed 0 even
// though the day's sessions were full of usage. Two independent gates hid them:
//   1. live sessions are written as `session.v4.jsonl.zstd`, but the scanner only
//      knew the v3/legacy names;
//   2. subagent sessions live in a directory named by a bare UUID (no `session-`
//      prefix), and the scanner required that prefix.
// Every case below goes through the real server code path: the module is bundled
// from src/index.ts and its registered /api/usage/stats handler is invoked against
// a throwaway HOME, so the assertions describe what the card would actually show.
import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import { buildSync } from 'esbuild'

/** Bundle the server entry once; esbuild drops the type-only cordis import. */
const bundled = buildSync({
  entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'node', target: 'node20',
  external: ['@deepseek-ai/cordis'], charset: 'ascii', write: false,
  define: { __USG_VERSION__: JSON.stringify('test') },
}).outputFiles[0].text
assert.ok(!bundled.includes('@deepseek-ai/cordis'), 'the bundled test module must not require cordis')

const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-usage-bundle-'))
const bundleFile = path.join(bundleDir, 'index.mjs')
fs.writeFileSync(bundleFile, bundled)
const plugin = await import(pathToFileURL(bundleFile).href)

/** One `assistant/message` carrying provider usage, in the real event shape. */
const usageEvent = (time, input, output, cache, seq) => JSON.stringify({
  type: 'assistant/message',
  ...(seq === undefined ? {} : { seq }),
  time,
  data: { usage: { inputTokens: input, outputTokens: output, cacheReadTokens: cache, totalTokens: input + output + cache } },
})

const sessionHeader = (id, opts = {}) => JSON.stringify({
  type: 'session',
  version: opts.version ?? 4,
  id,
  createdAt: opts.createdAt ?? Date.now(),
  ...(opts.isSeeded === undefined ? {} : { isSeeded: opts.isSeeded }),
  ...(opts.seedLength === undefined ? {} : { seedLength: opts.seedLength }),
  ...(opts.parentSession === undefined ? {} : { parentSession: opts.parentSession }),
  ...(opts.origin === undefined ? {} : { origin: opts.origin }),
})

const endSeedEvent = (time, inherited, seq) => JSON.stringify({
  type: 'session/end-seed',
  ...(seq === undefined ? {} : { seq }),
  time,
  data: inherited ? { inherited: true } : {},
})

function writeLog(home, project, sessionDir, fileName, lines, compress = true) {
  const dir = path.join(home, '.dsh', 'sessions', project, sessionDir)
  fs.mkdirSync(dir, { recursive: true })
  const body = lines.join('\n') + '\n'
  if (compress) fs.writeFileSync(path.join(dir, fileName), zstdCompressSync(Buffer.from(body)))
  else fs.writeFileSync(path.join(dir, fileName), body)
}

function newHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-usage-home-'))
  fs.mkdirSync(path.join(home, '.dsh', 'storages'), { recursive: true })
  return home
}

/** Invoke the plugin's real stats handler with HOME / USERPROFILE pointed at `home`. */
async function statsFor(home) {
  const prevUserProfile = process.env.USERPROFILE
  const prevHome = process.env.HOME
  process.env.USERPROFILE = home
  process.env.HOME = home
  try {
    const routes = []
    plugin.apply({ webServer: { register: (route) => routes.push(route) }, logger: { warn() {} } })
    const route = routes.find((candidate) => candidate.path === '/api/usage/stats')
    assert.ok(route, 'the plugin must register /api/usage/stats')
    const res = { status: 0, payload: '', writeHead(status) { this.status = status }, end(body) { this.payload = body } }
    await route.handler({ url: '/api/usage/stats?refresh=1' }, res) // refresh=1 bypasses the module's 30s cache
    assert.equal(res.status, 200)
    return JSON.parse(res.payload)
  } finally {
    if (prevUserProfile === undefined) delete process.env.USERPROFILE
    else process.env.USERPROFILE = prevUserProfile
    if (prevHome === undefined) delete process.env.HOME
    else process.env.HOME = prevHome
  }
}

const dayKey = (ms) => {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

test('counts a live v4 session in an unprefixed (subagent) directory', async () => {
  const home = newHome()
  const now = Date.now()
  writeLog(home, '--D-proj--', 'dab43f2c-e3de-4d6b-ba0d-23c99582b956', 'session.v4.jsonl.zstd', [
    usageEvent(now - 3000, 100, 50, 10),
    usageEvent(now - 2000, 100, 50, 10),
    usageEvent(now - 1000, 100, 50, 10),
  ])

  const stats = await statsFor(home)

  assert.equal(stats.today.date, dayKey(now))
  assert.equal(stats.today.requests, 3, 'all three v4 events must be counted')
  assert.equal(stats.today.tokens.input, 300)
  assert.equal(stats.today.tokens.output, 150)
  assert.equal(stats.today.tokens.cache, 30)
  assert.equal(stats.today.tokens.total, 480)
})

test('counts a live v4 session in a prefixed (main) directory', async () => {
  const home = newHome()
  const now = Date.now()
  writeLog(home, '--D-proj--', 'session-16c2e890-bbab-414e-b966-1ed81346eb29', 'session.v4.jsonl.zstd', [
    usageEvent(now - 1000, 200, 20, 5),
  ])

  const stats = await statsFor(home)

  assert.equal(stats.today.requests, 1)
  assert.equal(stats.today.tokens.total, 225)
})

test('layers legacy, v3 and v4 without counting the same event twice', async () => {
  const home = newHome()
  const t0 = Date.now() - 3000
  const t1 = Date.now() - 2000
  const t2 = Date.now() - 1000
  const project = '--D-proj--'
  const session = 'session-aaaa1111-bbbb-2222-cccc-333344445555'
  // v3 rewrites the whole session, so it repeats t0 and adds t1; v4 repeats both and adds t2.
  writeLog(home, project, session, 'session.jsonl.zstd', [usageEvent(t0, 1000, 0, 0)])
  writeLog(home, project, session, 'session.v3.jsonl.zstd', [usageEvent(t0, 1000, 0, 0), usageEvent(t1, 200, 0, 0)])
  writeLog(home, project, session, 'session.v4.jsonl.zstd', [
    usageEvent(t0, 1000, 0, 0), usageEvent(t1, 200, 0, 0), usageEvent(t2, 300, 0, 0),
  ])

  const stats = await statsFor(home)

  assert.equal(stats.today.requests, 3, 't0, t1 and t2 are each counted exactly once')
  assert.equal(stats.today.tokens.input, 1500)
})

test('keeps per-file increments idle when nothing changed between scans', async () => {
  const home = newHome()
  const now = Date.now()
  writeLog(home, '--D-proj--', 'plain-uuid-dir', 'session.v4.jsonl.zstd', [usageEvent(now - 1000, 7, 3, 1)])

  const first = await statsFor(home)
  const second = await statsFor(home)

  assert.equal(first.today.requests, 1)
  assert.equal(second.today.requests, 1, 'a rescan with no new bytes must not double count')
  assert.equal(second.today.tokens.input, 7)
})


test('heals a rewritten session log whose old byte offset now lands mid-frame', async () => {
  const home = newHome()
  const now = Date.now()
  const t0 = now - 3000
  const t1 = now - 2000
  const t2 = now - 1000
  const project = '--D-proj--'
  const session = 'session-54191c06-1d34-481e-9e62-eea0570ee81d'
  const logPath = path.join(home, '.dsh', 'sessions', project, session, 'session.v4.jsonl.zstd')

  // First pass: one event, one frame. The scanner records offset = end of that frame.
  writeLog(home, project, session, 'session.v4.jsonl.zstd', [usageEvent(t0, 1000, 0, 0)])
  const first = await statsFor(home)
  assert.equal(first.today.requests, 1, 'baseline: the single event is counted')

  // DSH rewrites the whole session log (it leaves a .bak-* copy in the real world), so
  // the same events and new ones end up in a *different* frame layout. The saved offset
  // now points inside this bigger frame instead of at a frame boundary.
  writeLog(home, project, session, 'session.v4.jsonl.zstd', [
    usageEvent(t0, 1000, 0, 0), usageEvent(t1, 200, 0, 0), usageEvent(t2, 300, 0, 0),
  ])
  const second = await statsFor(home)
  assert.equal(second.today.requests, 3, 'a mid-frame offset must trigger a full rescan, not silence the file forever')
  assert.equal(second.today.tokens.input, 1500, 'the rescan rebuilds this file from scratch, so t0 is not double counted')

  // After healing, ordinary appends keep working from the new, valid offset.
  fs.appendFileSync(logPath, zstdCompressSync(Buffer.from(usageEvent(now, 400, 0, 0) + '\n')))
  const third = await statsFor(home)
  assert.equal(third.today.requests, 4, 'later appended frames are still picked up incrementally')
  assert.equal(third.today.tokens.input, 1900)
})

test('does not double-count inherited usage when a v4 session is forked', async () => {
  const home = newHome()
  const now = Date.now()
  const t0 = now - 5000
  const t1 = now - 4000
  const tFork = now - 2000
  const project = '--D-proj--'
  const parentId = 'session-parent-1111'
  const forkId = 'session-fork-2222'

  // Parent session with two real assistant responses.
  writeLog(home, project, parentId, 'session.v4.jsonl.zstd', [
    sessionHeader(parentId, { createdAt: t0 - 100, isSeeded: false }),
    usageEvent(t0, 1000, 50, 200, 0),
    usageEvent(t1, 2000, 80, 400, 1),
  ])

  const beforeFork = await statsFor(home)
  assert.equal(beforeFork.month.requests, 2)
  assert.equal(beforeFork.month.tokens.input, 3000)

  // Forked session copies the parent prefix verbatim and terminates it with end-seed {inherited:true}.
  writeLog(home, project, forkId, 'session.v4.jsonl.zstd', [
    sessionHeader(forkId, { createdAt: tFork, isSeeded: true }),
    usageEvent(t0, 1000, 50, 200, 0),
    usageEvent(t1, 2000, 80, 400, 1),
    endSeedEvent(t1, true, 2),
  ])

  const afterFork = await statsFor(home)
  assert.equal(afterFork.month.requests, 2, 'forking a session without new turns must not add requests')
  assert.equal(afterFork.month.tokens.input, 3000, 'forking must not duplicate inherited input tokens')
  assert.equal(afterFork.month.tokens.cache, 600, 'forking must not duplicate inherited cache tokens')

  // Appending a real new turn to the forked session must count only the new turn.
  const forkPath = path.join(home, '.dsh', 'sessions', project, forkId, 'session.v4.jsonl.zstd')
  fs.appendFileSync(forkPath, zstdCompressSync(Buffer.from(usageEvent(now, 500, 25, 100, 3) + '\n')))

  const afterNewTurn = await statsFor(home)
  assert.equal(afterNewTurn.month.requests, 3, 'only the new turn in the fork is added')
  assert.equal(afterNewTurn.month.tokens.input, 3500)
  assert.equal(afterNewTurn.month.tokens.output, 155)
  assert.equal(afterNewTurn.month.tokens.cache, 700)
})

test('excludes all ancestor prefixes in chained forks while preserving own usage across ordinary resumes', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'

  // Session A (original): a1, ordinary resume end-seed {}, a2.
  const aEvents = [
    usageEvent(now - 9000, 1000, 0, 0, 0),
    endSeedEvent(now - 8500, false, 1),
    usageEvent(now - 8000, 2000, 0, 0, 2),
  ]
  writeLog(home, project, 'session-chain-a', 'session.v4.jsonl.zstd', [
    sessionHeader('session-chain-a', { createdAt: now - 9500, isSeeded: false }),
    ...aEvents,
  ])

  // Session B (forked from A): copies A + inherited marker, then own b1, ordinary resume {}, own b2.
  const bEvents = [
    ...aEvents,
    endSeedEvent(now - 8000, true, 3),
    usageEvent(now - 6000, 300, 0, 0, 4),
    endSeedEvent(now - 5500, false, 5),
    usageEvent(now - 5000, 400, 0, 0, 6),
  ]
  writeLog(home, project, 'session-chain-b', 'session.v4.jsonl.zstd', [
    sessionHeader('session-chain-b', { createdAt: now - 7000, isSeeded: true }),
    ...bEvents,
  ])

  // Session C (forked from B): copies all of B (including B's inherited marker!) + C's own inherited marker,
  // then own c1, ordinary resume {}, own c2.
  const cEvents = [
    ...bEvents,
    endSeedEvent(now - 5000, true, 7),
    usageEvent(now - 3000, 50, 0, 0, 8),
    endSeedEvent(now - 2500, false, 9),
    usageEvent(now - 2000, 60, 0, 0, 10),
  ]
  writeLog(home, project, 'session-chain-c', 'session.v4.jsonl.zstd', [
    sessionHeader('session-chain-c', { createdAt: now - 4000, isSeeded: true }),
    ...cEvents,
  ])

  const stats = await statsFor(home)
  assert.equal(stats.today.requests, 6, 'each of a1, a2, b1, b2, c1, c2 must be counted once')
  assert.equal(stats.today.tokens.input, 3810, '1000+2000+300+400+50+60 without ancestor duplication or resume loss')
})

test('handles incremental scans split across zstd frames of a seeded session', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'
  const forkId = 'session-split-frames'
  const dir = path.join(home, '.dsh', 'sessions', project, forkId)
  fs.mkdirSync(dir, { recursive: true })
  const logPath = path.join(dir, 'session.v4.jsonl.zstd')

  // Frame 1: header + ancestor event, before any inherited end-seed marker arrives.
  fs.writeFileSync(logPath, zstdCompressSync(Buffer.from([
    sessionHeader(forkId, { createdAt: now - 5000, isSeeded: true }),
    usageEvent(now - 9000, 1000, 0, 0, 0),
  ].join('\n') + '\n')))
  const pass1 = await statsFor(home)
  assert.equal(pass1.today.requests, 0, 'must not count seeded events before the inherited marker')

  // Frame 2: an intermediate ancestor inherited marker + ancestor B event (before C's final marker).
  fs.appendFileSync(logPath, zstdCompressSync(Buffer.from([
    endSeedEvent(now - 9000, true, 1),
    usageEvent(now - 7000, 2000, 0, 0, 2),
  ].join('\n') + '\n')))
  await statsFor(home)

  // Frame 3: C's final inherited marker + C's first own event.
  fs.appendFileSync(logPath, zstdCompressSync(Buffer.from([
    endSeedEvent(now - 7000, true, 3),
    usageEvent(now - 2000, 300, 0, 0, 4),
  ].join('\n') + '\n')))
  const pass3 = await statsFor(home)
  assert.equal(pass3.today.requests, 1, 'final inherited marker must purge earlier ancestor events')
  assert.equal(pass3.today.tokens.input, 300)

  // Frame 4: ordinary follow-up turn in C.
  fs.appendFileSync(logPath, zstdCompressSync(Buffer.from(
    usageEvent(now - 1000, 400, 0, 0, 5) + '\n',
  )))
  const pass4 = await statsFor(home)
  assert.equal(pass4.today.requests, 2)
  assert.equal(pass4.today.tokens.input, 700)
})

test('skips inherited prefix in legacy v0 session logs using header seedLength', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'

  writeLog(home, project, 'session-v0-parent', 'session.jsonl.zstd', [
    sessionHeader('session-v0-parent', { version: 0, createdAt: now - 8000 }),
    usageEvent(now - 7000, 1000, 0, 0, 10),
    usageEvent(now - 6000, 2000, 0, 0, 20),
  ])
  writeLog(home, project, 'session-v0-fork', 'session.jsonl.zstd', [
    sessionHeader('session-v0-fork', { version: 0, createdAt: now - 3000, seedLength: 21, parentSession: 'session-v0-parent' }),
    usageEvent(now - 7000, 1000, 0, 0, 10),
    usageEvent(now - 6000, 2000, 0, 0, 20),
    endSeedEvent(now - 3000, false, 21),
    usageEvent(now - 1000, 500, 0, 0, 25),
  ])

  const stats = await statsFor(home)
  assert.equal(stats.today.requests, 3)
  assert.equal(stats.today.tokens.input, 3500)
})

test('upgrades pre-fix usage state by rescanning and removing previously inflated fork usage', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'
  const forkId = 'session-old-state-fork'
  const today = dayKey(now)

  writeLog(home, project, forkId, 'session.v4.jsonl.zstd', [
    sessionHeader(forkId, { createdAt: now - 2000, isSeeded: true }),
    usageEvent(now - 6000, 9000, 0, 0, 0),
    endSeedEvent(now - 6000, true, 1),
    usageEvent(now - 1000, 250, 0, 0, 2),
  ])
  const logPath = path.join(home, '.dsh', 'sessions', project, forkId, 'session.v4.jsonl.zstd')
  const fileSize = fs.statSync(logPath).size

  // Seed a v0.4.5 state file where this fork is already at offset === size with inflated inherited tokens.
  const statePath = path.join(home, '.dsh', 'storages', 'worktable.usage.v1.json')
  fs.writeFileSync(statePath, JSON.stringify({
    v: 1,
    updatedAt: now - 500,
    days: { [today]: { input: 9250, output: 0, cache: 0, reasoning: 0, requests: 2 } },
    files: {
      [logPath]: {
        offset: fileSize,
        size: fileSize,
        days: { [today]: { input: 9250, output: 0, cache: 0, reasoning: 0, requests: 2 } },
        maxTime: now - 1000,
        threshold: 0,
      },
    },
    balance: null,
  }))

  const stats = await statsFor(home)
  assert.equal(stats.today.requests, 1, 'old state must be upgraded and rescanned so inherited usage is purged')
  assert.equal(stats.today.tokens.input, 250)
})

test('counts unseeded subagent sessions normally even when parentSession is set', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'

  writeLog(home, project, 'subagent-plain-uuid', 'session.v4.jsonl.zstd', [
    sessionHeader('subagent-plain-uuid', { createdAt: now - 3000, isSeeded: false, parentSession: 'session-root', origin: 'subagent' }),
    usageEvent(now - 2000, 100, 10, 0, 0),
    usageEvent(now - 1000, 200, 20, 0, 1),
  ])

  const stats = await statsFor(home)
  assert.equal(stats.today.requests, 2)
  assert.equal(stats.today.tokens.input, 300)
})

test('keeps inherited prefix excluded after healing a mid-frame rewrite on a forked session', async () => {
  const home = newHome()
  const now = Date.now()
  const project = '--D-proj--'
  const forkId = 'session-rewrite-fork'

  writeLog(home, project, forkId, 'session.v4.jsonl.zstd', [
    sessionHeader(forkId, { createdAt: now - 3000, isSeeded: true }),
    usageEvent(now - 6000, 5000, 0, 0, 0),
    endSeedEvent(now - 6000, true, 1),
    usageEvent(now - 2000, 100, 0, 0, 2),
  ])
  const first = await statsFor(home)
  assert.equal(first.today.requests, 1)
  assert.equal(first.today.tokens.input, 100)

  // Rewrite whole log in a single new frame (old offset now lands mid-frame).
  writeLog(home, project, forkId, 'session.v4.jsonl.zstd', [
    sessionHeader(forkId, { createdAt: now - 3000, isSeeded: true }),
    usageEvent(now - 6000, 5000, 0, 0, 0),
    endSeedEvent(now - 6000, true, 1),
    usageEvent(now - 2000, 100, 0, 0, 2),
    usageEvent(now - 1000, 300, 0, 0, 3),
  ])
  const second = await statsFor(home)
  assert.equal(second.today.requests, 2)
  assert.equal(second.today.tokens.input, 400)
})

