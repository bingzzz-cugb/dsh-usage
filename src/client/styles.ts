// dsh-usage 卡片样式：与工作台同排等宽（flex:1 1 0，行内两窗对齐等长）；
// 头部（≡ 拖动 / 标题 / 视图切换 / 刷新）+ 可选子标签 + 数据行，行间横线分隔
export const css = [
  // 卡片整体（停靠态在侧边栏底部座位内，通栏宽；浮动态 position:fixed）
  '.dsh-usg_block{box-sizing:border-box;display:flex;flex-direction:column;flex:none;width:100%}',
  // 侧边栏底部座位默认是横向 flex 行；改为纵向堆叠：用量卡在上、工作台在下，各自通栏对齐。
  // 窄栏（收起态）恢复横向，避免小图标被竖排。
  'div:has(> [data-slot="sidebar.footer.action"]){flex-direction:column!important}',
  '.hHd-Xa_collapsed div:has(> [data-slot="sidebar.footer.action"]){flex-direction:row!important}',
  '.dsh-usg_divider{flex:none;height:1px;background:var(--dsw-alias-border-l1,#262b36);margin:2px 0}',
  '.dsh-usg_card{flex:none;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l1,#262b36);border-radius:7px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.03));overflow:hidden}',
  '.dsh-usg_float{flex:none;min-width:196px;border:1px solid var(--dsw-alias-border-l2,#3a4150);border-radius:10px;padding:6px;background:var(--dsw-alias-bg-base,#0b0e14);box-shadow:var(--dsw-shadow-lv2,0 8px 24px rgba(0,0,0,.4))}',
  '.dsh-usg_float .dsh-usg_card{border:none}',
  '.dsh-usg_float .dsh-usg_divider{margin:0 0 2px}',
  // 头部
  '.dsh-usg_head{flex:none;display:flex;align-items:center;gap:4px;height:22px;padding:0 5px 0 3px;border-bottom:1px solid var(--dsw-alias-border-l1,#262b36)}',
  '.dsh-usg_grip{display:flex;align-items:center;justify-content:center;width:19px;height:19px;padding:0;border:none;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}',
  '.dsh-usg_grip:hover{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}',
  '.dsh-usg_grip:active{cursor:grabbing;color:var(--dsw-alias-state-accent-primary,#4f8ef7)}',
  '.dsh-usg_title{flex:1;min-width:0;font-size:10px;font-weight:600;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa4b2);user-select:none;-webkit-user-select:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.dsh-usg_views{display:flex;flex:none;gap:1px;border-radius:5px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}',
  '.dsh-usg_view{border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa4b2);padding:2px 3.5px;min-height:19px;font-size:10px;font-weight:600;cursor:pointer}',
  '.dsh-usg_view[aria-pressed="true"]{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-border-l2,#3a4150)}',
  // Gem 视图内部二级模型组切换（Gemini / Claude）
  '.dsh-usg_subhead{display:flex;align-items:center;padding:3px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,#262b36)}',
  '.dsh-usg_subviews{display:flex;flex:1;gap:2px;padding:1px;border-radius:5px;background:var(--dsw-alias-fill-l1,rgba(255,255,255,.05))}',
  '.dsh-usg_subview{flex:1;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);padding:1px 6px;min-height:17px;font-size:10px;font-weight:600;cursor:pointer;white-space:nowrap}',
  '.dsh-usg_subview:hover{color:var(--dsw-alias-label-secondary,#9aa4b2)}',
  '.dsh-usg_subview[aria-pressed="true"]{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-border-l2,#3a4150)}',
  '.dsh-usg_view:focus-visible,.dsh-usg_subview:focus-visible,.dsh-usg_refresh:focus-visible,.dsh-usg_grip:focus-visible{outline:2px solid var(--dsw-alias-state-accent-primary,#4f8ef7);outline-offset:1px}',
  '.dsh-usg_refresh{display:flex;align-items:center;justify-content:center;width:19px;height:19px;padding:0;border:none;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary,#6e7683);cursor:pointer}',
  '.dsh-usg_refresh:hover:not(:disabled){color:var(--dsw-alias-state-accent-primary,#4f8ef7);background:var(--dsw-alias-fill-l1,rgba(255,255,255,.06))}',
  '.dsh-usg_refresh:disabled{opacity:.55;cursor:default}',
  '@keyframes dsh-usg-spin{to{transform:rotate(360deg)}}',
  '.dsh-usg_spin{display:block;animation:dsh-usg-spin .8s linear infinite;transform-origin:center}',
  // 数据行：行间横线
  '.dsh-usg_row{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;padding:4px 10px}',
  '.dsh-usg_row + .dsh-usg_row{border-top:1px solid var(--dsw-alias-border-l1,#262b36)}',
  '.dsh-usg_label{flex:none;font-size:10.5px;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary,#6e7683)}',
  '.dsh-usg_value{font-size:13px;font-weight:700;line-height:16px;color:var(--dsw-alias-positive-primary,#4ade80);font-variant-numeric:tabular-nums}',
  '.dsh-usg_num{font-size:11.5px;font-weight:600;line-height:16px;color:var(--dsw-alias-label-primary,#e6e8eb);font-variant-numeric:tabular-nums}',
  '.dsh-usg_quota{align-items:flex-start}',
  '.dsh-usg_quota_detail{display:flex;flex-direction:column;align-items:flex-end;min-width:0;text-align:right;overflow-wrap:anywhere}',
  '.dsh-usg_reset{font-size:9px;line-height:12px;color:var(--dsw-alias-label-tertiary,#6e7683)}',
  '.dsh-usg_notice{padding:0 10px 4px;font-size:9px;color:var(--dsw-alias-label-secondary,#9aa4b2)}',
].join('\n')
