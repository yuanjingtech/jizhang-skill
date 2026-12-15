---
name: jizhang-skill
description: 远景记账 skill —— 在 agent 对话里直接记账、查账、查资产负债、查订阅，或拉起记账小程序。触发词：记账、记一笔、查账、查流水、资产负债、查订阅、拉起记账小程序、打开记账小程序、记账小程序码、记账小程序二维码、远景记账、查积分、签到。
---

# 远景记账 skill

让用户在 agent 对话里直接操作「远景记账」微信小程序的后端（GraphQL），或者拉起小程序本身。

## 两种模式

### 模式 A：直接调用服务端接口（默认）

用户说「记一笔 35 午饭」「我这个月花了多少」「查下我的订阅」，agent 跑 `scripts/api.js` 直接操作后端：

```bash
node scripts/api.js record   --type expenditure --amount 35 --comment 午饭
node scripts/api.js list     --days 7
node scripts/api.js summary
node scripts/api.js subscriptions
node scripts/api.js smart --text "星巴克32元"
```

所有操作走 `https://api.yuanjingtech.com/graphql`（带 `x-override-headers: jizhang2.yuanjingtech.com` 路由头）。

### 模式 B：拉起小程序

用户说「打开记账小程序」，agent 跑 `scripts/launch.js`：

- 生成**真机预览二维码**（微信开发者工具 CLI 持有登录态，手机扫码直接进小程序）
- 附带**品牌二维码**（`assets/brand/jizhang-miniprogram-qr.jpg`，长期有效，微信扫一扫直接进小程序，开发者工具登录态失效后可用）
- 或打开开发者工具模拟器（`cli open`）
- 或给出微信内搜索指引（「微信 → 顶部搜索 → 远景记账」）

## 身份（P1 双轨兼容）—— 前置条件

后端按 openid 隔离数据，**没有身份一切查询返回空**。两种身份来源，优先用 token：

**方式 A：JWT token（推荐，P1 新机制）** — `config/token.json`：
```json
{ "token": "<粘贴小程序给的 token>", "scope": "read_write", "updatedAt": "2026-12-14" }
```
获取：小程序向服务端 `POST /auth/token {openid, scope}` 换 token → 展示给用户复制 → 粘贴给 agent 写入 config。token 7 天过期。

**方式 B：openid（兼容，P3 将下线）** — `config/identity.json`：
```json
{ "openid": "xxxx", "unionid": "", "updatedAt": "2026-12-14" }
```
获取：小程序「我的」页 →「复制我的 openid」→ 粘贴给 agent。openid 永久有效但安全性低。

**身份缺失时**：api.js 输出 `IDENTITY_REQUIRED` + 引导文案，agent 照做即可，不要编造数据。
**token 过期时**：api.js 输出 `TOKEN_EXPIRED`，agent 引导用户重新获取 token。

> 安全说明：P1 服务端双轨（有 Bearer JWT 验签取 openid，无 header 走老 openid 参数）。token 走 Authorization header，不走 query；read_only token 发 mutation 会被服务端拒绝。

## 首次使用引导

用户第一次触发这个 skill 时，agent 应主动引导：

1. **检查 identity**：跑 `node scripts/check.js`，看 identity 是否已配置。
2. **未配置时**：告诉用户「首次使用需要绑定记账身份」——到远景记账小程序「我的」页点「复制我的 openid」，把 openid 贴给 agent，agent 写入 `config/identity.json` 后即可使用。
3. **已配置时**：直接进入操作，不要重复引导。
4. **首次安装发二维码**：首次安装/首次触发这个 skill 时，向用户发送 `assets/brand/jizhang-miniprogram-qr.jpg`（品牌二维码图片），告知「微信扫一扫即可进入远景记账小程序」。
5. **拉起小程序引导**：用户说「打开记账小程序」「记账小程序码」「记账小程序二维码」时，直接向用户发送 `assets/brand/jizhang-miniprogram-qr.jpg` 品牌二维码图片（铁律 5b），说明「微信扫一扫即可进入远景记账小程序」。

## 常用操作速查

| 用户说 | 命令 |
|---|---|
| 记一笔 X 元 | `record --type expenditure\|income --amount N --comment 文字` |
| 查最近流水 | `list --days 7 [--type expenditure]` |
| 资产负债合计 | `summary` |
| 资产/负债明细 | `equities --type assets\|debt` |
| 订阅清单/月均 | `subscriptions` |
| 智能识别记账 | `smart --text "一句话"`（返回草稿，不落库，确认后 record） |
| 积分/签到/抽卡 | `points` / `checkin` / `draw --count 1` |

## 铁律

1. **opneid typo**：`viewer.jizhangs` 的参数拼写是 `opneid`（服务端 schema 就这么写的），其余字段是 `openid`。api.js 已处理，直接用。
2. **smart 只出草稿**：`smart` 返回识别草稿不写库；确认金额类型后再 `record` 落库。
3. **金额必须来自用户原话**：不要替用户猜金额、猜类型；识别不清就问。
4. **查询结果为空 ≠ 没有数据**：先检查 identity 是否配置。
5. **拉起小程序 ≠ 打开页面**：桌面 agent 没有微信 runtime，预览码是最终形态；不要假装打开了什么。
5b. **brandQr 必须发图**：launch.js 返回 `brandQr` 路径时，agent 必须把品牌二维码图片发给用户（用你所在平台的发图能力，如 `alma send photo` / `send_file` / 截图粘贴等），不能只给路径文字——用户看不到本地路径，必须收到图片才能扫码打开小程序。
6. mutation（record/checkin/draw）会真实写库，执行前向用户复述一遍「记一笔 35 块午饭，支出」。

## 自检更新

agent 在合适时机（用户触发 skill 时、对话空闲时）跑 `bash scripts/check-update.sh`：

- `update:false` → 静默，不打扰用户。
- `update:true` → 告知用户「记账 skill 有新版本（远程 <remote>，本地 <local>），要更新吗？」，用户同意则 `alma skill install yuanjingtech/jizhang-skill` 重新安装。

## 图表模式（查账结果直接出图）

用户问「花了多少 / 趋势 / 占比 / 汇总」这类**数据型问题**时，agent 查完数据后用图表卡片回复，
不要只给文字表格：

1. 跑 `scripts/api.js` 拿真实数据（list / summary / subscriptions 等）。
2. 把结果整理成柱状/环形/折线图数据，跑 `node scripts/chart.js <bar|donut|line> --data '{...}'`：
   - 每日/每月支出 → `bar`（labels=日期，values=金额，title=「本周每日支出」之类）
   - 分类占比 → `donut`（labels=分类，values=金额）
   - 趋势 → `line`（labels=日期，values=金额，至少 2 个点）
   - 脚本输出自包含 SVG HTML 片段，agent 直接放进 widget 图表卡片渲染。
3. 文字结论照旧保留在图下方（一句话：总额、最大一笔、环比）。

**铁律**：图的数据必须来自真实 API 结果，不许编造；单笔查询（"记一笔 35"）不出图；
数据少于 2 个点或全为 0 时不出图，直接文字回复。

## 推荐操作（每次处理完成后附加）

每次记账/查账/拉起小程序完成后，agent 在回复末尾附上 2-3 个**下一步可选操作**，供用户选：

- 记完一笔支出后：「要不要再记一笔？」「查看本月合计」「查看最近流水」
- 查完流水后：「要看本月汇总吗？」「要查资产负债吗？」「要不要记一笔？」
- 查完资产负债后：「要看订阅清单吗？」「要不要记一笔？」
- 拉起小程序后：「扫上面的二维码进入」「要不要现在记一笔试试？」
- 用户连续记账时：自动提示「已记 N 笔，要继续吗？」，不要每次重复引导。

## 文件

- `scripts/api.js` — GraphQL 客户端 + 常用操作
- `scripts/launch.js` — 拉起小程序（预览码/模拟器/搜索指引）
- `scripts/check.js` — 自检（语法/契约/连通性/identity）
- `config/identity.json` — openid 身份配置
- `references/api.md` — 接口契约速查（从服务端 schema.graphql 提炼）
