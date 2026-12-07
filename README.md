# dsh-usage — DeepSeek Harness 侧边栏用量与多平台额度卡片插件

`dsh-usage` 是一款面向 **DeepSeek Harness (DSH)** 的独立侧边栏「用量」卡片插件（零运行时第三方依赖），在左侧边栏底部常驻展示：

- **今日 / 本月 Token 总量**（按 `K / M / B` 自动换算，覆盖全模型、主会话与子代理会话，自动剔除分叉/继承会话重复计数）
- **四视图快捷切换（`DS` / `GPT` / `Kimi` / `Gem`）**：实时查看 DeepSeek 余额与 ChatGPT Codex、Kimi Code、Antigravity（Gemini / Claude）的剩余额度与重置时间

---

## 核心特性

1. **DS 视图（开箱即用）**
   - 优先读取 DSH 账号钱包（`get_user_summary`），账号凭证缺失时自动回退至 DeepSeek 官方 `/user/balance`（`DEEPSEEK_API_KEY`）。
   - **余额请求直连不走系统代理**（`node:http(s)`）：即使关闭 Clash 等系统代理，余额依然正常刷新。
   - 网络失败时保留上次读数并显示「余额未刷新，显示上次读数」，绝不把冻结旧值伪装成最新余额。

2. **GPT / Kimi / Gem 额度视图（按需联动）**
   - **GPT 视图**：只读访问已安装订阅插件的同源接口 `GET /api/dsh-chatgpt-subscription/status`，展示 Codex 主额度的「5 小时」与「7 天」剩余百分比及本地时区重置时间（自动识别 Pro 家族套餐，避免无 5 小时窗口时误显 `—`）。
   - **Kimi 视图**：只读访问 `GET /kimi-code/api/status`，按账号实际窗口顺序渲染全部额度池（5 小时 / 7 天 / 月度共享池 / 月度 Kimi Code 池）。
   - **Gem 视图**：调用本机官方 Antigravity CLI（`agy -p "/usage" --output-format json`）只读查询额度，内置 `Gemini / Claude` 二级切换、10 分钟服务端缓存与并发单飞；Windows 下以 `windowsHide: true` 静默执行并抑制自动更新弹窗，告别刷新闪黑框。
   - **严格状态区分**：加载中显示 `…`、缺失显示 `—`、未登录/不可用显示明确提示、过期快照另起「旧数据」标注，绝不制造假的 `0%`。

3. **精准本地 Token 统计**
   - 增量扫描 `~/.dsh/sessions/**` 下各代会话日志（`session.jsonl` → `session.v3.jsonl` → `session.v4.jsonl`，支持 `.zstd` 逐帧解压），兼容主会话与裸 UUID 子代理目录。
   - 内置**日志整文件重写自愈**与**分叉/继承会话前缀去重**（识别 `isSeeded` + `session/end-seed { inherited: true }` 与旧版 `seedLength`），避免分叉或重开导致用量翻倍。
   - 统计状态持久化至 `~/.dsh/storages/worktable.usage.v1.json`，增量扫描开销极低。

4. **轻量无干扰交互**
   - 挂载于 `sidebar.footer.action` 座位，支持中 / 英文界面自动切换（跟随 DSH 语言）。
   - 按住卡片左上角 `≡` 可纵向拖拽为悬浮卡片（位置持久化至浏览器 `localStorage`），双击 `≡` 一键复位停靠；点击右上角 `↻` 立即强制刷新。

---

## 安装方法

### 环境要求

- **DeepSeek Harness (DSH)** Desktop 或 Web（内置 Node.js `>= 22.15`）
- 本插件**无任何运行时外部依赖**，仓库与 Release 均已包含预构建的 `lib/` 产物，无需编译即可直接安装使用。

### 方式一：DSH 客户端图形界面安装（推荐给同学）

1. 打开 DSH 左侧边栏的 **插件** 页面，点击 **添加插件**。
2. 在输入框中粘贴以下任意一种地址：
   - **Release 压缩包直链（推荐，无需安装 Git）**：
     ```text
     https://github.com/bingzzz-cugb/dsh-usage/releases/download/v0.4.8/dsh-usage-0.4.8.tgz
     ```
   - **或 GitHub 仓库地址**：
     ```text
     https://github.com/bingzzz-cugb/dsh-usage.git
     ```
   - **或先在 [Releases](https://github.com/bingzzz-cugb/dsh-usage/releases) 下载 `dsh-usage-0.4.8.tgz`**，将本地绝对路径（如 `C:\Users\你的用户名\Downloads\dsh-usage-0.4.8.tgz`）粘贴进输入框。
3. 点击 **安装**，完成后点击 **立即启用**（如界面未立即出现卡片，刷新页面或重启 DSH Desktop 即可）。

### 方式二：命令行安装

**直接从 Release 安装（Desktop）：**

```bash
dsh plugin --profile desktop add https://github.com/bingzzz-cugb/dsh-usage/releases/download/v0.4.8/dsh-usage-0.4.8.tgz
```

**从本地 `.tgz` 离线安装：**

```bash
dsh plugin --profile desktop add ./dsh-usage-0.4.8.tgz
```

**克隆仓库安装：**

```bash
git clone https://github.com/bingzzz-cugb/dsh-usage.git
dsh plugin --profile desktop add ./dsh-usage
```

> 如使用 DSH Web 端，将上述命令中的 `--profile desktop` 替换为 `--profile web` 即可。

---

## 各视图前提与可选配置

| 视图 | 展示内容 | 前提条件 | 刷新周期 |
| --- | --- | --- | --- |
| **DS** | DeepSeek 账户余额 | DSH 登录账号或配置 `DEEPSEEK_API_KEY`（开箱即用） | 60s（服务端 30s 缓存） |
| **GPT** | Codex 5 小时 / 7 天额度与重置时间 | 已安装并登录对应 ChatGPT 订阅插件（可选） | 60s（仅切换到 GPT 视图时轮询） |
| **Kimi** | Kimi Code 各窗口额度与重置时间 | 已安装并登录对应 Kimi 订阅插件（可选） | 60s（仅切换到 Kimi 视图时轮询） |
| **Gem** | Antigravity Gemini / Claude 5 小时与 7 天额度 | 本机已安装并登录 `agy` CLI（可选） | 10 分钟（仅切换到 Gem 视图时轮询） |

> 未安装 GPT / Kimi 订阅插件或 `agy` CLI 完全不影响 **DS 视图**与**今日 / 本月 Token 统计**的正常使用。

### Gem 视图可选配置文件

Gem 视图通过自有配置文件 `~/.dsh/storages/dsh-usage-gem-quota.json` 控制（文件不存在时默认启用并自动查找 `agy`）：

```json
{
  "enabled": true,
  "binaryPath": null
}
```

- 如不希望本插件调用 `agy`，可将 `"enabled"` 设为 `false`。
- `agy` 可执行文件查找顺序：自有配置 `binaryPath` → 旧版 `antigravity-acp-settings.json` 中的 `binaryPath` → 环境变量 `DSH_ANTIGRAVITY_ACP_BIN` → `~/.gemini/bin/agy(.exe)` → Windows `%LOCALAPPDATA%\Programs\Antigravity\bin\agy.exe` / Unix `/usr/local/bin/agy`。

---

## 隐私与安全

- 所有 Token 用量统计均在本机扫描 `~/.dsh/sessions/` 完成，不上传任何对话内容或统计数据。
- DeepSeek 余额仅在本地使用你的 DSH 凭证直连官方接口；GPT / Kimi 视图仅调用本机同源只读状态接口，不读取、不存储、不转发任何订阅凭证。

---

## 更新与卸载

- **更新**：在 DSH **插件** 页面先卸载旧版本，再按安装步骤添加新版本的 `.tgz` 或仓库地址即可（历史 Token 统计状态保存在 `~/.dsh/storages/worktable.usage.v1.json`，升级不丢失）。
- **卸载**：在 DSH **插件** 页面找到 `dsh-usage` 点击卸载，或执行：
  ```bash
  dsh plugin --profile desktop remove dsh-usage
  ```

---

## 服务端路由一览

- `GET /api/usage/health`：插件健康检查与当前版本号
- `GET /api/usage/stats`：余额与今日 / 本月 Token 汇总（加 `?refresh=1` 绕过 30s 缓存强制刷新）
- `GET /api/usage/agy-quota`：Antigravity 额度只读查询（加 `?refresh=1` 绕过 10 分钟缓存立即查询）

---

## 本地开发与打包

```bash
npm install      # 安装开发依赖（esbuild）
npm run build    # 构建 lib/client.js 与 lib/index.js
npm run check    # 语法校验产物
npm test         # 运行全部自动化单元测试（node --test）
npm pack         # 生成离线安装包 dsh-usage-<version>.tgz
```

## License

[MIT](./LICENSE)
