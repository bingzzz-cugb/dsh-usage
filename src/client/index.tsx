import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { css } from './styles'
import { NS, zh, en, type UsageKey } from './locales'
import type { GptQuota } from './gpt-quota'
import type { KimiQuota } from './kimi-quota'
import type { GemQuota, GemGroupKey } from './agy-quota'
import {
  loadUsageView,
  saveUsageView,
  loadGemGroup,
  saveGemGroup,
  quotaPresentation,
  startQuotaPolling,
  type UsageView,
} from './usage-card-view'

/**
 * dsh-usage 客户端：侧边栏独立「用量」卡片（sidebar.footer.action 座位，order 10，
 * 位于工作台之前）。数据源 /api/usage/stats，60s 轮询 + 手动刷新（?refresh=1 强制）。
 * 拖动：按住 ≡ 纵向拖动 → 固定悬浮（位置持久化 localStorage）；松手接近原位回停靠。
 */

type UsageStats = {
  ok?: boolean
  scannedAt?: number
  balance?: { currency?: string; total?: number; granted?: number; toppedUp?: number; updatedAt?: number; stale?: boolean } | null
  today?: { date?: string; tokens?: { total?: number; input?: number; output?: number; cache?: number } }
  month?: { month?: string; tokens?: { total?: number; input?: number; output?: number; cache?: number } }
}

const MIN_TOP = 56
const SNAP_PX = 10
const DOCK_KEY = 'dsh.usage.dock.v1'
/** 视图按钮与刷新按钮的文案键：新增线路只改这里，渲染循环不分支。 */
const VIEW_LABELS = {
  ds: 'dsView',
  gpt: 'gptView',
  kimi: 'kimiView',
  gem: 'gemView',
} as const satisfies Record<UsageView, UsageKey>
const REFRESH_LABELS = {
  ds: 'refresh',
  gpt: 'refreshGpt',
  kimi: 'refreshKimi',
  gem: 'refreshGem',
} as const satisfies Record<UsageView, UsageKey>
const VIEWS = ['ds', 'gpt', 'kimi', 'gem'] as const
const GEM_GROUPS = ['gemini', 'claude'] as const satisfies readonly GemGroupKey[]
const GEM_GROUP_LABELS = {
  gemini: 'gemGroupGemini',
  claude: 'gemGroupClaude',
} as const satisfies Record<GemGroupKey, UsageKey>
const GEM_GROUP_TITLES = {
  gemini: 'gemGroupGeminiTitle',
  claude: 'gemGroupClaudeTitle',
} as const satisfies Record<GemGroupKey, UsageKey>

function clampTop(top: number, maxTop: number): number {
  return Math.min(maxTop, Math.max(MIN_TOP, top))
}

function loadDockTop(): number | null {
  try {
    const raw = localStorage.getItem(DOCK_KEY)
    if (!raw) return null
    const j = JSON.parse(raw)
    return typeof j?.top === 'number' && Number.isFinite(j.top) ? j.top : null
  } catch { return null }
}

function saveDock(top: number | null): void {
  try {
    if (top == null) localStorage.removeItem(DOCK_KEY)
    else localStorage.setItem(DOCK_KEY, JSON.stringify({ top }))
  } catch { /* 存储不可用不影响拖动 */ }
}

/** token 数格式化：K / M / B（如 12.3K、4.56M、1.23B；不足 1K 显示原值） */
function fmtTokens(n?: number): string {
  if (n == null || !Number.isFinite(n)) return '—'
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B'
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return String(Math.round(n))
}

function paid(n?: number, currency: string = '¥'): string {
  return n == null || !Number.isFinite(n) ? '—' : currency + n.toFixed(2)
}

function UsageCard(props: { t?: (key: UsageKey, params?: Record<string, string>) => string; wide?: boolean }) {
  /** locale 座席 t；宿主未提供时回退 zh 词典（保持独立可用）。 */
  const t = (key: UsageKey, params?: Record<string, string>): string => {
    if (typeof props.t === 'function') {
      try { return props.t(key, params) } catch { /* 回退 zh */ }
    }
    let s: string = zh[key] ?? key
    if (params) for (const [k, v] of Object.entries(params)) s = s.replace('{' + k + '}', v)
    return s
  }

  const [data, setData] = useState<UsageStats | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [quotaRefreshing, setQuotaRefreshing] = useState(false)
  const [view, setView] = useState<UsageView>(() => loadUsageView())
  const [gemGroup, setGemGroup] = useState<GemGroupKey>(() => loadGemGroup())
  const [gptQuota, setGptQuota] = useState<GptQuota | null>(null)
  const [kimiQuota, setKimiQuota] = useState<KimiQuota | null>(null)
  const [gemQuota, setGemQuota] = useState<GemQuota | null>(null)
  const quotaSessionRef = useRef<ReturnType<typeof startQuotaPolling> | null>(null)
  const quotaRefreshGenRef = useRef(0)
  const [floatTop, setFloatTop] = useState<number | null>(() => loadDockTop())
  const [floatGeo, setFloatGeo] = useState<{ left: number; width: number } | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ startY: number; startRect: DOMRect; dragging: boolean } | null>(null)
  const statsRequestRef = useRef<{ controller: AbortController; generation: number } | null>(null)
  const statsGenerationRef = useRef(0)
  const busyRef = useRef(false)

  /** force=true 走 ?refresh=1 绕过服务端 30s 缓存（手动刷新按钮）；false 为 60s 自动轮询 */
  const fetchStats = useCallback(async (force: boolean) => {
    // 任何新请求在强制刷新在途时一律跳过：既防手动并发点击，也防 60s 轮询 tick
    // 抢占并中止更新的 ?refresh=1 请求（缓存响应不得覆盖新数据，否则按钮会卡死）
    if (busyRef.current) return
    statsRequestRef.current?.controller.abort()
    const controller = new AbortController()
    const generation = ++statsGenerationRef.current
    statsRequestRef.current = { controller, generation }
    if (force) { busyRef.current = true; setRefreshing(true) }
    try {
      const r = await fetch('/api/usage/stats' + (force ? '?refresh=1' : ''), { cache: 'no-store', signal: controller.signal })
      if (!r.ok) throw new Error(String(r.status))
      const j = (await r.json()) as UsageStats
      if (statsRequestRef.current?.generation === generation) { setData(j); setFailed(false) }
    } catch { if (statsRequestRef.current?.generation === generation) setFailed(true) }
    finally {
      if (statsRequestRef.current?.generation === generation) {
        statsRequestRef.current = null
        if (force) { busyRef.current = false; setRefreshing(false) }
      }
    }
  }, [])

  useEffect(() => {
    void fetchStats(false)
    const iv = window.setInterval(() => { void fetchStats(false) }, 60_000)
    return () => {
      window.clearInterval(iv)
      statsRequestRef.current?.controller.abort()
      statsRequestRef.current = null
      statsGenerationRef.current++
      busyRef.current = false
    }
  }, [fetchStats])

  useEffect(() => {
    // 切换视图清空旧额度：新视图的首次响应到达前只显示占位符，绝不闪上一条线路的读数。
    setGptQuota(null)
    setKimiQuota(null)
    setGemQuota(null)
    quotaRefreshGenRef.current++
    setQuotaRefreshing(false)
    const session = startQuotaPolling(view, quota => {
      if ('windows' in quota) setKimiQuota(quota)
      else if ('gemini' in quota) setGemQuota(quota)
      else setGptQuota(quota)
    })
    quotaSessionRef.current = session
    return () => {
      quotaSessionRef.current = null
      quotaRefreshGenRef.current++
      session.dispose()
    }
  }, [view])

  const selectView = (next: UsageView) => {
    if (next === view) return
    quotaSessionRef.current?.dispose()
    quotaSessionRef.current = null
    quotaRefreshGenRef.current++
    setQuotaRefreshing(false)
    saveUsageView(next)
    setView(next)
  }

  const selectGemGroup = (next: GemGroupKey) => {
    if (next === gemGroup) return
    saveGemGroup(next)
    setGemGroup(next)
  }

  const onRefresh = () => {
    void fetchStats(true)
    const session = quotaSessionRef.current
    if (!session || view === 'ds') return
    const gen = ++quotaRefreshGenRef.current
    setQuotaRefreshing(true)
    void session.refresh().finally(() => {
      if (quotaRefreshGenRef.current === gen) setQuotaRefreshing(false)
    })
  }

  // 悬浮态恢复：刷新页面后按持久化 top 重新取侧边栏停靠位几何
  useLayoutEffect(() => {
    if (floatTop != null && !floatGeo && rootRef.current) {
      const r = rootRef.current.getBoundingClientRect()
      setFloatGeo({ left: r.left, width: r.width })
    }
  }, [floatTop, floatGeo])

  // ── 拖动（≡ 手柄）──
  const onDown = (e: any) => {
    const root = rootRef.current
    if (!root) return
    dragRef.current = { startY: e.clientY, startRect: root.getBoundingClientRect(), dragging: false }
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch {}
  }
  const onMove = (e: any) => {
    const d = dragRef.current
    if (!d) return
    const dy = e.clientY - d.startY
    if (!d.dragging && Math.abs(dy) < 6) return
    d.dragging = true
    const maxTop = Math.max(MIN_TOP, window.innerHeight - d.startRect.height - 12)
    setFloatGeo({ left: d.startRect.left, width: d.startRect.width })
    setFloatTop(clampTop(d.startRect.top + dy, maxTop))
  }
  const onUp = (e: any) => {
    const d = dragRef.current
    dragRef.current = null
    if (!d || !d.dragging) return
    const maxTop = Math.max(MIN_TOP, window.innerHeight - d.startRect.height - 12)
    const rawTop = d.startRect.top + (e.clientY - d.startY)
    if (Math.abs(rawTop - d.startRect.top) < SNAP_PX) {
      // 落回原位：回归停靠态（不持久化悬浮位置）
      setFloatTop(null); saveDock(null)
      return
    }
    const next = clampTop(rawTop, maxTop)
    setFloatTop(next); saveDock(next)
  }
  const resetDock = () => { setFloatTop(null); saveDock(null) }

  if (props.wide === false) return null // 收起态侧边栏太窄，不渲染

  const isFloat = floatTop != null
  const isBusy = refreshing || quotaRefreshing
  const style = isFloat && floatGeo
    ? { position: 'fixed' as const, top: floatTop, left: floatGeo.left, width: floatGeo.width, zIndex: 70 }
    : undefined
  const bal = data?.balance
  const balanceText = bal
    ? paid(bal.total, bal.currency === 'USD' ? '$' : '¥')
    : failed ? t('unavailable') : null
  const quotaSnapshot = view === 'kimi' ? kimiQuota : view === 'gem' ? gemQuota : view === 'gpt' ? gptQuota : null
  const quotaView = quotaPresentation(quotaSnapshot, {
    ...zh,
    kimiView: t('kimiView'), gemView: t('gemView'),
    fiveHour: t('fiveHour'), weekly: t('weekly'),
    quotaLogin: t('quotaLogin'), gemQuotaLogin: t('gemQuotaLogin'),
    quotaDisabled: t('quotaDisabled'), quotaUnavailable: t('quotaUnavailable'),
    quotaStale: t('quotaStale'), quotaReset: t('quotaReset'),
    quotaMonth: t('quotaMonth'), quotaWindow: t('quotaWindow'),
  }, gemGroup)

  return (
    <div ref={rootRef} className={'dsh-usg_block' + (isFloat ? ' dsh-usg_float' : '')} style={style}>
      <div className="dsh-usg_divider" />
      <div className="dsh-usg_card">
        <div className="dsh-usg_head">
          <button
            type="button"
            className="dsh-usg_grip"
            title={t('drag')}
            aria-label={t('drag')}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onDoubleClick={resetDock}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden>
              <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </button>
          <span className="dsh-usg_title">{t('title')}</span>
          <div className="dsh-usg_views" role="group" aria-label={t('title')}>
            {VIEWS.map(option => <button
              key={option} type="button" className="dsh-usg_view" aria-pressed={view === option}
              onClick={() => selectView(option)}>{t(VIEW_LABELS[option])}</button>)}
          </div>
          <button
            type="button"
            className="dsh-usg_refresh"
            title={t(REFRESH_LABELS[view])}
            aria-label={t(REFRESH_LABELS[view])}
            disabled={isBusy}
            onClick={onRefresh}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden className={isBusy ? 'dsh-usg_spin' : undefined}>
              <path d="M13.4 8a5.4 5.4 0 1 1-1.6-3.85" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
              <path d="M13.6 1.6v3h-3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        {view === 'gem' && (
          <div className="dsh-usg_subhead">
            <div className="dsh-usg_subviews" role="group" aria-label={t('gemGroupLabel')}>
              {GEM_GROUPS.map(group => (
                <button
                  key={group}
                  type="button"
                  className="dsh-usg_subview"
                  aria-pressed={gemGroup === group}
                  title={t(GEM_GROUP_TITLES[group])}
                  onClick={() => selectGemGroup(group)}
                >
                  {t(GEM_GROUP_LABELS[group])}
                </button>
              ))}
            </div>
          </div>
        )}
        {view === 'ds' ? <div className="dsh-usg_row">
          <span className="dsh-usg_label">{t('balance')}</span>
          <span className="dsh-usg_value" title={bal?.stale ? t('balanceStale') : undefined}>{balanceText ?? '…'}</span>
        </div> : quotaView.rows.map((row, index) => <div className="dsh-usg_row dsh-usg_quota" key={index}>
          <span className="dsh-usg_label">{row.label}</span>
          <span className="dsh-usg_quota_detail">
            <span className="dsh-usg_num">{row.value}</span>
            {row.reset && <span className="dsh-usg_reset">{t('quotaReset', { time: row.reset })}</span>}
          </span>
        </div>)}
        {view === 'ds' && bal?.stale && <div className="dsh-usg_notice">{t('balanceStale')}</div>}
        {view !== 'ds' && quotaView.notice && <div className="dsh-usg_notice">{quotaView.notice}</div>}
        <div className="dsh-usg_row">
          <span className="dsh-usg_label">{t('today')}</span>
          <span className="dsh-usg_num">{fmtTokens(data?.today?.tokens?.total)}</span>
        </div>
        <div className="dsh-usg_row">
          <span className="dsh-usg_label">{t('month')}</span>
          <span className="dsh-usg_num">{fmtTokens(data?.month?.tokens?.total)}</span>
        </div>
      </div>
    </div>
  )
}

export const inject = ['slots', 'locale']

export function apply(ctx: any) {
  // 样式
  ctx.effect(() => {
    const style = document.createElement('style')
    style.setAttribute('data-dsh-plugin', 'dsh-usage')
    style.textContent = css
    document.head.appendChild(style)
    return () => { style.remove() }
  }, 'dsh-usage: styles')

  // locale 词典（宿主 locale 服务缺席时由 t 的回退分支兜底）
  ctx.effect(() => {
    if (ctx.locale?.register) return ctx.locale.register(NS, { zh, en })
  }, 'dsh-usage: dictionaries')

  // 侧边栏底部座位：order 10 → 渲染在工作台（order 20）之前，各自独立成块
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'dsh-usage',
    order: 10,
    locale: NS,
  }, UsageCard), 'dsh-usage: usage card')
}
