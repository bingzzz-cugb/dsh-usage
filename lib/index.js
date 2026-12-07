// src/index.ts

// src/index.ts
import { readdir, readFile as readFile2, stat as stat2, writeFile, rename, mkdir } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { dirname as dirname2, resolve as pathResolve2 } from "node:path";
import { homedir as homedir2 } from "node:os";
import { zstdDecompressSync } from "node:zlib";

// src/agy-quota.ts
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, resolve as pathResolve } from "node:path";
var AGY_CACHE_TTL_MS = 10 * 60 * 1e3;
var AGY_ERROR_TTL_MS = 60 * 1e3;
var AGY_EXEC_TIMEOUT_MS = 2e4;
var BINARY_ENV_VAR = "DSH_ANTIGRAVITY_ACP_BIN";
var GEM_QUOTA_SETTINGS_FILE = "dsh-usage-gem-quota.json";
var LEGACY_ACP_SETTINGS_FILE = "antigravity-acp-settings.json";
var AUTH_FAILURE_RE = /\b(?:not\s+(?:signed|logged)\s+in|please\s+(?:sign|log)\s+in|agy\s+(?:acp\s+--)?login|unauthenticated|authentication\s+required|login\s+required)\b/i;
var record = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
var finiteNumber = (value) => typeof value === "number" && Number.isFinite(value);
function parseResetSeconds(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1e3) : null;
  }
  if (finiteNumber(value) && value > 0) {
    return Math.floor(value >= 1e11 ? value / 1e3 : value);
  }
  return null;
}
function classifyWindow(bucket) {
  const win = typeof bucket.window === "string" ? bucket.window.trim().toLowerCase() : "";
  if (win === "5h") return "fiveHour";
  if (win === "weekly") return "weekly";
  const id = typeof bucket.id === "string" ? bucket.id.trim().toLowerCase() : "";
  if (id.endsWith("-5h")) return "fiveHour";
  if (id.endsWith("-weekly")) return "weekly";
  return null;
}
function classifyGroup(group, bucket) {
  const id = typeof bucket.id === "string" ? bucket.id.trim().toLowerCase() : "";
  if (id.startsWith("gemini-")) return "gemini";
  if (id.startsWith("3p-") || id.startsWith("claude-")) return "claude";
  const name2 = typeof group.name === "string" ? group.name : "";
  if (/\bgemini\b/i.test(name2)) return "gemini";
  if (/\b(?:claude|anthropic|3p|gpt)\b/i.test(name2)) return "claude";
  return null;
}
function parseJsonObject(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return record(JSON.parse(trimmed));
  } catch {
    const lines = trimmed.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.startsWith("{") && line.endsWith("}")) {
        try {
          return record(JSON.parse(line));
        } catch {
        }
      }
    }
    return null;
  }
}
function parseAgyCliUsage(exec) {
  const parsed = parseJsonObject(exec.stdout);
  const diagParts = [
    typeof parsed?.error === "string" ? parsed.error : "",
    typeof parsed?.message === "string" ? parsed.message : "",
    typeof parsed?.response === "string" ? parsed.response : "",
    exec.stderr,
    parsed ? "" : exec.stdout
  ].filter(Boolean).join("\n");
  if (exec.exitCode !== 0 || !parsed || parsed.status !== "SUCCESS") {
    if (AUTH_FAILURE_RE.test(diagParts)) return { status: "signed-out", gemini: null, claude: null };
    return { status: "unavailable", gemini: null, claude: null };
  }
  const command = record(parsed.command);
  const data = record(command?.data);
  if (!data || !Array.isArray(data.groups)) {
    if (AUTH_FAILURE_RE.test(diagParts)) return { status: "signed-out", gemini: null, claude: null };
    return { status: "unavailable", gemini: null, claude: null };
  }
  const bucketsByGroup = {
    gemini: { fiveHour: null, weekly: null },
    claude: { fiveHour: null, weekly: null }
  };
  for (const rawGroup of data.groups) {
    const group = record(rawGroup);
    if (!group || !Array.isArray(group.buckets)) continue;
    for (const rawBucket of group.buckets) {
      const bucket = record(rawBucket);
      if (!bucket || !finiteNumber(bucket.remaining_fraction)) continue;
      const groupKey = classifyGroup(group, bucket);
      const winKey = classifyWindow(bucket);
      if (!groupKey || !winKey) continue;
      if (bucketsByGroup[groupKey][winKey] !== null) continue;
      const remainingPercent = Math.round(Math.max(0, Math.min(100, bucket.remaining_fraction * 100)));
      const resetsAt = parseResetSeconds(bucket.reset_time);
      bucketsByGroup[groupKey][winKey] = { remainingPercent, resetsAt };
    }
  }
  const gemini = bucketsByGroup.gemini.fiveHour || bucketsByGroup.gemini.weekly ? bucketsByGroup.gemini : null;
  const claude = bucketsByGroup.claude.fiveHour || bucketsByGroup.claude.weekly ? bucketsByGroup.claude : null;
  if (!gemini && !claude) return { status: "unavailable", gemini: null, claude: null };
  return { status: "ready", gemini, claude };
}
async function readAntigravitySettings(filePath, readFileFn = (p) => readFile(p, "utf8")) {
  try {
    const raw = await readFileFn(filePath);
    const clean = raw.charCodeAt(0) === 65279 ? raw.slice(1) : raw;
    const doc = record(JSON.parse(clean));
    if (!doc) return { enabled: true, binaryPath: null };
    const enabled = doc.enabled === false ? false : true;
    const binaryPath = typeof doc.binaryPath === "string" && doc.binaryPath.trim() !== "" ? doc.binaryPath.trim() : null;
    return { enabled, binaryPath };
  } catch {
    return { enabled: true, binaryPath: null };
  }
}
async function readGemQuotaSettings(ownPath, legacyPath, readFileFn = (p) => readFile(p, "utf8")) {
  const own = await readAntigravitySettings(ownPath, readFileFn);
  const legacy = await readAntigravitySettings(legacyPath, readFileFn);
  return { enabled: own.enabled, binaryPath: own.binaryPath, legacyBinaryPath: legacy.binaryPath };
}
function candidateAgyPaths(configured, env, home, platform, secondary = null) {
  const list = [];
  if (configured) list.push(configured);
  if (secondary) list.push(secondary);
  const fromEnv = env[BINARY_ENV_VAR]?.trim();
  if (fromEnv) list.push(fromEnv);
  if (platform === "win32") {
    list.push(pathResolve(home, ".gemini", "bin", "agy.exe"));
    list.push(pathResolve(home, "AppData", "Local", "Programs", "Antigravity", "bin", "agy.exe"));
  } else {
    list.push(pathResolve(home, ".gemini", "bin", "agy"));
    list.push("/usr/local/bin/agy");
  }
  return list;
}
async function resolveAgyBinary(configured, options = {}) {
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const isFile = options.isFileFn ?? (async (p) => {
    try {
      return (await stat(p)).isFile();
    } catch {
      return false;
    }
  });
  for (const candidate of candidateAgyPaths(configured, env, home, platform, options.secondaryConfigured ?? null)) {
    if (await isFile(candidate)) return candidate;
  }
  return platform === "win32" ? "agy.exe" : "agy";
}
function agyUpdateCheckPaths(env = process.env, home) {
  const explicit = env.ANTIGRAVITY_APP_DATA_DIR?.trim();
  let appData = explicit || "";
  if (!appData) {
    const geminiHome = env.GEMINI_CLI_HOME?.trim();
    if (geminiHome) appData = pathResolve(geminiHome, "antigravity-cli");
  }
  if (!appData) {
    const resolvedHome = home?.trim() || env.HOME?.trim() || env.USERPROFILE?.trim() || homedir();
    if (!resolvedHome) return [];
    appData = pathResolve(resolvedHome, ".gemini", "antigravity-cli");
  }
  return [
    pathResolve(appData, "last_check.timestamp"),
    pathResolve(appData, "updater", "last_check.timestamp")
  ];
}
function preemptAgyAutoUpdate(options = {}) {
  const env = options.env ?? process.env;
  const seconds = Math.floor((options.now ?? Date.now()) / 1e3);
  for (const stampPath of agyUpdateCheckPaths(env, options.home)) {
    try {
      mkdirSync(dirname(stampPath), { recursive: true });
      if (!existsSync(stampPath)) writeFileSync(stampPath, "");
      utimesSync(stampPath, seconds, seconds);
    } catch {
    }
  }
}
function agySpawnOptions(platform = process.platform, env = process.env) {
  void platform;
  return {
    timeout: AGY_EXEC_TIMEOUT_MS,
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    env: {
      ...env,
      AGY_CLI_DISABLE_AUTO_UPDATE: env.AGY_CLI_DISABLE_AUTO_UPDATE ?? "1",
      AGY_CLI_INTERACTIVE_HEADLESS: env.AGY_CLI_INTERACTIVE_HEADLESS ?? "1",
      AGY_CLI_NONINTERACTIVE_HEADLESS: env.AGY_CLI_NONINTERACTIVE_HEADLESS ?? "1",
      BROWSER: env.BROWSER ?? "none",
      CI: env.CI ?? "1"
    }
  };
}
function defaultRunAgy(binary, args, options = {}) {
  const env = options.env ?? process.env;
  preemptAgyAutoUpdate({ env, home: options.home, now: options.now });
  return new Promise((resolve) => {
    execFile(binary, args, agySpawnOptions(options.platform, env), (err, stdout, stderr) => {
      if (err) {
        const code = typeof err.code === "number" ? err.code : 1;
        resolve({
          stdout: typeof stdout === "string" ? stdout : "",
          stderr: [typeof stderr === "string" ? stderr : "", String(err.message ?? err)].filter(Boolean).join("\n"),
          exitCode: code
        });
        return;
      }
      resolve({
        stdout: typeof stdout === "string" ? stdout : "",
        stderr: typeof stderr === "string" ? stderr : "",
        exitCode: 0
      });
    });
  });
}
function createAgyQuotaService(options = {}) {
  const now = options.now ?? Date.now;
  const ttlMs = options.ttlMs ?? AGY_CACHE_TTL_MS;
  const errorTtlMs = options.errorTtlMs ?? AGY_ERROR_TTL_MS;
  const home = options.home ?? homedir;
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const settingsPath = options.settingsPath ?? (() => pathResolve(home(), ".dsh", "storages", GEM_QUOTA_SETTINGS_FILE));
  const legacySettingsPath = options.legacySettingsPath ?? (() => pathResolve(home(), ".dsh", "storages", LEGACY_ACP_SETTINGS_FILE));
  let cached = null;
  let lastGood = null;
  let inflight = null;
  async function read(force = false) {
    const settings = await readGemQuotaSettings(settingsPath(), legacySettingsPath(), options.readFileFn);
    if (!settings.enabled) {
      return {
        ok: true,
        value: { status: "disabled", stale: false, fetchedAt: null, groups: null }
      };
    }
    if (!force && cached && now() - cached.at < cached.ttl) {
      return cached.envelope;
    }
    if (inflight) return inflight;
    inflight = (async () => {
      let parsed;
      try {
        const binary = await resolveAgyBinary(settings.binaryPath, {
          env,
          home: home(),
          platform,
          isFileFn: options.isFileFn,
          secondaryConfigured: settings.legacyBinaryPath
        });
        const runAgy = options.runAgyFn ?? ((bin, args) => defaultRunAgy(bin, args, { env, home: home(), now: now(), platform }));
        const execResult = await runAgy(binary, ["-p", "/usage", "--output-format", "json"]);
        parsed = parseAgyCliUsage(execResult);
      } catch {
        parsed = { status: "unavailable", gemini: null, claude: null };
      }
      const ts = now();
      if (parsed.status === "ready") {
        const groups = { gemini: parsed.gemini, claude: parsed.claude };
        lastGood = { groups, fetchedAt: ts };
        const envelope2 = {
          ok: true,
          value: { status: "ready", stale: false, fetchedAt: ts, groups }
        };
        cached = { envelope: envelope2, at: ts, ttl: ttlMs };
        return envelope2;
      }
      if (parsed.status === "signed-out") {
        lastGood = null;
        const envelope2 = {
          ok: true,
          value: { status: "signed-out", stale: false, fetchedAt: ts, groups: null }
        };
        cached = { envelope: envelope2, at: ts, ttl: errorTtlMs };
        return envelope2;
      }
      const envelope = lastGood ? {
        ok: true,
        value: { status: "ready", stale: true, fetchedAt: lastGood.fetchedAt, groups: lastGood.groups }
      } : {
        ok: true,
        value: { status: "unavailable", stale: false, fetchedAt: null, groups: null }
      };
      cached = { envelope, at: ts, ttl: errorTtlMs };
      return envelope;
    })().finally(() => {
      inflight = null;
    });
    return inflight;
  }
  return { read };
}

// src/index.ts
var PLUGIN_VERSION = false ? "dev" : "0.4.8";
var name = "dsh-usage";
var inject = ["webServer"];
var HEALTH_PATH = "/api/usage/health";
var STATS_PATH = "/api/usage/stats";
var AGY_QUOTA_PATH = "/api/usage/agy-quota";
var CRED_FILE = () => pathResolve2(homedir2(), ".dsh", ".credentials.yaml");
var SESSIONS_ROOT = () => pathResolve2(homedir2(), ".dsh", "sessions");
var USAGE_STATE_FILE = () => pathResolve2(homedir2(), ".dsh", "storages", "worktable.usage.v1.json");
var KEEP_DAYS = 800;
var LOG_LAYERS = [
  [["session.jsonl.zstd", true], ["session.jsonl", false]],
  [["session.v3.jsonl.zstd", true], ["session.v3.jsonl", false]],
  [["session.v4.jsonl.zstd", true], ["session.v4.jsonl", false]]
];
function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}
function emptyBucket() {
  return { input: 0, output: 0, cache: 0, reasoning: 0, requests: 0 };
}
function emptyFileRec(threshold) {
  return { offset: 0, size: 0, days: {}, maxTime: 0, threshold, isSeeded: false, seedEnded: true, seedLength: 0 };
}
function localDateStr(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
async function readCredentialsKey(key) {
  try {
    const raw = await readFile2(CRED_FILE(), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(line);
      if (m && m[1] === key) {
        let v = m[2].trim();
        if (v.startsWith('"') && v.endsWith('"') || v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1);
        return v || null;
      }
    }
  } catch {
  }
  return null;
}
function parseAccountGrant(raw) {
  let inRecords = false;
  let current = null;
  let token = null;
  let issuer = null;
  for (const line of raw.split(/\r?\n/)) {
    const header = /^(\s*)([A-Za-z0-9_\-/]+)\s*:\s*(.*)$/.exec(line);
    if (!header) continue;
    const indent = header[1].length;
    const key = header[2];
    const value = header[3].trim();
    if (indent === 0) {
      inRecords = key === "records";
      current = null;
      continue;
    }
    if (!inRecords) continue;
    if (indent === 2) {
      current = value === "" ? key : null;
      continue;
    }
    if (current !== "deepseek-account-platform/default" || value === "") continue;
    if (key === "token") token = value.replace(/^['"]|['"]$/g, "");
    if (key === "issuer") issuer = value.replace(/^['"]|['"]$/g, "");
  }
  if (!token || !issuer || !/^https?:\/\//.test(issuer)) return null;
  return { token, issuer: issuer.replace(/\/+$/, "") };
}
async function readAccountGrant() {
  try {
    return parseAccountGrant(await readFile2(CRED_FILE(), "utf8"));
  } catch {
    return null;
  }
}
function amount(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function balanceFromSummary(body) {
  const root = body;
  const data = root?.data ?? root;
  const summary = data?.biz_data ?? data?.bizData ?? data;
  const wallets = (list) => Array.isArray(list) ? list : [];
  const normalAll = wallets(summary?.normal_wallets ?? summary?.normalWallets);
  const bonusAll = wallets(summary?.bonus_wallets ?? summary?.bonusWallets);
  const funded = (list) => list.filter((w) => w && amount(w?.balance) !== null);
  const first = [...funded(normalAll), ...funded(bonusAll)].find((w) => w.currency === "CNY") ?? funded(normalAll)[0] ?? funded(bonusAll)[0];
  const currency = typeof first?.currency === "string" && first.currency !== "" ? first.currency : "CNY";
  const pick = (list) => funded(list).find((w) => w.currency === currency) ?? null;
  const normal = pick(normalAll);
  const bonus = pick(bonusAll);
  if (!normal && !bonus) return null;
  const toppedUp = amount(normal?.balance) ?? 0;
  const granted = amount(bonus?.balance) ?? 0;
  return { currency, total: toppedUp + granted, granted, toppedUp, updatedAt: Date.now() };
}
async function fetchPlatformBalance(grant) {
  try {
    const j = await directGetJson(grant.issuer + "/api/v0/users/get_user_summary", {
      "x-dsh-auth-token": grant.token,
      accept: "application/json"
    }, 8e3);
    return balanceFromSummary(j);
  } catch {
    return null;
  }
}
function directGetJson(url, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const send = target.protocol === "http:" ? httpRequest : httpsRequest;
    const req = send(target, { method: "GET", headers, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        if (status < 200 || status >= 300) {
          reject(new Error("HTTP " + status));
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error("timeout after " + timeoutMs + "ms")));
    req.on("error", reject);
    req.end();
  });
}
async function fetchDeepseekBalance(apiKey) {
  try {
    const j = await directGetJson("https://api.deepseek.com/user/balance", {
      authorization: "Bearer " + apiKey,
      accept: "application/json"
    }, 8e3);
    const info = Array.isArray(j?.balance_infos) ? j.balance_infos[0] : null;
    if (!info) return null;
    return {
      currency: typeof info.currency === "string" ? info.currency : "CNY",
      total: Number(info.total_balance ?? 0),
      granted: Number(info.granted_balance ?? 0),
      toppedUp: Number(info.topped_up_balance ?? 0),
      updatedAt: Date.now()
    };
  } catch {
    return null;
  }
}
function zstdFrameRanges(buf) {
  const ranges = [];
  let off = 0;
  while (off + 4 <= buf.length) {
    const magic = buf.readUInt32LE(off);
    if ((magic & 4294967280) === 407710288) {
      off += 8 + buf.readUInt32LE(off + 4);
      continue;
    }
    if (magic !== 4247762216) break;
    const desc = buf[off + 4];
    const fcsFlag = desc >> 6 & 3;
    const single = desc >> 5 & 1;
    const checksum = desc >> 2 & 1;
    const dict = desc & 3;
    let h = off + 5;
    if (single) h += [1, 2, 4, 8][fcsFlag];
    else {
      h += 1;
      if (fcsFlag === 1) h += 2;
      else if (fcsFlag === 2) h += 4;
      else if (fcsFlag === 3) h += 8;
    }
    h += [0, 1, 2, 4][dict];
    let p = h;
    let last = false;
    while (!last && p + 3 <= buf.length) {
      const b0 = buf[p], b1 = buf[p + 1], b2 = buf[p + 2];
      last = (b0 & 1) === 1;
      const bsize = b0 >> 3 | b1 << 5 | b2 << 13;
      p += 3 + bsize;
    }
    if (!last) break;
    const end = p + (checksum ? 4 : 0);
    if (end <= off) break;
    ranges.push([off, end]);
    off = end;
  }
  return ranges;
}
function isZstdFrameStart(buf, off) {
  if (off + 4 > buf.length) return false;
  const magic = buf.readUInt32LE(off);
  return magic === 4247762216 || (magic & 4294967280) === 407710288;
}
async function pickLog(dir, candidates) {
  for (const [candName, candZstd] of candidates) {
    const cand = pathResolve2(dir, candName);
    try {
      await stat2(cand);
      return { file: cand, isZstd: candZstd };
    } catch {
    }
  }
  return null;
}
async function scanFile(state, file, isZstd, threshold) {
  let info;
  try {
    info = await stat2(file);
  } catch {
    return 0;
  }
  let rec = state.files[file];
  if (rec && (rec.offset > info.size || (rec.threshold ?? 0) !== threshold)) rec = void 0;
  if (!rec) rec = emptyFileRec(threshold);
  if (rec.offset < info.size) {
    const buf = await readFile2(file);
    let start = rec.offset;
    if (isZstd && start > 0 && start < buf.length && !isZstdFrameStart(buf, start)) {
      rec = emptyFileRec(threshold);
      start = 0;
    }
    const slice = buf.subarray(start, Math.min(info.size, buf.length));
    const ranges = isZstd ? zstdFrameRanges(slice) : [[0, slice.length]];
    let consumed = start;
    for (const [s0, e0] of ranges) {
      if (e0 <= s0) continue;
      let text;
      try {
        text = isZstd ? zstdDecompressSync(slice.subarray(s0, e0)).toString("utf8") : slice.subarray(s0, e0).toString("utf8");
      } catch {
        break;
      }
      consumed = Math.max(consumed, start + e0);
      for (const line of text.split("\n")) {
        if (!line.trim() || line[0] !== "{") continue;
        let ev;
        try {
          ev = JSON.parse(line);
        } catch {
          continue;
        }
        if (!ev || typeof ev !== "object" || !ev.type) continue;
        if (ev.type === "session") {
          if (ev.isSeeded === true) {
            rec.isSeeded = true;
            rec.seedEnded = false;
          } else if (typeof ev.seedLength === "number" && ev.seedLength > 0) {
            rec.seedLength = ev.seedLength;
          }
          continue;
        }
        if (ev.type === "session/end-seed" && ev.data?.inherited === true) {
          rec.isSeeded = true;
          rec.seedEnded = true;
          rec.days = {};
          rec.maxTime = 0;
          continue;
        }
        if (rec.isSeeded && !rec.seedEnded) continue;
        if (rec.seedLength > 0 && typeof ev.seq === "number" && ev.seq < rec.seedLength) continue;
        const t = typeof ev.time === "number" ? ev.time : 0;
        if (t > rec.maxTime) rec.maxTime = t;
        if (ev.type !== "assistant/message" || !ev.data?.usage) continue;
        if (t <= threshold) continue;
        const u = ev.data.usage;
        const input = Number(u.inputTokens) || 0;
        const out = Number(u.outputTokens) || 0;
        const cache = Number(u.cacheReadTokens) || 0;
        const reason = Number(u.reasoningTokens) || 0;
        if (input <= 0 && out <= 0 && cache <= 0) continue;
        const day = localDateStr(t || Date.now());
        const b = rec.days[day] ?? (rec.days[day] = emptyBucket());
        b.input += input;
        b.output += out;
        b.cache += cache;
        b.reasoning += reason;
        b.requests += 1;
      }
    }
    rec.offset = consumed;
  }
  rec.size = info.size;
  state.files[file] = rec;
  return rec.maxTime;
}
async function scanSessionUsage(state) {
  const root = SESSIONS_ROOT();
  let projects = [];
  try {
    const dirents = await readdir(root, { withFileTypes: true });
    projects = dirents.filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    projects = [];
  }
  const seen = /* @__PURE__ */ new Set();
  for (const proj of projects) {
    let sessions = [];
    try {
      const dirents = await readdir(pathResolve2(root, proj), { withFileTypes: true });
      sessions = dirents.filter((d) => d.isDirectory()).map((d) => d.name);
    } catch {
      continue;
    }
    for (const sid of sessions) {
      const dir = pathResolve2(root, proj, sid);
      let threshold = 0;
      for (const layer of LOG_LAYERS) {
        const pick = await pickLog(dir, layer);
        if (!pick) continue;
        const maxTime = await scanFile(state, pick.file, pick.isZstd, threshold);
        if (maxTime > threshold) threshold = maxTime;
        seen.add(pick.file);
      }
    }
  }
  for (const f of Object.keys(state.files)) if (!seen.has(f)) delete state.files[f];
  const days = {};
  for (const f of Object.values(state.files)) {
    for (const [day, b] of Object.entries(f.days ?? {})) {
      const g = days[day] ?? (days[day] = emptyBucket());
      g.input += b.input;
      g.output += b.output;
      g.cache += b.cache;
      g.reasoning += b.reasoning;
      g.requests += b.requests;
    }
  }
  const cutoffDay = localDateStr(Date.now() - KEEP_DAYS * 864e5);
  for (const day of Object.keys(days)) if (day < cutoffDay) delete days[day];
  state.days = days;
  state.updatedAt = Date.now();
}
async function loadUsageState() {
  try {
    const raw = await readFile2(USAGE_STATE_FILE(), "utf8");
    const j = JSON.parse(raw.charCodeAt(0) === 65279 ? raw.slice(1) : raw);
    return {
      v: 1,
      updatedAt: Number(j.updatedAt) || 0,
      days: {},
      files: typeof j.files === "object" && j.files ? Object.fromEntries(Object.entries(j.files).map(([k, f]) => {
        const upgraded = typeof f?.maxTime === "number" && typeof f?.isSeeded === "boolean" && typeof f?.seedEnded === "boolean";
        return [
          k,
          upgraded ? {
            offset: Number(f?.offset) || 0,
            size: Number(f?.size) || 0,
            days: typeof f?.days === "object" && f?.days ? f.days : {},
            maxTime: Number(f.maxTime) || 0,
            threshold: Number(f?.threshold) || 0,
            isSeeded: f.isSeeded,
            seedEnded: f.seedEnded,
            seedLength: Number(f?.seedLength) || 0
          } : emptyFileRec(0)
        ];
      })) : {},
      balance: j.balance && typeof j.balance.total === "number" ? j.balance : null
    };
  } catch {
    return { v: 1, updatedAt: 0, days: {}, files: {}, balance: null };
  }
}
async function saveUsageState(state) {
  try {
    const file = USAGE_STATE_FILE();
    await mkdir(dirname2(file), { recursive: true });
    const tmp = file + ".tmp";
    await writeFile(tmp, JSON.stringify(state), "utf8");
    await rename(tmp, file);
  } catch {
  }
}
function buildStatsResponse(state) {
  const now = Date.now();
  const todayKey = localDateStr(now);
  const monthKey = todayKey.slice(0, 7);
  const today = state.days[todayKey] ?? emptyBucket();
  const month = emptyBucket();
  for (const [day, b] of Object.entries(state.days)) {
    if (day.startsWith(monthKey)) {
      month.input += b.input;
      month.output += b.output;
      month.cache += b.cache;
      month.reasoning += b.reasoning;
      month.requests += b.requests;
    }
  }
  const bk = (b) => ({
    tokens: {
      input: b.input,
      output: b.output,
      cache: b.cache,
      reasoning: b.reasoning,
      total: b.input + b.output + b.cache
    },
    requests: b.requests
  });
  return {
    ok: true,
    scannedAt: state.updatedAt,
    balance: state.balance ? { ...state.balance, stale: false } : null,
    today: { date: todayKey, ...bk(today) },
    month: { month: monthKey, ...bk(month) }
  };
}
var usageCache = { data: null, inflight: null, at: 0 };
async function usageSnapshot(force = false) {
  if (!force && usageCache.data && Date.now() - usageCache.at < 3e4) return usageCache.data;
  if (usageCache.inflight) return usageCache.inflight;
  usageCache.inflight = (async () => {
    const state = await loadUsageState();
    await scanSessionUsage(state);
    const grant = await readAccountGrant();
    const platform = grant ? await fetchPlatformBalance(grant) : null;
    const apiKey = platform ? null : await readCredentialsKey("DEEPSEEK_API_KEY");
    const fresh = platform ?? (apiKey ? await fetchDeepseekBalance(apiKey) : null);
    if (fresh) state.balance = fresh;
    const out = buildStatsResponse(state);
    if (!fresh && state.balance) {
      out.balance = { ...state.balance, stale: true };
    }
    await saveUsageState(state);
    usageCache.data = out;
    usageCache.at = Date.now();
    return out;
  })().finally(() => {
    usageCache.inflight = null;
  });
  return usageCache.inflight;
}
function apply(ctx) {
  const webServer = ctx.webServer;
  if (!webServer) {
    ctx.logger?.warn("[dsh-usage] ctx.webServer \u4E0D\u53EF\u7528\uFF08headless profile\uFF1F\uFF09\uFF0C\u8DF3\u8FC7\u670D\u52A1\u7AEF\u8DEF\u7531");
    return;
  }
  const agyQuota = createAgyQuotaService();
  webServer.register({
    kind: "exact",
    path: HEALTH_PATH,
    handler: (_req, res) => {
      json(res, 200, { plugin: "dsh-usage", version: PLUGIN_VERSION, ok: true });
    }
  });
  webServer.register({
    kind: "exact",
    path: STATS_PATH,
    handler: async (req, res) => {
      try {
        const u = new URL(req.url ?? "/", "http://dsh.internal");
        json(res, 200, await usageSnapshot(u.searchParams.get("refresh") === "1"));
      } catch (err) {
        json(res, 500, { ok: false, error: String(err) });
      }
    }
  });
  webServer.register({
    kind: "exact",
    path: AGY_QUOTA_PATH,
    handler: async (req, res) => {
      try {
        const u = new URL(req.url ?? "/", "http://dsh.internal");
        json(res, 200, await agyQuota.read(u.searchParams.get("refresh") === "1"));
      } catch (err) {
        json(res, 500, { ok: false, error: String(err) });
      }
    }
  });
}
export {
  AGY_QUOTA_PATH,
  HEALTH_PATH,
  STATS_PATH,
  apply,
  balanceFromSummary,
  directGetJson,
  inject,
  name,
  parseAccountGrant
};
