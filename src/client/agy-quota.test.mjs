import assert from 'node:assert/strict'
import test from 'node:test'
import { parseGemQuota } from './agy-quota.ts'

test('parses ready Gem envelope with both Gemini and Claude groups', () => {
  const parsed = parseGemQuota({
    ok: true,
    value: {
      status: 'ready',
      stale: false,
      fetchedAt: 1_795_000_000_000,
      groups: {
        gemini: {
          fiveHour: { remainingPercent: 90, resetsAt: 1_795_010_000 },
          weekly: { remainingPercent: 95, resetsAt: 1_795_500_000 },
        },
        claude: {
          fiveHour: { remainingPercent: 100, resetsAt: 1_795_020_000 },
          weekly: { remainingPercent: 36, resetsAt: null },
        },
      },
    },
  })
  assert.equal(parsed.status, 'ready')
  assert.equal(parsed.stale, false)
  assert.equal(parsed.gemini?.fiveHour?.remainingPercent, 90)
  assert.equal(parsed.gemini?.weekly?.remainingPercent, 95)
  assert.equal(parsed.claude?.fiveHour?.remainingPercent, 100)
  assert.equal(parsed.claude?.weekly?.remainingPercent, 36)
  assert.equal(parsed.claude?.weekly?.resetsAt, null)
})

test('preserves disabled, signed-out, stale, and degrades empty/corrupt envelopes to unavailable', () => {
  assert.equal(parseGemQuota({ ok: true, value: { status: 'disabled', stale: false, groups: null } }).status, 'disabled')
  assert.equal(parseGemQuota({ ok: true, value: { status: 'signed-out', stale: false, groups: null } }).status, 'signed-out')
  assert.equal(parseGemQuota({ ok: true, value: { status: 'ready', stale: true, groups: { gemini: null, claude: null } } }).status, 'unavailable')
  assert.equal(parseGemQuota({ ok: false }).status, 'unavailable')

  const stale = parseGemQuota({
    ok: true,
    value: {
      status: 'ready',
      stale: true,
      groups: {
        gemini: { fiveHour: { remainingPercent: 120, resetsAt: -5 }, weekly: null },
        claude: null,
      },
    },
  })
  assert.equal(stale.status, 'ready')
  assert.equal(stale.stale, true)
  assert.equal(stale.gemini?.fiveHour?.remainingPercent, 100)
  assert.equal(stale.gemini?.fiveHour?.resetsAt, null)
  assert.equal(stale.claude, null)
})
