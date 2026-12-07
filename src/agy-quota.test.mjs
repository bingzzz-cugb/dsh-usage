import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve as pathResolve } from 'node:path'
import test from 'node:test'
import {
  AGY_CACHE_TTL_MS,
  agySpawnOptions,
  agyUpdateCheckPaths,
  createAgyQuotaService,
  defaultRunAgy,
  parseAgyCliUsage,
  preemptAgyAutoUpdate,
  GEM_QUOTA_SETTINGS_FILE,
  LEGACY_ACP_SETTINGS_FILE,
  readAntigravitySettings,
  readGemQuotaSettings,
  resolveAgyBinary,
} from './agy-quota.ts'

const sampleStdout = (gemini5h = 0.896, claudeWeekly = 0.362) => JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  duration_seconds: 0,
  num_turns: 0,
  usage: { total_tokens: 0 },
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.952, reset_time: '2026-11-21T05:34:49Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: gemini5h, reset_time: '2026-11-15T10:22:23Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-weekly', window: 'weekly', remaining_fraction: claudeWeekly, reset_time: '2026-11-20T16:47:21Z' },
            { id: '3p-5h', window: '5h', remaining_fraction: 1, reset_time: '2026-11-15T13:04:23Z' },
          ],
        },
      ],
    },
  },
})

test('parses live agy /usage JSON output into Gemini and Claude groups with Unix second resets', () => {
  const parsed = parseAgyCliUsage({ stdout: 'Checking update...\n' + sampleStdout(), stderr: '', exitCode: 0 })
  assert.equal(parsed.status, 'ready')
  assert.deepEqual(parsed.gemini, {
    fiveHour: { remainingPercent: 90, resetsAt: Math.floor(Date.parse('2026-11-15T10:22:23Z') / 1000) },
    weekly: { remainingPercent: 95, resetsAt: Math.floor(Date.parse('2026-11-21T05:34:49Z') / 1000) },
  })
  assert.deepEqual(parsed.claude, {
    fiveHour: { remainingPercent: 100, resetsAt: Math.floor(Date.parse('2026-11-15T13:04:23Z') / 1000) },
    weekly: { remainingPercent: 36, resetsAt: Math.floor(Date.parse('2026-11-20T16:47:21Z') / 1000) },
  })
})

test('detects explicit sign-out errors without confusing generic failures with sign-out', () => {
  const signedOut = parseAgyCliUsage({
    stdout: '',
    stderr: 'Error: Antigravity is not signed in. Please run agy login first.',
    exitCode: 1,
  })
  assert.equal(signedOut.status, 'signed-out')

  const genericErr = parseAgyCliUsage({
    stdout: '',
    stderr: 'network timeout connecting to upstream',
    exitCode: 1,
  })
  assert.equal(genericErr.status, 'unavailable')
})

test('settings gate blocks agy process execution when enabled is explicitly false', async () => {
  let spawns = 0
  const service = createAgyQuotaService({
    settingsPath: () => 'C:\\fake\\antigravity-acp-settings.json',
    readFileFn: async () => JSON.stringify({ version: 1, enabled: false, binaryPath: null }),
    runAgyFn: async () => { spawns++; return { stdout: sampleStdout(), stderr: '', exitCode: 0 } },
  })

  const normal = await service.read(false)
  const forced = await service.read(true)
  assert.equal(spawns, 0)
  assert.equal(normal.value.status, 'disabled')
  assert.equal(forced.value.status, 'disabled')

  const missingSettings = await readAntigravitySettings('C:\\missing.json', async () => { throw new Error('ENOENT') })
  assert.deepEqual(missingSettings, { enabled: true, binaryPath: null })
})

test('resolves executable path in priority order: configured -> env -> ~/.gemini/bin/agy.exe', async () => {
  const homeAgy = pathResolve('C:\\Users\\demo', '.gemini', 'bin', 'agy.exe')
  const existing = new Set([homeAgy, 'D:\\env\\agy.exe'])
  const fromEnv = await resolveAgyBinary('C:\\missing\\agy.exe', {
    env: { DSH_ANTIGRAVITY_ACP_BIN: 'D:\\env\\agy.exe' },
    home: 'C:\\Users\\demo',
    platform: 'win32',
    isFileFn: async p => existing.has(p),
  })
  assert.equal(fromEnv, 'D:\\env\\agy.exe')

  const fromHome = await resolveAgyBinary(null, {
    env: {},
    home: 'C:\\Users\\demo',
    platform: 'win32',
    isFileFn: async p => existing.has(p),
  })
  assert.equal(fromHome, homeAgy)
})

test('deduplicates concurrent reads (single-flight), caches for 10m, and preserves stale reading on failure', async () => {
  let clock = 1_000_000
  let spawns = 0
  let shouldFail = false
  let releaseProbe
  const service = createAgyQuotaService({
    now: () => clock,
    settingsPath: () => 'C:\\missing.json',
    readFileFn: async () => { throw new Error('ENOENT') },
    isFileFn: async () => true,
    runAgyFn: async (_bin, args) => {
      assert.deepEqual(args, ['-p', '/usage', '--output-format', 'json'])
      spawns++
      await new Promise(r => { releaseProbe = r })
      if (shouldFail) return { stdout: '', stderr: 'upstream 503', exitCode: 1 }
      return { stdout: sampleStdout(spawns === 1 ? 0.90 : 0.75), stderr: '', exitCode: 0 }
    },
  })

  // Concurrent calls share one child process
  const p1 = service.read(false)
  const p2 = service.read(false)
  await new Promise(r => setImmediate(r))
  assert.equal(spawns, 1)
  releaseProbe()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.value.groups.gemini.fiveHour.remainingPercent, 90)
  assert.equal(r2.value.groups.gemini.fiveHour.remainingPercent, 90)
  assert.equal(r1.value.stale, false)

  // Within 10-minute TTL -> served from cache without spawning agy
  clock += AGY_CACHE_TTL_MS - 1000
  const cached = await service.read(false)
  assert.equal(spawns, 1)
  assert.equal(cached.value.groups.gemini.fiveHour.remainingPercent, 90)

  // Forced refresh (?refresh=1) bypasses cache
  const pForce = service.read(true)
  await new Promise(r => setImmediate(r))
  assert.equal(spawns, 2)
  releaseProbe()
  const refreshed = await pForce
  assert.equal(refreshed.value.groups.gemini.fiveHour.remainingPercent, 75)

  // Transient failure after TTL expiry keeps previous reading marked stale
  clock += AGY_CACHE_TTL_MS + 1000
  shouldFail = true
  const pFail = service.read(false)
  await new Promise(r => setImmediate(r))
  assert.equal(spawns, 3)
  releaseProbe()
  const staleRes = await pFail
  assert.equal(staleRes.value.status, 'ready')
  assert.equal(staleRes.value.stale, true)
  assert.equal(staleRes.value.groups.gemini.fiveHour.remainingPercent, 75)
})

test('spawn options hide the console instead of detaching (root cause of the refresh black box)', () => {
  // detached:true (DETACHED_PROCESS) makes the CUI child allocate a fresh console, which Windows
  // Terminal then shows as a real window for ~286 ms; windowsHide:true gives a headless console.
  const win = agySpawnOptions('win32')
  assert.equal(win.detached, undefined)
  assert.equal(win.windowsHide, true)
  assert.equal(win.timeout, 20000)
  const posix = agySpawnOptions('linux')
  assert.equal(posix.detached, undefined)
  assert.equal(posix.windowsHide, true)
})

test('the legacy ACP settings file no longer gates the view: only its binaryPath is a hint', async () => {
  const legacyPath = 'C:\\fake\\antigravity-acp-settings.json'
  const ownPath = 'C:\\fake\\dsh-usage-gem-quota.json'
  const reads = []
  const service = createAgyQuotaService({
    settingsPath: () => ownPath,
    legacySettingsPath: () => legacyPath,
    readFileFn: async path => {
      reads.push(path)
      if (path === ownPath) throw new Error('ENOENT')
      // The ACP line is switched off, yet the card must still read the quota.
      return JSON.stringify({ version: 1, enabled: false, binaryPath: 'C:\\legacy\\agy.exe' })
    },
    isFileFn: async path => path === 'C:\\legacy\\agy.exe',
    runAgyFn: async binary => {
      assert.equal(binary, 'C:\\legacy\\agy.exe')
      return { stdout: sampleStdout(), stderr: '', exitCode: 0 }
    },
  })

  const res = await service.read(true)
  assert.equal(res.value.status, 'ready')
  assert.equal(res.value.groups.gemini.weekly.remainingPercent, 95)
  assert.deepEqual(reads, [ownPath, legacyPath])
})

test('readGemQuotaSettings takes the gate from the own file and the binary hint from the legacy one', async () => {
  const settings = await readGemQuotaSettings(
    'own.json',
    'legacy.json',
    async path => path === 'own.json'
      ? JSON.stringify({ version: 1, enabled: false })
      : JSON.stringify({ version: 1, enabled: true, binaryPath: 'C:\\legacy\\agy.exe' }),
  )
  assert.deepEqual(settings, { enabled: false, binaryPath: null, legacyBinaryPath: 'C:\\legacy\\agy.exe' })

  const bothMissing = await readGemQuotaSettings('a.json', 'b.json', async () => { throw new Error('ENOENT') })
  assert.deepEqual(bothMissing, { enabled: true, binaryPath: null, legacyBinaryPath: null })
})

test('defaults point at the view-owned file and keep the ACP file as a secondary hint', async () => {
  const reads = []
  const service = createAgyQuotaService({
    home: () => 'C:\\Users\\demo',
    readFileFn: async path => { reads.push(path); throw new Error('ENOENT') },
    isFileFn: async () => false,
    runAgyFn: async () => ({ stdout: '', stderr: 'not signed in', exitCode: 1 }),
  })
  await service.read(true)
  assert.deepEqual(reads, [
    pathResolve('C:\\Users\\demo', '.dsh', 'storages', GEM_QUOTA_SETTINGS_FILE),
    pathResolve('C:\\Users\\demo', '.dsh', 'storages', LEGACY_ACP_SETTINGS_FILE),
  ])
})

test('defaultRunAgy captures stdout from a real child process', async () => {
  const res = await defaultRunAgy(process.execPath, ['-e', 'process.stdout.write("ok-json")'])
  assert.equal(res.exitCode, 0)
  assert.equal(res.stdout, 'ok-json')
})

test('agyUpdateCheckPaths resolves both root and updater last_check.timestamp paths with env precedence', () => {
  assert.deepEqual(agyUpdateCheckPaths({}, 'C:\\Users\\demo'), [
    pathResolve('C:\\Users\\demo', '.gemini', 'antigravity-cli', 'last_check.timestamp'),
    pathResolve('C:\\Users\\demo', '.gemini', 'antigravity-cli', 'updater', 'last_check.timestamp'),
  ])
  assert.deepEqual(agyUpdateCheckPaths({ GEMINI_CLI_HOME: 'D:\\gem-home' }, 'C:\\Users\\demo'), [
    pathResolve('D:\\gem-home', 'antigravity-cli', 'last_check.timestamp'),
    pathResolve('D:\\gem-home', 'antigravity-cli', 'updater', 'last_check.timestamp'),
  ])
  assert.deepEqual(
    agyUpdateCheckPaths({ ANTIGRAVITY_APP_DATA_DIR: 'D:\\custom-agy', GEMINI_CLI_HOME: 'D:\\gem-home' }, 'C:\\Users\\demo'),
    [
      pathResolve('D:\\custom-agy', 'last_check.timestamp'),
      pathResolve('D:\\custom-agy', 'updater', 'last_check.timestamp'),
    ],
  )
})

test('preemptAgyAutoUpdate refreshes stale last_check.timestamp files so agy takes its <15m fast path', () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'dsh-usage-preempt-'))
  try {
    const [rootStamp, updaterStamp] = agyUpdateCheckPaths({}, tempHome)
    const staleSec = Math.floor((Date.now() - 3600_000) / 1000)
    mkdirSync(pathResolve(tempHome, '.gemini', 'antigravity-cli', 'updater'), { recursive: true })
    writeFileSync(rootStamp, '')
    writeFileSync(updaterStamp, '')
    utimesSync(rootStamp, staleSec, staleSec)
    utimesSync(updaterStamp, staleSec, staleSec)

    const nowMs = Date.now()
    const expectedSec = Math.floor(nowMs / 1000)
    preemptAgyAutoUpdate({ env: {}, home: tempHome, now: nowMs })

    assert.equal(Math.floor(statSync(rootStamp).mtimeMs / 1000), expectedSec)
    assert.equal(Math.floor(statSync(updaterStamp).mtimeMs / 1000), expectedSec)
  } finally {
    rmSync(tempHome, { recursive: true, force: true })
  }
})

test('agySpawnOptions passes quiet anti-updater env while preserving explicit caller overrides', () => {
  const opts = agySpawnOptions('win32', { PATH: 'C:\\Windows' })
  assert.equal(opts.windowsHide, true)
  assert.equal(opts.env.AGY_CLI_DISABLE_AUTO_UPDATE, '1')
  assert.equal(opts.env.AGY_CLI_INTERACTIVE_HEADLESS, '1')
  assert.equal(opts.env.AGY_CLI_NONINTERACTIVE_HEADLESS, '1')
  assert.equal(opts.env.BROWSER, 'none')
  assert.equal(opts.env.CI, '1')

  const overridden = agySpawnOptions('win32', { AGY_CLI_DISABLE_AUTO_UPDATE: '0', BROWSER: 'edge' })
  assert.equal(overridden.env.AGY_CLI_DISABLE_AUTO_UPDATE, '0')
  assert.equal(overridden.env.BROWSER, 'edge')
})

test('defaultRunAgy refreshes last_check.timestamp and injects quiet env before spawning the child', async () => {
  const tempHome = mkdtempSync(join(tmpdir(), 'dsh-usage-run-'))
  try {
    const [rootStamp, updaterStamp] = agyUpdateCheckPaths({}, tempHome)
    const staleSec = Math.floor((Date.now() - 3600_000) / 1000)
    mkdirSync(pathResolve(tempHome, '.gemini', 'antigravity-cli', 'updater'), { recursive: true })
    writeFileSync(rootStamp, '')
    writeFileSync(updaterStamp, '')
    utimesSync(rootStamp, staleSec, staleSec)
    utimesSync(updaterStamp, staleSec, staleSec)

    const beforeSec = Math.floor(Date.now() / 1000)
    const script = [
      'const fs = require("node:fs");',
      'const [r, u] = process.argv.slice(1);',
      'process.stdout.write(JSON.stringify({',
      '  rootSec: Math.floor(fs.statSync(r).mtimeMs / 1000),',
      '  updaterSec: Math.floor(fs.statSync(u).mtimeMs / 1000),',
      '  disableAutoUpdate: process.env.AGY_CLI_DISABLE_AUTO_UPDATE,',
      '}));',
    ].join(' ')

    const cleanEnv = { ...process.env }
    delete cleanEnv.ANTIGRAVITY_APP_DATA_DIR
    delete cleanEnv.GEMINI_CLI_HOME
    delete cleanEnv.AGY_CLI_DISABLE_AUTO_UPDATE
    const res = await defaultRunAgy(
      process.execPath,
      ['-e', script, rootStamp, updaterStamp],
      { env: cleanEnv, home: tempHome },
    )
    assert.equal(res.exitCode, 0)
    const obs = JSON.parse(res.stdout)
    assert.ok(obs.rootSec >= beforeSec, `expected root stamp >= ${beforeSec}, got ${obs.rootSec}`)
    assert.ok(obs.updaterSec >= beforeSec, `expected updater stamp >= ${beforeSec}, got ${obs.updaterSec}`)
    assert.equal(obs.disableAutoUpdate, '1')
  } finally {
    rmSync(tempHome, { recursive: true, force: true })
  }
})

