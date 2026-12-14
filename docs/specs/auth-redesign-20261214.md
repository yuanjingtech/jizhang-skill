# 鉴权重设计方案

2026-12-14。当前 openid 直接当 GraphQL query 参数传输，三个安全问题：
1. 永久凭证——泄露即永久，无法吊销
2. 明文传参——query string 易截获、日志泄露
3. 无作用域——拿到 openid 就能读写全部数据

## 现状

```
Skill → GraphQL(openid="xxx") → Server 直接信任 openid → 查/写数据
```

服务端零鉴权：无 middleware、无 guard、无 token 验证。openid 就是全部凭证。

## 设计目标

- openid 不出服务端，客户端只持有服务端签发的 token
- token 有过期时间、可吊销、有作用域（只读/读写）
- token 走 Authorization header，不走 query 参数
- 改动最小：服务端加一个 auth 模块 + 改 GraphQL 入口取身份，skill 改发 token

## 方案：服务端签发 scoped JWT

### 架构

```
┌──────────┐    wx.login     ┌──────────────┐
│ 小程序   │ ──── code ────→ │  服务端       │
│ (有openid)│ ←── openid ─── │  code2session │
└────┬─────┘                 └──────┬───────┘
     │                              │ 签发 JWT
     │ POST /auth/token             ▼
     │ {openid, scope}       ┌──────────────┐
     ├─────────────────────→ │  AuthModule  │
     │ ←── JWT token ──────  │  (新增)       │
     │                       └──────────────┘
     │ 复制 token 给 agent
     ▼
┌──────────┐  Authorization: Bearer <JWT>  ┌──────────────┐
│  Skill   │ ──────────────────────────→  │  GraphQL      │
│ (存token)│ ←── 数据 ────────────────── │  (验JWT取openid)│
└──────────┘                             └──────────────┘
```

### 流程

1. **小程序侧**（已有 openid）：调 `POST /auth/token {openid, scope:"read_write"}` → 服务端签发 JWT（7 天过期，HS256，payload={openid, scope, exp}）→ 小程序展示 token 给用户复制
2. **Skill 侧**：config 存 JWT token（不是 openid）→ 所有 GraphQL 请求带 `Authorization: Bearer <JWT>` header
3. **服务端**：GraphQL 入口从 header 取 JWT → 验证签名+过期 → 提取 openid → 传给 service 层

### JWT 设计

```
Header:  {"alg":"HS256","typ":"JWT"}
Payload: {"openid":"oh_xxx","scope":"read_write","iat":...,"exp":...}
Secret:  服务端环境变量 JWT_SECRET（32 字节随机）
```

- **scope**：`read_only`（只查不写）/ `read_write`（读写）—— 小程序「复制给 agent 的 prompt」按钮默认签 `read_write`，可选只读
- **exp**：默认 7 天，可吊销（服务端维护 revoked_tokens 集合或 Redis blacklist）
- **alg**：HS256（对称签名，服务端单密钥简单可靠）

### ⚠️ 线上兼容（关键约束，不能硬切）

线上小程序（v1.2.2 及所有存量版本）用 **openid query 参数** 调同一个后端 `api.yuanjingtech.com/graphql`。
GraphQL 入口一旦强制验 JWT，线上小程序全部 401，用户打开就是空白页。小程序发版要审核，
存量用户不会立刻更新，过渡期可能几周。**必须三阶段渐进迁移，全程不破坏线上。**

| 阶段 | 服务端行为 | 线上小程序 | skill | 时长 |
|---|---|---|---|---|
| **P1 兼容期** | header 有 JWT → 验签取 openid；无 header → 沿用 query openid（老路径） | 不受影响 | 用 JWT | 到小程序 token 版发布 + 存量用户基本更新 |
| **P2 观察期** | 双轨继续，记录 query openid 请求量/来源 | 不受影响 | 用 JWT | 观察 2-4 周，确认 query 请求趋近 0 |
| **P3 收紧期** | query openid 路径下线，只认 JWT | 已更新用户正常；未更新用户才失效 | 用 JWT | 长期 |

P1 的安全提升已经覆盖 skill（skill 是新的攻击面，优先堵住）；线上小程序的 openid 路径是存量债，P3 才能清。

### 服务端改动

1. **新增 `src/auth/auth.module.ts`**：JWT 签发 + 验证
2. **新增 `POST /auth/token` 端点**（REST，不在 GraphQL 内）：接收 openid + scope → 签发 JWT
3. **GraphQL 入口加可选 guard**：
   - 有 `Authorization: Bearer <JWT>` → 验证签名+过期+scope → 注入 openid 到 context
   - 无 header → 沿用 query 参数的 openid（老路径，P1/P2 保留，P3 删除）
4. **resolver 优先从 context 取 openid**，context 没有才回退到 query 参数
5. **P3 收紧**：删除回退分支，无 header 直接 401

### 上线顺序（不能乱）

1. 服务端先上 P1（双轨）→ 线上小程序零影响，验证 skill 用 JWT 能记账
2. 小程序改 token 版 → 提审发布
3. 观察 2-4 周 → query openid 请求量趋近 0
4. 服务端上 P3（只认 JWT）→ 清理存量债

### Skill 改动

1. **config 改为存 token**（`config/token.json`，不是 `identity.json`）
2. **api.js 所有请求加 `Authorization: Bearer <token>` header**
3. **首次配置**：用户在小程序复制 token → 贴给 agent → 写入 config
4. **token 过期时**：api.js 返回 `TOKEN_EXPIRED` + 引导用户重新获取

### 小程序改动

1. **me 页「复制给 agent 的 prompt」按钮**：生成 token（调 `/auth/token`）→ prompt 里带 token 而不是 openid
2. **新增「复制 token」按钮**：直接复制 JWT 给 agent

### 安全提升

| 问题 | 现状 | 改后 |
|---|---|---|
| 凭证泄露 | openid 永久有效 | token 7 天过期，可吊销 |
| 传输方式 | query 参数明文 | Authorization header |
| 作用域 | 无 | read_only / read_write |
| openid 暴露 | skill 持有 openid | skill 只持有 token，openid 不出服务端 |

### 非目标（本期不做）

- OAuth2 完整流程（太重，个人项目不需要）
- refresh token 机制（7 天过期足够，重新获取成本极低）
- 多端登录管理（单设备单 token 够用）
- RBAC 权限体系（scope 二分足够）

### 验收

1. 服务端 `npx tsc --noEmit --incremental false` 过
2. skill `node scripts/check.js` 过（token 版）
3. **线上兼容验证（P1 必测）**：无 header + openid query 参数的请求仍返回数据（线上小程序不受影响）
4. 端到端：小程序签 token → skill 用 token 记账 → 回查成功
5. 安全验证：P3 后拿 openid 直接调 GraphQL 返回 401；过期 token 返回 401
6. scope 验证：read_only token 调 mutation 被拒
