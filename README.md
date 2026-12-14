# jizhang-skill —— 远景记账 agent skill

让用户在 agent 对话里直接记账/查账（调服务端 GraphQL），或拉起记账小程序。

- `SKILL.md` — skill 定义（触发词、操作、铁律），agent 读这个
- `scripts/api.js` — GraphQL 客户端（record/list/summary/subscriptions/smart/points/checkin/draw/raw）
- `scripts/launch.js` — 拉起小程序（开发者工具预览码 / 模拟器 / 微信搜索指引）
- `scripts/check.js` — 自检（语法/契约/连通性/identity）
- `config/identity.json` — openid 身份配置（首次使用前需要）
- `references/api.md` — 接口契约速查

## 首次配置（一次性）

1. 小程序发版含「我的 → 复制我的 openid」入口（me 页已加）
2. 股东在微信里打开小程序 → 我的 → 复制我的 openid → 粘贴给 agent
3. agent 写入 `config/identity.json`，之后所有操作可用

## 验证

```bash
node scripts/check.js          # 6 项自检
node scripts/api.js summary    # identity 配置后应返回资产/负债合计
```
