window.__ModuleLoader__.load({ id: 'dsh-usage', factory: (require) => { var module = { exports: {} }; var exports = module.exports;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react = require("react");

// src/client/styles.ts
var css = [
  // 卡片整体（停靠态在侧边栏底部座位内，通栏宽；浮动态 position:fixed）
  ".dsh-usg_block{box-sizing:border-box;display:flex;flex-direction:column;flex:none;width:100%}",
  // 侧边栏底部座位默认是横向 flex 行；改为纵向堆叠：用量卡在上、工作台在下，各自通栏对齐。
  // 窄栏（收起态）恢复横向，避免小图标被竖排。
  'div:has(> [data-slot="sidebar.footer.action"]){flex-direction:column!important}',
  '.hHd-Xa_collapsed div:has(> [data-slot="sidebar.footer.action"]){flex-direction:row!important}',
  ".dsh-usg_divider{flex:none;height:1px;background:var(--dsw-alias-border-l1,#262b36);margin:2px 0}",
  ".dsh-usg_card{flex:none;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1,#262b36);border-radius:7px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.03));overflow:hidden}",
  ".dsh-usg_float{flex:none;min-width:196px;border:1px solid var(--dsw-alias-border-l2,#3a4150);border-radius:10px;padding:6px;background:var(--dsw-alias-bg-base,#0b0e14);box-shadow:var(--dsw-shadow-lv2,0 8px 24px rgba(0,0,0,.4))}",
  ".dsh-usg_float .dsh-usg_card{border:none}",
  ".dsh-usg_float .dsh-usg_divider{margin:0 0 2px}",
  // 头部
  ".dsh-usg_head{flex:none;display:flex;align-items:center;gap:4px;height:22px;padding:0 5px 0 3px;border-bottom:1px solid var(--dsw-alias-border-l1,#262b36)}",
  ".dsh-usg_grip{display:flex;align-items:center;justify-content:center;width:19px;height:19px;padding:0;border:none;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}",
  ".dsh-usg_grip:hover{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}",
  ".dsh-usg_grip:active{cursor:grabbing;color:var(--dsw-alias-state-accent-primary,#4f8ef7)}",
  ".dsh-usg_title{flex:1;min-width:0;font-size:10px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa4b2);user-select:none;-webkit-user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
  ".dsh-usg_views{display:flex;flex:none;gap:1px;border-radius:5px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}",
  ".dsh-usg_view{border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa4b2);padding:2px 3.5px;min-height:19px;font-size:10px;font-weight:600;cursor:pointer}",
  '.dsh-usg_view[aria-pressed="true"]{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-border-l2,#3a4150)}',
  // Gem 视图内部二级模型组切换（Gemini / Claude）
  ".dsh-usg_subhead{display:flex;align-items:center;padding:3px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,#262b36)}",
  ".dsh-usg_subviews{display:flex;flex:1;gap:2px;padding:1px;border-radius:5px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.05))}",
  ".dsh-usg_subview{flex:1;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);padding:1px 6px;min-height:17px;font-size:10px;font-weight:600;cursor:pointer;white-space:nowrap}",
  ".dsh-usg_subview:hover{color:var(--dsw-alias-label-secondary,#9aa4b2)}",
  '.dsh-usg_subview[aria-pressed="true"]{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-border-l2,#3a4150)}',
  ".dsh-usg_view:focus-visible,.dsh-usg_subview:focus-visible,.dsh-usg_refresh:focus-visible,.dsh-usg_grip:focus-visible{outline:2px solid var(--dsw-alias-state-accent-primary,#4f8ef7);outline-offset:1px}",
  ".dsh-usg_refresh{display:flex;align-items:center;justify-content:center;width:19px;height:19px;padding:0;border:none;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);cursor:pointer}",
  ".dsh-usg_refresh:hover:not(:disabled){color:var(--dsw-alias-state-accent-primary,#4f8ef7);background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}",
  ".dsh-usg_refresh:disabled{opacity:.55;cursor:default}",
  "@keyframes dsh-usg-spin{to{transform:rotate(360deg)}}",
  ".dsh-usg_spin{display:block;animation:dsh-usg-spin .8s linear infinite;transform-origin:center}",
  // 数据行：行间横线
  ".dsh-usg_row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;padding:4px 10px}",
  ".dsh-usg_row + .dsh-usg_row{border-top:1px solid var(--dsw-alias-border-l1,#262b36)}",
  ".dsh-usg_label{flex:none;font-size:10.5px;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary,#6e7683)}",
  ".dsh-usg_value{font-size:13px;font-weight:700;line-height:16px;color:var(--dsw-alias-positive-primary,#4ade80);font-variant-numeric:tabular-nums}",
  ".dsh-usg_num{font-size:11.5px;font-weight:600;line-height:16px;color:var(--dsw-alias-label-primary,#e6e8eb);font-variant-numeric:tabular-nums}",
  ".dsh-usg_quota{align-items:flex-start}",
  ".dsh-usg_quota_detail{display:flex;flex-direction:column;align-items:flex-end;min-width:0;text-align:right;overflow-wrap:anywhere}",
  ".dsh-usg_reset{font-size:9px;line-height:12px;color:var(--dsw-alias-label-tertiary,#6e7683)}",
  ".dsh-usg_notice{padding:0 10px 4px;font-size:9px;color:var(--dsw-alias-label-secondary,#9aa4b2)}"
].join("\n");

// src/client/locales.ts
var zh = {
  "title": "\u7528\u91CF",
  "drag": "\u6309\u4F4F\u62D6\u52A8\u8C03\u6574\u4F4D\u7F6E\uFF08\u53CC\u51FB\u590D\u4F4D\uFF09",
  "refresh": "\u7ACB\u5373\u5237\u65B0\u4F59\u989D\u4E0E\u7528\u91CF",
  "refreshGpt": "\u7ACB\u5373\u5237\u65B0 GPT \u989D\u5EA6\u4E0E\u7528\u91CF",
  "refreshKimi": "\u7ACB\u5373\u5237\u65B0 Kimi \u989D\u5EA6\u4E0E\u7528\u91CF",
  "refreshGem": "\u7ACB\u5373\u5237\u65B0 Gem \u989D\u5EA6\u4E0E\u7528\u91CF",
  "balance": "\u4F59\u989D",
  "today": "\u4ECA\u65E5\u7528\u91CF",
  "month": "\u672C\u6708\u7528\u91CF",
  "unavailable": "\u6682\u4E0D\u53EF\u7528",
  "dsView": "DS",
  "gptView": "GPT",
  "kimiView": "Kimi",
  "gemView": "Gem",
  "gemGroupLabel": "Gem \u6A21\u578B\u7EC4",
  "gemGroupGemini": "Gemini",
  "gemGroupClaude": "Claude",
  "gemGroupGeminiTitle": "Gemini \u6A21\u578B\u7EC4\u989D\u5EA6",
  "gemGroupClaudeTitle": "Claude \u4E0E GPT \u6A21\u578B\u7EC4\u989D\u5EA6",
  "fiveHour": "5 \u5C0F\u65F6",
  "weekly": "7 \u5929",
  "quotaLogin": "\u8BF7\u5728\u8BA2\u9605\u63D2\u4EF6\u767B\u5F55",
  "gemQuotaLogin": "\u8BF7\u5148\u767B\u5F55 Antigravity",
  "quotaDisabled": "\u7EBF\u8DEF\u5DF2\u505C\u7528",
  "quotaUnavailable": "\u989D\u5EA6\u6682\u4E0D\u53EF\u7528",
  "quotaStale": "\u65E7\u6570\u636E",
  "quotaPro": "Pro",
  "quotaReset": "\u91CD\u7F6E\uFF1A{time}",
  "quotaMonth": "\u6708\u5EA6",
  "quotaWindow": "\u989D\u5EA6",
  "balanceStale": "\u4F59\u989D\u672A\u5237\u65B0\uFF0C\u663E\u793A\u4E0A\u6B21\u8BFB\u6570"
};
var en = {
  "title": "Usage",
  "drag": "Drag to move \xB7 double-click to reset",
  "refresh": "Refresh balance & usage now",
  "refreshGpt": "Refresh GPT quota & usage now",
  "refreshKimi": "Refresh Kimi quota & usage now",
  "refreshGem": "Refresh Gem quota & usage now",
  "balance": "Balance",
  "today": "Today",
  "month": "This month",
  "unavailable": "Unavailable",
  "dsView": "DS",
  "gptView": "GPT",
  "kimiView": "Kimi",
  "gemView": "Gem",
  "gemGroupLabel": "Gem model group",
  "gemGroupGemini": "Gemini",
  "gemGroupClaude": "Claude",
  "gemGroupGeminiTitle": "Gemini models quota",
  "gemGroupClaudeTitle": "Claude & GPT models quota",
  "fiveHour": "5 hours",
  "weekly": "7 days",
  "quotaLogin": "Sign in to the subscription plugin",
  "gemQuotaLogin": "Sign in to Antigravity",
  "quotaDisabled": "Line disabled",
  "quotaUnavailable": "Quota unavailable",
  "quotaStale": "Old data",
  "quotaPro": "Pro",
  "quotaReset": "Resets: {time}",
  "quotaMonth": "Monthly",
  "quotaWindow": "Quota",
  "balanceStale": "Balance not refreshed \u2014 showing the last reading"
};
var NS = "usage";

// src/client/gpt-quota.ts
var record = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
var finiteNumber = (value) => typeof value === "number" && Number.isFinite(value);
var planText = (value) => typeof value === "string" && value.trim() !== "" ? value.trim() : null;
function parseGptQuota(body) {
  const unavailable = { status: "unavailable", stale: false, plan: null, fiveHour: null, weekly: null };
  const envelope = record(body);
  const value = record(envelope?.value);
  if (envelope?.ok !== true || !value || typeof value.authenticated !== "boolean") return unavailable;
  if (!value.authenticated) return { ...unavailable, status: "signed-out" };
  const quota = record(value.quota);
  if (!quota || quota.state !== "ready" && quota.state !== "stale" || !Array.isArray(quota.buckets)) return unavailable;
  const stale = quota.stale === true || quota.state === "stale";
  let fiveHour = null;
  let weekly = null;
  let plan = null;
  for (const item of quota.buckets) {
    const bucket = record(item);
    if (bucket === null) continue;
    const bucketPlan = planText(bucket.planType);
    if (bucketPlan !== null && (plan === null || bucket.id === "codex")) plan = bucketPlan;
    if (bucket.id !== "codex" || !Array.isArray(bucket.windows)) continue;
    for (const itemWindow of bucket.windows) {
      const window2 = record(itemWindow);
      if (!window2 || !finiteNumber(window2.usedPercent)) continue;
      const duration = window2.windowDurationMins;
      if (duration !== 300 && duration !== 10080) continue;
      const resetsAt = window2.resetsAt === null || window2.resetsAt === void 0 ? null : finiteNumber(window2.resetsAt) && Number.isInteger(window2.resetsAt) && window2.resetsAt >= 0 ? window2.resetsAt : null;
      const parsed = { remainingPercent: Math.max(0, Math.min(100, 100 - window2.usedPercent)), resetsAt };
      if (duration === 300 && fiveHour === null) fiveHour = parsed;
      if (duration === 10080 && weekly === null) weekly = parsed;
    }
  }
  const statedPlan = plan ?? planText(value.planType) ?? planText(value.planLabel) ?? planText(quota.planLabel);
  return { status: fiveHour || weekly ? "ready" : "unavailable", stale, plan: statedPlan, fiveHour, weekly };
}

// src/client/kimi-quota.ts
var record2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
var finiteNumber2 = (value) => typeof value === "number" && Number.isFinite(value);
var SECONDS_CEILING = 1e11;
function unixSeconds(value) {
  if (!finiteNumber2(value) || value <= 0) return null;
  return Math.floor(value >= SECONDS_CEILING ? value / 1e3 : value);
}
function percentUsed(window2) {
  if (finiteNumber2(window2.usedPercent)) return window2.usedPercent;
  if (finiteNumber2(window2.usedFraction)) return window2.usedFraction * 100;
  return null;
}
function parseKimiQuota(body) {
  const unavailable = { status: "unavailable", stale: false, windows: [] };
  const envelope = record2(body);
  const value = record2(envelope?.value);
  if (envelope?.ok !== true || !value || typeof value.authenticated !== "boolean") return unavailable;
  if (!value.authenticated) return { status: "signed-out", stale: false, windows: [] };
  const quota = record2(value.quota);
  if (!quota || !Array.isArray(quota.windows)) return unavailable;
  const windows = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of quota.windows) {
    const window2 = record2(item);
    if (!window2 || typeof window2.id !== "string" || window2.id === "" || seen.has(window2.id)) continue;
    const used = percentUsed(window2);
    if (used === null) continue;
    seen.add(window2.id);
    windows.push({
      id: window2.id,
      label: typeof window2.label === "string" ? window2.label.trim() : "",
      windowDurationMins: finiteNumber2(window2.windowDurationMins) && window2.windowDurationMins > 0 ? window2.windowDurationMins : null,
      remainingPercent: Math.round(Math.max(0, Math.min(100, 100 - used)) * 10) / 10,
      resetsAt: unixSeconds(window2.resetsAt)
    });
  }
  if (windows.length === 0) return unavailable;
  const stale = typeof value.quotaError === "string" && value.quotaError.trim() !== "";
  return { status: "ready", stale, windows };
}

// src/client/agy-quota.ts
var record3 = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
var finiteNumber3 = (value) => typeof value === "number" && Number.isFinite(value);
function parseWindow(raw) {
  const win = record3(raw);
  if (!win || !finiteNumber3(win.remainingPercent)) return null;
  const remainingPercent = Math.round(Math.max(0, Math.min(100, win.remainingPercent)) * 10) / 10;
  const resetsAt = win.resetsAt === null || win.resetsAt === void 0 ? null : finiteNumber3(win.resetsAt) && Number.isInteger(win.resetsAt) && win.resetsAt >= 0 ? win.resetsAt : null;
  return { remainingPercent, resetsAt };
}
function parseGroup(raw) {
  const grp = record3(raw);
  if (!grp) return null;
  const fiveHour = parseWindow(grp.fiveHour);
  const weekly = parseWindow(grp.weekly);
  return fiveHour || weekly ? { fiveHour, weekly } : null;
}
function parseGemQuota(body) {
  const unavailable = { status: "unavailable", stale: false, gemini: null, claude: null };
  const envelope = record3(body);
  const value = record3(envelope?.value);
  if (envelope?.ok !== true || !value || typeof value.status !== "string") return unavailable;
  if (value.status === "disabled") {
    return { status: "disabled", stale: false, gemini: null, claude: null };
  }
  if (value.status === "signed-out") {
    return { status: "signed-out", stale: false, gemini: null, claude: null };
  }
  if (value.status !== "ready") return unavailable;
  const groups = record3(value.groups);
  if (!groups) return unavailable;
  const gemini = parseGroup(groups.gemini);
  const claude = parseGroup(groups.claude);
  if (!gemini && !claude) return unavailable;
  return {
    status: "ready",
    stale: value.stale === true,
    gemini,
    claude
  };
}

// src/client/usage-card-view.ts
var VIEW_KEY = "dsh.usage.view.v1";
var GEM_GROUP_KEY = "dsh.usage.gem.group.v1";
var GPT_STATUS_URL = "/api/dsh-chatgpt-subscription/status";
var KIMI_STATUS_URL = "/kimi-code/api/status";
var GEM_QUOTA_URL = "/api/usage/agy-quota";
var GEM_QUOTA_REFRESH_URL = "/api/usage/agy-quota?refresh=1";
var GEM_POLL_INTERVAL_MS = 6e5;
var unavailableGpt = { status: "unavailable", stale: false, plan: null, fiveHour: null, weekly: null };
var unavailableKimi = { status: "unavailable", stale: false, windows: [] };
var unavailableGem = { status: "unavailable", stale: false, gemini: null, claude: null };
function loadUsageView(store) {
  try {
    const saved = (store ?? localStorage).getItem(VIEW_KEY);
    return saved === "gpt" || saved === "kimi" || saved === "gem" ? saved : "ds";
  } catch {
    return "ds";
  }
}
function saveUsageView(view, store) {
  try {
    (store ?? localStorage).setItem(VIEW_KEY, view);
  } catch {
  }
}
function loadGemGroup(store) {
  try {
    const saved = (store ?? localStorage).getItem(GEM_GROUP_KEY);
    return saved === "claude" ? "claude" : "gemini";
  } catch {
    return "gemini";
  }
}
function saveGemGroup(group, store) {
  try {
    (store ?? localStorage).setItem(GEM_GROUP_KEY, group);
  } catch {
  }
}
function resetTime(seconds) {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0 || seconds >= 864e10) return null;
  const date = new Date(seconds * 1e3);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
}
function windowLabel(window2, labels) {
  if (window2.windowDurationMins === 300) return labels.fiveHour;
  if (window2.windowDurationMins === 10080) return labels.weekly;
  if (window2.label !== "") return window2.label;
  return window2.windowDurationMins !== null && window2.windowDurationMins >= 1440 ? labels.quotaMonth : labels.quotaWindow;
}
function bars(quota, labels, gemGroup) {
  if (quota !== null && "windows" in quota) {
    return quota.windows.length === 0 ? [{ label: labels.fiveHour, window: null }, { label: labels.weekly, window: null }] : quota.windows.map((window2) => ({
      label: windowLabel(window2, labels),
      window: { remainingPercent: window2.remainingPercent, resetsAt: window2.resetsAt }
    }));
  }
  if (quota !== null && "gemini" in quota) {
    const group = gemGroup === "claude" ? quota.claude : quota.gemini;
    return [
      { label: labels.fiveHour, window: group?.fiveHour ?? null },
      { label: labels.weekly, window: group?.weekly ?? null }
    ];
  }
  return [
    { label: labels.fiveHour, window: quota?.fiveHour ?? null, kind: "fiveHour" },
    { label: labels.weekly, window: quota?.weekly ?? null, kind: "weekly" }
  ];
}
function proSeatWithoutFiveHour(quota, kind) {
  if (quota === null || kind !== "fiveHour" || !("plan" in quota)) return false;
  if (quota.plan === null) return true;
  const normalized = String(quota.plan).toLowerCase().replace(/[^a-z0-9]/g, "");
  return normalized.startsWith("pro");
}
function quotaPresentation(quota, labels, gemGroup = "gemini") {
  const isGem = quota !== null && "gemini" in quota;
  const row = (bar) => ({
    label: bar.label,
    value: quota === null ? "\u2026" : quota.status === "disabled" ? labels.quotaDisabled : quota.status === "signed-out" ? isGem ? labels.gemQuotaLogin : labels.quotaLogin : quota.status !== "ready" ? labels.quotaUnavailable : bar.window !== null ? `${bar.window.remainingPercent}%` : proSeatWithoutFiveHour(quota, bar.kind) ? labels.quotaPro : "\u2014",
    reset: quota?.status === "ready" && bar.window ? resetTime(bar.window.resetsAt) : null
  });
  return {
    rows: bars(quota, labels, gemGroup).map((bar) => row(bar)),
    notice: quota?.stale ? labels.quotaStale : null
  };
}
var FEEDS = {
  gpt: { url: GPT_STATUS_URL, pollMs: 6e4, parse: parseGptQuota, fallback: unavailableGpt },
  kimi: { url: KIMI_STATUS_URL, pollMs: 6e4, parse: parseKimiQuota, fallback: unavailableKimi },
  gem: {
    url: GEM_QUOTA_URL,
    refreshUrl: GEM_QUOTA_REFRESH_URL,
    pollMs: GEM_POLL_INTERVAL_MS,
    parse: parseGemQuota,
    fallback: unavailableGem
  }
};
function startQuotaPolling(view, onQuota, fetchStatus = fetch, clock = window) {
  if (view === "ds") return { refresh: async () => {
  }, dispose: () => {
  } };
  const feed = FEEDS[view];
  let active = true;
  let generation = 0;
  let controller = null;
  let forcedInFlight = false;
  const poll = async (force) => {
    if (!active) return;
    if (!force && forcedInFlight) return;
    controller?.abort();
    controller = new AbortController();
    const current = ++generation;
    if (force) forcedInFlight = true;
    const targetUrl = force && feed.refreshUrl ? feed.refreshUrl : feed.url;
    try {
      const response = await fetchStatus(targetUrl, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Quota status unavailable");
      const parsed = feed.parse(await response.json());
      if (active && current === generation) onQuota(parsed);
    } catch {
      if (active && current === generation) onQuota(feed.fallback);
    } finally {
      if (current === generation && force) forcedInFlight = false;
    }
  };
  void poll(false);
  const interval = clock.setInterval(() => {
    void poll(false);
  }, feed.pollMs);
  return {
    refresh: () => poll(true),
    dispose: () => {
      active = false;
      forcedInFlight = false;
      generation++;
      controller?.abort();
      clock.clearInterval(interval);
    }
  };
}

// src/client/index.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var MIN_TOP = 56;
var SNAP_PX = 10;
var DOCK_KEY = "dsh.usage.dock.v1";
var VIEW_LABELS = {
  ds: "dsView",
  gpt: "gptView",
  kimi: "kimiView",
  gem: "gemView"
};
var REFRESH_LABELS = {
  ds: "refresh",
  gpt: "refreshGpt",
  kimi: "refreshKimi",
  gem: "refreshGem"
};
var VIEWS = ["ds", "gpt", "kimi", "gem"];
var GEM_GROUPS = ["gemini", "claude"];
var GEM_GROUP_LABELS = {
  gemini: "gemGroupGemini",
  claude: "gemGroupClaude"
};
var GEM_GROUP_TITLES = {
  gemini: "gemGroupGeminiTitle",
  claude: "gemGroupClaudeTitle"
};
function clampTop(top, maxTop) {
  return Math.min(maxTop, Math.max(MIN_TOP, top));
}
function loadDockTop() {
  try {
    const raw = localStorage.getItem(DOCK_KEY);
    if (!raw) return null;
    const j = JSON.parse(raw);
    return typeof j?.top === "number" && Number.isFinite(j.top) ? j.top : null;
  } catch {
    return null;
  }
}
function saveDock(top) {
  try {
    if (top == null) localStorage.removeItem(DOCK_KEY);
    else localStorage.setItem(DOCK_KEY, JSON.stringify({ top }));
  } catch {
  }
}
function fmtTokens(n) {
  if (n == null || !Number.isFinite(n)) return "\u2014";
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(Math.round(n));
}
function paid(n, currency = "\xA5") {
  return n == null || !Number.isFinite(n) ? "\u2014" : currency + n.toFixed(2);
}
function UsageCard(props) {
  const t = (key, params) => {
    if (typeof props.t === "function") {
      try {
        return props.t(key, params);
      } catch {
      }
    }
    let s = zh[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.replace("{" + k + "}", v);
    return s;
  };
  const [data, setData] = (0, import_react.useState)(null);
  const [failed, setFailed] = (0, import_react.useState)(false);
  const [refreshing, setRefreshing] = (0, import_react.useState)(false);
  const [quotaRefreshing, setQuotaRefreshing] = (0, import_react.useState)(false);
  const [view, setView] = (0, import_react.useState)(() => loadUsageView());
  const [gemGroup, setGemGroup] = (0, import_react.useState)(() => loadGemGroup());
  const [gptQuota, setGptQuota] = (0, import_react.useState)(null);
  const [kimiQuota, setKimiQuota] = (0, import_react.useState)(null);
  const [gemQuota, setGemQuota] = (0, import_react.useState)(null);
  const quotaSessionRef = (0, import_react.useRef)(null);
  const quotaRefreshGenRef = (0, import_react.useRef)(0);
  const [floatTop, setFloatTop] = (0, import_react.useState)(() => loadDockTop());
  const [floatGeo, setFloatGeo] = (0, import_react.useState)(null);
  const rootRef = (0, import_react.useRef)(null);
  const dragRef = (0, import_react.useRef)(null);
  const statsRequestRef = (0, import_react.useRef)(null);
  const statsGenerationRef = (0, import_react.useRef)(0);
  const busyRef = (0, import_react.useRef)(false);
  const fetchStats = (0, import_react.useCallback)(async (force) => {
    if (busyRef.current) return;
    statsRequestRef.current?.controller.abort();
    const controller = new AbortController();
    const generation = ++statsGenerationRef.current;
    statsRequestRef.current = { controller, generation };
    if (force) {
      busyRef.current = true;
      setRefreshing(true);
    }
    try {
      const r = await fetch("/api/usage/stats" + (force ? "?refresh=1" : ""), { cache: "no-store", signal: controller.signal });
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json();
      if (statsRequestRef.current?.generation === generation) {
        setData(j);
        setFailed(false);
      }
    } catch {
      if (statsRequestRef.current?.generation === generation) setFailed(true);
    } finally {
      if (statsRequestRef.current?.generation === generation) {
        statsRequestRef.current = null;
        if (force) {
          busyRef.current = false;
          setRefreshing(false);
        }
      }
    }
  }, []);
  (0, import_react.useEffect)(() => {
    void fetchStats(false);
    const iv = window.setInterval(() => {
      void fetchStats(false);
    }, 6e4);
    return () => {
      window.clearInterval(iv);
      statsRequestRef.current?.controller.abort();
      statsRequestRef.current = null;
      statsGenerationRef.current++;
      busyRef.current = false;
    };
  }, [fetchStats]);
  (0, import_react.useEffect)(() => {
    setGptQuota(null);
    setKimiQuota(null);
    setGemQuota(null);
    quotaRefreshGenRef.current++;
    setQuotaRefreshing(false);
    const session = startQuotaPolling(view, (quota) => {
      if ("windows" in quota) setKimiQuota(quota);
      else if ("gemini" in quota) setGemQuota(quota);
      else setGptQuota(quota);
    });
    quotaSessionRef.current = session;
    return () => {
      quotaSessionRef.current = null;
      quotaRefreshGenRef.current++;
      session.dispose();
    };
  }, [view]);
  const selectView = (next) => {
    if (next === view) return;
    quotaSessionRef.current?.dispose();
    quotaSessionRef.current = null;
    quotaRefreshGenRef.current++;
    setQuotaRefreshing(false);
    saveUsageView(next);
    setView(next);
  };
  const selectGemGroup = (next) => {
    if (next === gemGroup) return;
    saveGemGroup(next);
    setGemGroup(next);
  };
  const onRefresh = () => {
    void fetchStats(true);
    const session = quotaSessionRef.current;
    if (!session || view === "ds") return;
    const gen = ++quotaRefreshGenRef.current;
    setQuotaRefreshing(true);
    void session.refresh().finally(() => {
      if (quotaRefreshGenRef.current === gen) setQuotaRefreshing(false);
    });
  };
  (0, import_react.useLayoutEffect)(() => {
    if (floatTop != null && !floatGeo && rootRef.current) {
      const r = rootRef.current.getBoundingClientRect();
      setFloatGeo({ left: r.left, width: r.width });
    }
  }, [floatTop, floatGeo]);
  const onDown = (e) => {
    const root = rootRef.current;
    if (!root) return;
    dragRef.current = { startY: e.clientY, startRect: root.getBoundingClientRect(), dragging: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
    }
  };
  const onMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    if (!d.dragging && Math.abs(dy) < 6) return;
    d.dragging = true;
    const maxTop = Math.max(MIN_TOP, window.innerHeight - d.startRect.height - 12);
    setFloatGeo({ left: d.startRect.left, width: d.startRect.width });
    setFloatTop(clampTop(d.startRect.top + dy, maxTop));
  };
  const onUp = (e) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || !d.dragging) return;
    const maxTop = Math.max(MIN_TOP, window.innerHeight - d.startRect.height - 12);
    const rawTop = d.startRect.top + (e.clientY - d.startY);
    if (Math.abs(rawTop - d.startRect.top) < SNAP_PX) {
      setFloatTop(null);
      saveDock(null);
      return;
    }
    const next = clampTop(rawTop, maxTop);
    setFloatTop(next);
    saveDock(next);
  };
  const resetDock = () => {
    setFloatTop(null);
    saveDock(null);
  };
  if (props.wide === false) return null;
  const isFloat = floatTop != null;
  const isBusy = refreshing || quotaRefreshing;
  const style = isFloat && floatGeo ? { position: "fixed", top: floatTop, left: floatGeo.left, width: floatGeo.width, zIndex: 70 } : void 0;
  const bal = data?.balance;
  const balanceText = bal ? paid(bal.total, bal.currency === "USD" ? "$" : "\xA5") : failed ? t("unavailable") : null;
  const quotaSnapshot = view === "kimi" ? kimiQuota : view === "gem" ? gemQuota : view === "gpt" ? gptQuota : null;
  const quotaView = quotaPresentation(quotaSnapshot, {
    ...zh,
    kimiView: t("kimiView"),
    gemView: t("gemView"),
    fiveHour: t("fiveHour"),
    weekly: t("weekly"),
    quotaLogin: t("quotaLogin"),
    gemQuotaLogin: t("gemQuotaLogin"),
    quotaDisabled: t("quotaDisabled"),
    quotaUnavailable: t("quotaUnavailable"),
    quotaStale: t("quotaStale"),
    quotaReset: t("quotaReset"),
    quotaMonth: t("quotaMonth"),
    quotaWindow: t("quotaWindow")
  }, gemGroup);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { ref: rootRef, className: "dsh-usg_block" + (isFloat ? " dsh-usg_float" : ""), style, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_divider" }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_head", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-usg_grip",
            title: t("drag"),
            "aria-label": t("drag"),
            onPointerDown: onDown,
            onPointerMove: onMove,
            onPointerUp: onUp,
            onPointerCancel: onUp,
            onDoubleClick: resetDock,
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", "aria-hidden": true, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M2.5 4.5h11M2.5 8h11M2.5 11.5h11", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round" }) })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_title", children: t("title") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_views", role: "group", "aria-label": t("title"), children: VIEWS.map((option) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-usg_view",
            "aria-pressed": view === option,
            onClick: () => selectView(option),
            children: t(VIEW_LABELS[option])
          },
          option
        )) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-usg_refresh",
            title: t(REFRESH_LABELS[view]),
            "aria-label": t(REFRESH_LABELS[view]),
            disabled: isBusy,
            onClick: onRefresh,
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { width: "13", height: "13", viewBox: "0 0 16 16", fill: "none", "aria-hidden": true, className: isBusy ? "dsh-usg_spin" : void 0, children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M13.4 8a5.4 5.4 0 1 1-1.6-3.85", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round" }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M13.6 1.6v3h-3", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round" })
            ] })
          }
        )
      ] }),
      view === "gem" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_subhead", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_subviews", role: "group", "aria-label": t("gemGroupLabel"), children: GEM_GROUPS.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          type: "button",
          className: "dsh-usg_subview",
          "aria-pressed": gemGroup === group,
          title: t(GEM_GROUP_TITLES[group]),
          onClick: () => selectGemGroup(group),
          children: t(GEM_GROUP_LABELS[group])
        },
        group
      )) }) }),
      view === "ds" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_label", children: t("balance") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_value", title: bal?.stale ? t("balanceStale") : void 0, children: balanceText ?? "\u2026" })
      ] }) : quotaView.rows.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_row dsh-usg_quota", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_label", children: row.label }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "dsh-usg_quota_detail", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_num", children: row.value }),
          row.reset && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_reset", children: t("quotaReset", { time: row.reset }) })
        ] })
      ] }, index)),
      view === "ds" && bal?.stale && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_notice", children: t("balanceStale") }),
      view !== "ds" && quotaView.notice && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-usg_notice", children: quotaView.notice }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_label", children: t("today") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_num", children: fmtTokens(data?.today?.tokens?.total) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-usg_row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_label", children: t("month") }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "dsh-usg_num", children: fmtTokens(data?.month?.tokens?.total) })
      ] })
    ] })
  ] });
}
var inject = ["slots", "locale"];
function apply(ctx) {
  ctx.effect(() => {
    const style = document.createElement("style");
    style.setAttribute("data-dsh-plugin", "dsh-usage");
    style.textContent = css;
    document.head.appendChild(style);
    return () => {
      style.remove();
    };
  }, "dsh-usage: styles");
  ctx.effect(() => {
    if (ctx.locale?.register) return ctx.locale.register(NS, { zh, en });
  }, "dsh-usage: dictionaries");
  ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
    name: "sidebar.footer.action",
    id: "dsh-usage",
    order: 10,
    locale: NS
  }, UsageCard), "dsh-usage: usage card");
}

return module.exports; } });
