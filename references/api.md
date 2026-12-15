# 远景记账接口契约速查

提炼自服务端 `jizhang_server_nestjs/src/jizhang/schema.graphql`（2026-12-14）。
传输：POST `https://api.yuanjingtech.com/graphql`，头 `x-override-host: jizhang2.yuanjingtech.com`。

## 身份

- JWT token 体系：客户端带 `Authorization: Bearer <JWT>`，服务端验签后用 JWT 里的 openid 覆盖查询参数
- 查询里的 openid/unionid 参数传空串即可（middleware 覆盖）；没有 token → 查询返回空/被拒
- token 从小程序「我的」页「复制给 agent 的 prompt」获取（7 天过期）

## Query（包在 viewer 下）

| 字段 | 参数 | 说明 |
|---|---|---|
| `viewer.jizhangs` | **opneid**（typo！）、unionid、type | 收支流水 |
| `viewer.jizhang` | openid、unionid、id | 单笔 |
| `viewer.dates` | start、end、reverse | 日期分组（每天带 jizhangSum） |
| `viewer.equities` | openid、unionid、type、first=20、after、reverse | 资产/负债列表 |
| `viewer.equity` | openid、unionid、id | 单条资产/负债 |
| `viewer.equitySums` | openid、unionid | 资产合计/负债合计（不受分页限制） |
| `viewer.accounts` | openid、unionid、type、equityId、first、after、reverse | 账款 |
| `viewer.account` | openid、unionid、id | 单条账款 |
| `viewer.subscriptions` | openid、unionid、status、category | 订阅清单 |
| `viewer.subscriptionSummary` | openid、unionid | 月均/年化/7天内将扣款 |
| `viewer.subscriptionCalendar` | openid、unionid、months=6 | 扣款日历 |
| `viewer.pointsAccount` | openid、unionid | 积分余额/签到状态 |
| `viewer.pointsLedger` | openid、unionid、first=20 | 积分流水 |
| `viewer.gachaCards` | openid、unionid、poolId | 卡牌（poolId="all" 聚合全部池） |
| `viewer.gachaPool(s)` | openid、unionid | 卡池信息 |
| `viewer.adStatus` | openid、unionid | 看广告今日剩余次数 |

## Mutation

| 根 | 操作 | 参数 |
|---|---|---|
| `jizhang` | create | openid、unionid、time、comment、amount、accountId（**不收 type**，服务端按金额正负推断：负=支出、正=收入；返回 amount 带符号） |
| `jizhang` | update / delete | openid、unionid、id、… |
| `jizhang` | smart | openid、unionid、comment（文字→草稿，**不落库**） |
| `jizhang` | recognize | openid、unionid、speech（语音识别） |
| `jizhang` | code2session | code（wx.login code → openid/session_key） |
| `equity` | create / update / delete | openid、unionid、type、time、comment、amount、periodType、periodNumber、accounts(JSON) |
| `equity` | createSubscription | openid、unionid、title、amount、periodType、startTime、endTime、category |
| `equity` | updateSubscription / cancel / resume / advance | openid、unionid、id、… |
| `equity` | advanceDue | openid、unionid（进页兜底推进，返回推进条数） |
| `account` | generate | openid、unionid、time、amount、periodType、periodNumber、equityType、equityComment |
| `points` | checkIn | openid、unionid |
| `points` | draw | openid、unionid、count=1、drawId、poolId |
| `points` | claimAdReward / drawByAd | openid、unionid、eventId、adUnitId、drawId、poolId |

## 已知坑

1. **`viewer.jizhangs` 参数拼写是 `opneid`**（服务端 schema typo 已生效），传 `openid` 会报
   `Unknown argument "openid" ... Did you mean "opneid"?`。其余字段都是 `openid`。
2. 字符串参数直接插值进查询（无 variables），必须转义 `"` 和 `\`。
3. `smart` 是 mutation 但只返回草稿（JizhangItemDraft），不写库——确认后走 `record` 落库。
4. 金额字段是字符串（"35.00"），不是数字。
5. `type` 取值：`expenditure`（支出）/ `income`（收入）；equity 的 `type`：`assets` / `debt`。
6. **create mutation 不收 type 参数**（schema 无此参数）—— 支出传负数金额（如 "-35.00"），收入传正数，服务端按符号推断类型；返回的 amount 带符号（"-35"/"+20"）。
7. `viewer.jizhangs` 只有 opneid/unionid 两个参数，**无 type 过滤**；要按类型过滤必须走 `dates(start,end) { jizhangs(openid, type) }`。
8. mutation 返回对象必须带子字段选择（`create { id ... }`），不能裸 `create`。
