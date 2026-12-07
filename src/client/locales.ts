/** zh dictionary for the usage namespace (fallback when host locale service is absent). */
export const zh = {
  'title': '用量',
  'drag': '按住拖动调整位置（双击复位）',
  'refresh': '立即刷新余额与用量',
  'refreshGpt': '立即刷新 GPT 额度与用量',
  'refreshKimi': '立即刷新 Kimi 额度与用量',
  'refreshGem': '立即刷新 Gem 额度与用量',
  'balance': '余额',
  'today': '今日用量',
  'month': '本月用量',
  'unavailable': '暂不可用',
  'dsView': 'DS',
  'gptView': 'GPT',
  'kimiView': 'Kimi',
  'gemView': 'Gem',
  'gemGroupLabel': 'Gem 模型组',
  'gemGroupGemini': 'Gemini',
  'gemGroupClaude': 'Claude',
  'gemGroupGeminiTitle': 'Gemini 模型组额度',
  'gemGroupClaudeTitle': 'Claude 与 GPT 模型组额度',
  'fiveHour': '5 小时',
  'weekly': '7 天',
  'quotaLogin': '请在订阅插件登录',
  'gemQuotaLogin': '请先登录 Antigravity',
  'quotaDisabled': '线路已停用',
  'quotaUnavailable': '额度暂不可用',
  'quotaStale': '旧数据',
  'quotaPro': 'Pro',
  'quotaReset': '重置：{time}',
  'quotaMonth': '月度',
  'quotaWindow': '额度',
  'balanceStale': '余额未刷新，显示上次读数',
} satisfies Record<string, string>

/** The usage namespace key union. */
export type UsageKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'title': 'Usage',
  'drag': 'Drag to move · double-click to reset',
  'refresh': 'Refresh balance & usage now',
  'refreshGpt': 'Refresh GPT quota & usage now',
  'refreshKimi': 'Refresh Kimi quota & usage now',
  'refreshGem': 'Refresh Gem quota & usage now',
  'balance': 'Balance',
  'today': 'Today',
  'month': 'This month',
  'unavailable': 'Unavailable',
  'dsView': 'DS',
  'gptView': 'GPT',
  'kimiView': 'Kimi',
  'gemView': 'Gem',
  'gemGroupLabel': 'Gem model group',
  'gemGroupGemini': 'Gemini',
  'gemGroupClaude': 'Claude',
  'gemGroupGeminiTitle': 'Gemini models quota',
  'gemGroupClaudeTitle': 'Claude & GPT models quota',
  'fiveHour': '5 hours',
  'weekly': '7 days',
  'quotaLogin': 'Sign in to the subscription plugin',
  'gemQuotaLogin': 'Sign in to Antigravity',
  'quotaDisabled': 'Line disabled',
  'quotaUnavailable': 'Quota unavailable',
  'quotaStale': 'Old data',
  'quotaPro': 'Pro',
  'quotaReset': 'Resets: {time}',
  'quotaMonth': 'Monthly',
  'quotaWindow': 'Quota',
  'balanceStale': 'Balance not refreshed — showing the last reading',
} satisfies Record<UsageKey, string>

/** Locale namespace id registered under ctx.locale. */
export const NS = 'usage'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The usage card copy. */
    [NS]: UsageKey
  }
}
