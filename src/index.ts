import { Context } from '@deepseek-ai/cordis'
import { readdir, readFile, stat, writeFile, rename, mkdir } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { dirname, resolve as pathResolve } from 'node:path'
import { homedir } from 'node:os'
import { zstdDecompressSync } from 'node:zlib'
import { createAgyQuotaService } from './agy-quota'

/**
 * dsh-usage 服务端：余额 / token 用量（/api/usage/stats）。
 * 余额：优先 DSH 账号钱包（`{issuer}/api/v0/users/get_user_summary`，头部 x-dsh-auth-token，
 *       凭证取 ~/.dsh/.credentials.yaml 的 records/deepseek-account-platform/default）；
 *       账号凭证缺失时回退 DeepSeek 官方 /user/balance + refs/DEEPSEEK_API_KEY。
 *       两个来源都失败时保留上次读数并置 stale，绝不把冻结值当新值。
 * 用量：本地会话日志（session.v4.jsonl.zstd / session.v3.jsonl.zstd / session.jsonl.zstd，
 *       按代次逐 zstd 帧解压）中 assistant/message 的 provider usage
 *       （input/output/cache/reasoning tokens）按「天」聚合。
 * 持久化：~/.dsh/storages/worktable.usage.v1.json（沿用 v1 状态文件，升级无重扫成本）；
 *         增量扫描（按文件 offset 只读新帧）。30s 内存缓存 + stale-while-revalidate。
 */

declare const __USG_VERSION__: string
const PLUGIN_VERSION = typeof __USG_VERSION__ === 'undefined' ? 'dev' : __USG_VERSION__

export const name = 'dsh-usage'
export const inject = ['webServer']

export const HEALTH_PATH = '/api/usage/health'
export const STATS_PATH = '/api/usage/stats'
export const AGY_QUOTA_PATH = '/api/usage/agy-quota'

const CRED_FILE = () => pathResolve(homedir(), '.dsh', '.credentials.yaml')
const SESSIONS_ROOT = () => pathResolve(homedir(), '.dsh', 'sessions')
const USAGE_STATE_FILE = () => pathResolve(homedir(), '.dsh', 'storages', 'worktable.usage.v1.json')
const KEEP_DAYS = 800 // 状态里保留的天数桶上限（保证本月 + 上月 1 日跨月正确）

/** 会话日志候选文件名。带 false 的项为未压缩纯文本回退。
 *  DSH 会在同一会话上依次改写多个日志代次（session.jsonl → session.v3.jsonl → session.v4.jsonl），
 *  每一代都是「整段会话重写」而非严格超集：同一会话各代的时间跨度重叠，但各自记录的事件并不一致
 *  （实测某一代有时多、有时少）。因此不能二选一，也不能简单相加——采用「续写口径」：
 *  按代次从旧到新依次扫描，每一代只计入时间严格晚于此前各代已见最大事件时间的部分。
 *  代次清单必须与 DSH 实际写出的文件名保持同步：漏掉最新一代会让当天的用量整日显示为 0
 *  （2026-09-28 的 v4 就是这样丢的）。 */
const LOG_LAYERS: ReadonlyArray<ReadonlyArray<readonly [string, boolean]>> = [
  [['session.jsonl.zstd', true], ['session.jsonl', false]],
  [['session.v3.jsonl.zstd', true], ['session.v3.jsonl', false]],
  [['session.v4.jsonl.zstd', true], ['session.v4.jsonl', false]],
]

type DayBucket = { input: number; output: number; cache: number; reasoning: number; requests: number }
/** maxTime：该文件见过的自有事件最大时间戳，用作同会话后续代次文件的续写下界。
 *  threshold：本记录生效时的续写下界；与当前下界不符即整体重扫（下界只会随旧文件补扫而变）。
 *  isSeeded / seedEnded：v2–v4 分叉/继承会话状态；header.isSeeded=true 时，在最后一个
 *    `session/end-seed { inherited: true }` 之前的事件均继承自祖先会话，不计入本文件用量。
 *  seedLength：v0/v1 旧格式 header.seedLength 继承前缀上界（seq < seedLength 均跳过）。 */
type FileRec = {
  offset: number
  size: number
  days: Record<string, DayBucket>
  maxTime: number
  threshold: number
  isSeeded: boolean
  seedEnded: boolean
  seedLength: number
}
type BalanceInfo = { currency: string; total: number; granted: number; toppedUp: number; updatedAt: number; stale: boolean }
type UsageState = {
  v: number
  updatedAt: number
  days: Record<string, DayBucket>
  files: Record<string, FileRec>
  balance: Omit<BalanceInfo, 'stale'> | null
}

function json(res: any, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function emptyBucket(): DayBucket { return { input: 0, output: 0, cache: 0, reasoning: 0, requests: 0 } }

function emptyFileRec(threshold: number): FileRec {
  return { offset: 0, size: 0, days: {}, maxTime: 0, threshold, isSeeded: false, seedEnded: true, seedLength: 0 }
}

function localDateStr(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

/** 解析 .credentials.yaml 中的键值（DSH 标准格式：`version` + `refs:` 块内的缩进键值；去除引号）。
 *  允许前导空白，兼容 `refs:\n  DEEPSEEK_API_KEY: sk-...` 的嵌套缩进写法。 */
async function readCredentialsKey(key: string): Promise<string | null> {
  try {
    const raw = await readFile(CRED_FILE(), 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(line)
      if (m && m[1] === key) {
        let v = m[2].trim()
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1)
        return v || null
      }
    }
  } catch { /* 无凭证文件 */ }
  return null
}

/** DSH 账号（Platform）授权，和 `refs` 里的 API key 是两套独立凭证。 */
export type AccountGrant = { token: string; issuer: string }

/**
 * 从 `.credentials.yaml` 文本里取出 DSH 账号授权。
 * 结构：顶格 `records:`，其下缩进 2 的 `<插件>/<槽位>:` 记录块，块内是缩进更深的 `token:` / `issuer:`。
 * 只认 `deepseek-account-platform/default`：同段的 `/device` 是设备登记、`client-connection/browser-session`
 * 是浏览器会话，都不能当账号 token 用。
 */
export function parseAccountGrant(raw: string): AccountGrant | null {
  let inRecords = false
  let current: string | null = null
  let token: string | null = null
  let issuer: string | null = null
  for (const line of raw.split(/\r?\n/)) {
    const header = /^(\s*)([A-Za-z0-9_\-/]+)\s*:\s*(.*)$/.exec(line)
    if (!header) continue
    const indent = header[1].length
    const key = header[2]
    const value = header[3].trim()
    if (indent === 0) { inRecords = key === 'records'; current = null; continue }
    if (!inRecords) continue
    if (indent === 2) { current = value === '' ? key : null; continue }
    if (current !== 'deepseek-account-platform/default' || value === '') continue
    if (key === 'token') token = value.replace(/^['"]|['"]$/g, '')
    if (key === 'issuer') issuer = value.replace(/^['"]|['"]$/g, '')
  }
  if (!token || !issuer || !/^https?:\/\//.test(issuer)) return null
  return { token, issuer: issuer.replace(/\/+$/, '') }
}

async function readAccountGrant(): Promise<AccountGrant | null> {
  try { return parseAccountGrant(await readFile(CRED_FILE(), 'utf8')) }
  catch { return null }
}

/** 金额字段既可能是数字，也可能是 "9.6677955400000000" 这样的字符串。 */
function amount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/**
 * 从 Platform `get_user_summary` 的响应里取钱包余额。
 * 响应带两层信封（`{code,msg,data:{biz_code,biz_msg,biz_data}}`），逐层剥到 biz_data。
 * `normal_wallets` 是充值余额、`bonus_wallets` 是赠送余额，二者相加才等于官方 /user/balance 的
 * `total_balance = topped_up_balance + granted_balance` 口径。
 */
export function balanceFromSummary(body: unknown): Omit<BalanceInfo, 'stale'> | null {
  const root = body as any
  const data = root?.data ?? root
  const summary = data?.biz_data ?? data?.bizData ?? data
  const wallets = (list: unknown): any[] => (Array.isArray(list) ? list : [])
  const normalAll = wallets(summary?.normal_wallets ?? summary?.normalWallets)
  const bonusAll = wallets(summary?.bonus_wallets ?? summary?.bonusWallets)
  const funded = (list: any[]) => list.filter(w => w && amount(w?.balance) !== null)
  // 币种以「有数字的商品钱包」为准，且 CNY 优先：多币种账户里 USD 常排在前，
  // 直接用 [0] 会把人民币余额标成美元（2026-10-26 回归测试抓到）。
  const first = [...funded(normalAll), ...funded(bonusAll)].find(w => w.currency === 'CNY')
    ?? funded(normalAll)[0] ?? funded(bonusAll)[0]
  const currency = typeof first?.currency === 'string' && first.currency !== '' ? first.currency : 'CNY'
  const pick = (list: any[]) => funded(list).find(w => w.currency === currency) ?? null
  const normal = pick(normalAll)
  const bonus = pick(bonusAll)
  if (!normal && !bonus) return null
  const toppedUp = amount(normal?.balance) ?? 0
  const granted = amount(bonus?.balance) ?? 0
  return { currency, total: toppedUp + granted, granted, toppedUp, updatedAt: Date.now() }
}

/** DSH 账号钱包余额（Platform origin + x-dsh-auth-token；失败返回 null，调用方回退）。 */
async function fetchPlatformBalance(grant: AccountGrant): Promise<Omit<BalanceInfo, 'stale'> | null> {
  try {
    const j = await directGetJson(grant.issuer + '/api/v0/users/get_user_summary', {
      'x-dsh-auth-token': grant.token,
      accept: 'application/json',
    }, 8000)
    return balanceFromSummary(j)
  } catch { return null }
}

/** 直连 GET 并解析 JSON —— **不经任何代理**。
 *  为什么不用 fetch：Node 24 在 `NODE_USE_ENV_PROXY=1` 时（Clash 等工具常与
 *  `HTTPS_PROXY=http://127.0.0.1:7897` 一并设置）会把 `HTTPS_PROXY` 应用到该进程的**所有**
 *  fetch 请求，而 `NO_PROXY` 里通常没有 deepseek.com（Windows 系统代理的绕过表有，但 Node
 *  不看它）。那样 DeepSeek 余量就变成「必须开着代理」，退出 Clash 即失败。
 *  `node:http(s)` 核心不实现代理，因此这条路天然直连——这正是我们要的语义：
 *  DS 余量不依赖代理，而 GPT 额度由订阅插件用自己的 ProxyAgent 走代理，两者互不影响。 */
export function directGetJson(url: string, headers: Record<string, string>, timeoutMs: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const send = target.protocol === 'http:' ? httpRequest : httpsRequest
    const req = send(target, { method: 'GET', headers, agent: false }, (res) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => {
        const status = res.statusCode ?? 0
        if (status < 200 || status >= 300) { reject(new Error('HTTP ' + status)); return }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
        catch (err) { reject(err instanceof Error ? err : new Error(String(err))) }
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('timeout after ' + timeoutMs + 'ms')))
    req.on('error', reject)
    req.end()
  })
}

/** DeepSeek 余额（官方 /user/balance，直连；失败返回 null，调用方回退缓存）。 */
async function fetchDeepseekBalance(apiKey: string): Promise<Omit<BalanceInfo, 'stale'> | null> {
  try {
    const j: any = await directGetJson('https://api.deepseek.com/user/balance', {
      authorization: 'Bearer ' + apiKey,
      accept: 'application/json',
    }, 8000)
    const info = Array.isArray(j?.balance_infos) ? j.balance_infos[0] : null
    if (!info) return null
    return {
      currency: typeof info.currency === 'string' ? info.currency : 'CNY',
      total: Number(info.total_balance ?? 0),
      granted: Number(info.granted_balance ?? 0),
      toppedUp: Number(info.topped_up_balance ?? 0),
      updatedAt: Date.now(),
    }
  } catch { return null }
}

/** 解析 zstd 文件帧边界（标准帧 + 可跳过帧；blocks 只做尺寸跳过）。
 *  FCS（帧内容大小）标志位在描述符的 bit 6-7（单段帧下 FCS 长度 = 1/2/4/8 字节）；
 *  这里必须按标准读，否则任何写出非零 FCS 标志的 zstd 实现都会被整帧丢弃——
 *  实测 DSH 当前写出的 78 个日志 133640 个帧标志恒为 0，纠偏后结果逐帧一致。 */
function zstdFrameRanges(buf: Buffer): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  let off = 0
  while (off + 4 <= buf.length) {
    const magic = buf.readUInt32LE(off)
    if ((magic & 0xfffffff0) === 0x184d2a50) { // skippable frame
      off += 8 + buf.readUInt32LE(off + 4)
      continue
    }
    if (magic !== 0xfd2fb528) break // 尾部损坏/截断：停止
    const desc = buf[off + 4]
    const fcsFlag = (desc >> 6) & 0x3
    const single = (desc >> 5) & 0x1
    const checksum = (desc >> 2) & 0x1
    const dict = desc & 0x3
    let h = off + 5
    if (single) h += [1, 2, 4, 8][fcsFlag]
    else {
      h += 1
      if (fcsFlag === 1) h += 2
      else if (fcsFlag === 2) h += 4
      else if (fcsFlag === 3) h += 8
    }
    h += [0, 1, 2, 4][dict]
    let p = h
    let last = false
    while (!last && p + 3 <= buf.length) {
      const b0 = buf[p], b1 = buf[p + 1], b2 = buf[p + 2]
      last = (b0 & 1) === 1
      const bsize = (b0 >> 3) | (b1 << 5) | (b2 << 13)
      p += 3 + bsize
    }
    if (!last) break // 尾部不完整帧：留给下次扫描
    const end = p + (checksum ? 4 : 0)
    if (end <= off) break
    ranges.push([off, end])
    off = end
  }
  return ranges
}

/** 该位置是否能起一个新帧（标准帧魔数，或可跳过帧的 0x184D2A5? 魔数）。 */
function isZstdFrameStart(buf: Buffer, off: number): boolean {
  if (off + 4 > buf.length) return false
  const magic = buf.readUInt32LE(off)
  return magic === 0xfd2fb528 || (magic & 0xfffffff0) === 0x184d2a50
}

/** 在候选文件名中挑第一个存在的；返回绝对路径与是否 zstd 压缩。 */
async function pickLog(dir: string, candidates: ReadonlyArray<readonly [string, boolean]>): Promise<{ file: string; isZstd: boolean } | null> {
  for (const [candName, candZstd] of candidates) {
    const cand = pathResolve(dir, candName)
    try { await stat(cand); return { file: cand, isZstd: candZstd } } catch { /* 试下一个 */ }
  }
  return null
}

/** 增量扫描单个日志文件（只读 offset 之后的字节），把 usage 计入该文件的 days 归属。
 *  threshold > 0 时只统计 time 严格大于它的事件（v3 续写口径，避免与旧文件重复计数）。
 *  返回该文件见过的事件最大时间戳，供同会话的 v3 文件作续写下界。 */
async function scanFile(state: UsageState, file: string, isZstd: boolean, threshold: number): Promise<number> {
  let info
  try { info = await stat(file) } catch { return 0 }
  let rec = state.files[file]
  // 文件被截断/重写，或续写下界变化（首次启用、或旧文件补扫后基线抬升）：
  // 从 0 重新归属，旧归属随重置丢弃，防止重复计数。
  if (rec && (rec.offset > info.size || (rec.threshold ?? 0) !== threshold)) rec = undefined
  if (!rec) rec = emptyFileRec(threshold)
  if (rec.offset < info.size) {
    const buf = await readFile(file)
    // 自愈：DSH 会整文件重写会话日志（同目录留 session.v4.jsonl.zstd.bak-* 备份），
    // 重写后帧边界全部变化，上一版记录的 offset 会落进某一帧内部。此时 zstdFrameRanges
    // 从非帧首开始解析，第一个魔数对不上就 return []，offset 永不前进——该文件此后
    // 一个字也不再计入（真实事故：2026-11-17 三个会话的 offset 正好等于旧 .bak 的字节数，
    // 之后 226 个请求 / 5182 万 tokens 全部漏记）。offset 不再是帧首即整文件重扫：
    // days 由 files[*].days 重建，单文件重置不会与其它文件重复计数。
    let start = rec.offset
    if (isZstd && start > 0 && start < buf.length && !isZstdFrameStart(buf, start)) {
      rec = emptyFileRec(threshold)
      start = 0
    }
    const slice = buf.subarray(start, Math.min(info.size, buf.length))
    const ranges = isZstd ? zstdFrameRanges(slice) : [[0, slice.length] as [number, number]]
    let consumed = start
    for (const [s0, e0] of ranges) {
      if (e0 <= s0) continue
      let text: string
      try {
        text = isZstd ? zstdDecompressSync(slice.subarray(s0, e0)).toString('utf8') : slice.subarray(s0, e0).toString('utf8')
      } catch { break }
      consumed = Math.max(consumed, start + e0)
      for (const line of text.split('\n')) {
        // 不能用 line.includes('"tag"') 之类的子串预过滤：assistant 消息正文（reasoning/
        // content）里出现 "tag" 字样时会把整条合法 usage 事件误丢；下面按解析后的 type 判定。
        if (!line.trim() || line[0] !== '{') continue
        let ev: any
        try { ev = JSON.parse(line) } catch { continue }
        if (!ev || typeof ev !== 'object' || !ev.type) continue
        if (ev.type === 'session') {
          if (ev.isSeeded === true) {
            rec.isSeeded = true
            rec.seedEnded = false
          } else if (typeof ev.seedLength === 'number' && ev.seedLength > 0) {
            rec.seedLength = ev.seedLength
          }
          continue
        }
        // 分叉/旁问等继承会话（v2–v4）：每遇到 `session/end-seed { inherited: true }` 都说明此前
        // 事件均拷贝自祖先会话（连续分叉 A→B→C 会依次出现多条 inherited 标记，以最后一条为本会话的
        // inheritedEventCount 切分点；普通重载写入 `data: {}`，不带 inherited，不会清空自有统计）。
        if (ev.type === 'session/end-seed' && ev.data?.inherited === true) {
          rec.isSeeded = true
          rec.seedEnded = true
          rec.days = {}
          rec.maxTime = 0
          continue
        }
        if (rec.isSeeded && !rec.seedEnded) continue
        if (rec.seedLength > 0 && typeof ev.seq === 'number' && ev.seq < rec.seedLength) continue
        const t = typeof ev.time === 'number' ? ev.time : 0
        if (t > rec.maxTime) rec.maxTime = t
        if (ev.type !== 'assistant/message' || !ev.data?.usage) continue
        if (t <= threshold) continue // 续写口径：该时间段已由旧文件覆盖
        const u = ev.data.usage
        const input = Number(u.inputTokens) || 0
        const out = Number(u.outputTokens) || 0
        const cache = Number(u.cacheReadTokens) || 0
        const reason = Number(u.reasoningTokens) || 0
        if (input <= 0 && out <= 0 && cache <= 0) continue
        const day = localDateStr(t || Date.now())
        const b = rec.days[day] ?? (rec.days[day] = emptyBucket())
        b.input += input
        b.output += out
        b.cache += cache
        b.reasoning += reason
        b.requests += 1
      }
    }
    rec.offset = consumed
  }
  rec.size = info.size
  state.files[file] = rec
  return rec.maxTime
}

/** 扫描所有会话日志并重建全局 state.days。 */
async function scanSessionUsage(state: UsageState): Promise<void> {
  const root = SESSIONS_ROOT()
  let projects: string[] = []
  try {
    const dirents = await readdir(root, { withFileTypes: true })
    projects = dirents.filter((d) => d.isDirectory()).map((d) => d.name)
  } catch { projects = [] }

  const seen = new Set<string>()
  for (const proj of projects) {
    let sessions: string[] = []
    try {
      const dirents = await readdir(pathResolve(root, proj), { withFileTypes: true })
      // 目录名不足以判定是不是会话：主会话是 session-<uuid>，子代理会话直接用裸 uuid。
      // 因此一律尝试，由 pickLog 判断目录里到底有没有会话日志。
      sessions = dirents.filter((d) => d.isDirectory()).map((d) => d.name)
    } catch { continue }
    for (const sid of sessions) {
      const dir = pathResolve(root, proj, sid)
      // 逐代扫描：每代只补计晚于此前各代已见最大事件时间的部分，避免同一事件被重复计数
      let threshold = 0
      for (const layer of LOG_LAYERS) {
        const pick = await pickLog(dir, layer)
        if (!pick) continue
        const maxTime = await scanFile(state, pick.file, pick.isZstd, threshold)
        if (maxTime > threshold) threshold = maxTime
        seen.add(pick.file)
      }
    }
  }
  // 清理已不存在的文件记录
  for (const f of Object.keys(state.files)) if (!seen.has(f)) delete state.files[f]
  // 合并归属 → 全局 days
  const days: Record<string, DayBucket> = {}
  for (const f of Object.values(state.files)) {
    for (const [day, b] of Object.entries(f.days ?? {})) {
      const g = days[day] ?? (days[day] = emptyBucket())
      g.input += b.input; g.output += b.output; g.cache += b.cache
      g.reasoning += b.reasoning; g.requests += b.requests
    }
  }
  // 裁剪过期天数桶
  const cutoffDay = localDateStr(Date.now() - KEEP_DAYS * 86_400_000)
  for (const day of Object.keys(days)) if (day < cutoffDay) delete days[day]
  state.days = days
  state.updatedAt = Date.now()
}

async function loadUsageState(): Promise<UsageState> {
  try {
    const raw = await readFile(USAGE_STATE_FILE(), 'utf8')
    const j = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw)
    return {
      v: 1,
      updatedAt: Number(j.updatedAt) || 0,
      days: {},
      files: typeof j.files === 'object' && j.files
        ? Object.fromEntries(Object.entries(j.files).map(([k, f]: [string, any]) => {
            // 旧版状态没有 maxTime 或缺少分叉继承字段（isSeeded / seedEnded）：
            // 无法据此定续写下界或确认旧归属是否混入了分叉继承前缀，故强制 offset=0 重扫一次。
            const upgraded =
              typeof f?.maxTime === 'number' &&
              typeof f?.isSeeded === 'boolean' &&
              typeof f?.seedEnded === 'boolean'
            return [
              k,
              upgraded
                ? {
                    offset: Number(f?.offset) || 0,
                    size: Number(f?.size) || 0,
                    days: typeof f?.days === 'object' && f?.days ? f.days : {},
                    maxTime: Number(f.maxTime) || 0,
                    threshold: Number(f?.threshold) || 0,
                    isSeeded: f.isSeeded,
                    seedEnded: f.seedEnded,
                    seedLength: Number(f?.seedLength) || 0,
                  }
                : emptyFileRec(0),
            ]
          }))
        : {},
      balance: j.balance && typeof j.balance.total === 'number' ? j.balance : null,
    }
  } catch {
    return { v: 1, updatedAt: 0, days: {}, files: {}, balance: null }
  }
}

async function saveUsageState(state: UsageState): Promise<void> {
  try {
    const file = USAGE_STATE_FILE()
    await mkdir(dirname(file), { recursive: true })
    const tmp = file + '.tmp'
    await writeFile(tmp, JSON.stringify(state), 'utf8')
    await rename(tmp, file)
  } catch { /* 持久化失败不影响响应 */ }
}

function buildStatsResponse(state: UsageState): any {
  const now = Date.now()
  const todayKey = localDateStr(now)
  const monthKey = todayKey.slice(0, 7)
  const today = state.days[todayKey] ?? emptyBucket()
  const month = emptyBucket()
  for (const [day, b] of Object.entries(state.days)) {
    if (day.startsWith(monthKey)) {
      month.input += b.input; month.output += b.output; month.cache += b.cache
      month.reasoning += b.reasoning; month.requests += b.requests
    }
  }
  const bk = (b: DayBucket) => ({
    tokens: {
      input: b.input, output: b.output, cache: b.cache, reasoning: b.reasoning,
      total: b.input + b.output + b.cache,
    },
    requests: b.requests,
  })
  return {
    ok: true,
    scannedAt: state.updatedAt,
    balance: state.balance ? { ...state.balance, stale: false } : null,
    today: { date: todayKey, ...bk(today) },
    month: { month: monthKey, ...bk(month) },
  }
}

let usageCache: { data: any; inflight: Promise<any> | null; at: number } = { data: null, inflight: null, at: 0 }

/** 30s 内存缓存 + stale-while-revalidate；余额失败时回落上次成功值并标 stale。
 *  force=true（?refresh=1，手动刷新按钮）时绕过内存缓存，立即重新扫描与查询余额。 */
async function usageSnapshot(force = false): Promise<any> {
  if (!force && usageCache.data && Date.now() - usageCache.at < 30_000) return usageCache.data
  if (usageCache.inflight) return usageCache.inflight
  usageCache.inflight = (async () => {
    const state = await loadUsageState()
    await scanSessionUsage(state)
    // 余额来源：DSH 账号钱包（Platform，随登录态可用）优先；官方 API key 作为兜底。
    // 2026-10-26 起 DSH 改用账号登录，`.credentials.yaml` 里不再有 DEEPSEEK_API_KEY，
    // 旧实现因此每轮都拿不到 key、把冻结的旧值当新值一直发出去（卡片卡在 17.52）。
    const grant = await readAccountGrant()
    const platform = grant ? await fetchPlatformBalance(grant) : null
    const apiKey = platform ? null : await readCredentialsKey('DEEPSEEK_API_KEY')
    const fresh = platform ?? (apiKey ? await fetchDeepseekBalance(apiKey) : null)
    if (fresh) state.balance = fresh
    const out = buildStatsResponse(state)
    if (!fresh && state.balance) {
      // 本次一个来源都没成功：保留上次读数，但必须标 stale——卡片据此显示「未刷新」，而不是假装是新值。
      out.balance = { ...state.balance, stale: true }
    }
    await saveUsageState(state)
    usageCache.data = out
    usageCache.at = Date.now()
    return out
  })().finally(() => { usageCache.inflight = null })
  return usageCache.inflight
}

export function apply(ctx: Context) {
  const webServer = (ctx as any).webServer
  if (!webServer) {
    ctx.logger?.warn('[dsh-usage] ctx.webServer 不可用（headless profile？），跳过服务端路由')
    return
  }

  const agyQuota = createAgyQuotaService()

  webServer.register({
    kind: 'exact',
    path: HEALTH_PATH,
    handler: (_req: any, res: any) => {
      json(res, 200, { plugin: 'dsh-usage', version: PLUGIN_VERSION, ok: true })
    },
  })

  webServer.register({
    kind: 'exact',
    path: STATS_PATH,
    handler: async (req: any, res: any) => {
      try {
        const u = new URL(req.url ?? '/', 'http://dsh.internal')
        json(res, 200, await usageSnapshot(u.searchParams.get('refresh') === '1'))
      } catch (err) {
        json(res, 500, { ok: false, error: String(err) })
      }
    },
  })

  webServer.register({
    kind: 'exact',
    path: AGY_QUOTA_PATH,
    handler: async (req: any, res: any) => {
      try {
        const u = new URL(req.url ?? '/', 'http://dsh.internal')
        json(res, 200, await agyQuota.read(u.searchParams.get('refresh') === '1'))
      } catch (err) {
        json(res, 500, { ok: false, error: String(err) })
      }
    },
  })
}
