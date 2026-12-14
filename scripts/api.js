#!/usr/bin/env node
// scripts/api.js —— 远景记账 skill 的 GraphQL 客户端
// 直连真实后端 https://api.yuanjingtech.com/graphql（x-override-host 路由到 jizhang2）
// 身份：优先 config/token.json 的 JWT（Authorization header），回退 config/identity.json 的 openid（P1 兼容）
//
// 用法：
//   node scripts/api.js record   --type expenditure --amount 35 --comment 午饭
//   node scripts/api.js list     --days 7 [--type expenditure]
//   node scripts/api.js summary
//   node scripts/api.js equities --type assets
//   node scripts/api.js subscriptions
//   node scripts/api.js smart --text "星巴克32元"
//   node scripts/api.js points
//   node scripts/api.js checkin
//   node scripts/api.js draw --count 1
//   node scripts/api.js raw --query '{ viewer { dates { date } } }'   # 逃生舱：裸 GraphQL

'use strict';

const fs = require('fs');
const path = require('path');

const HOST = 'https://api.yuanjingtech.com/graphql';
const HEADERS = {
  'content-type': 'application/json',
  'x-override-host': 'jizhang2.yuanjingtech.com',
};

const SKILL_ROOT = path.resolve(__dirname, '..');
const IDENTITY_PATH = path.join(SKILL_ROOT, 'config', 'identity.json');
const TOKEN_PATH = path.join(SKILL_ROOT, 'config', 'token.json');

// ---------- identity ----------

// P1 兼容：优先 JWT token，回退 openid
function loadToken() {
  try {
    const obj = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    return obj.token || '';
  } catch (e) {
    return '';
  }
}

function loadIdentity() {
  try {
    const raw = fs.readFileSync(IDENTITY_PATH, 'utf8');
    const obj = JSON.parse(raw);
    return { openid: obj.openid || '', unionid: obj.unionid || '' };
  } catch (e) {
    return { openid: '', unionid: '' };
  }
}

function identityMissing() {
  if (loadToken()) return null;
  const id = loadIdentity();
  if (id.openid || id.unionid) return null;
  return {
    error: 'IDENTITY_REQUIRED',
    message: '还没有配置记账身份。请到小程序「我的」页点「复制我的 openid」按钮，把 openid 粘贴给 agent，由 agent 写入 config/identity.json 后重试。',
  };
}

// 所有 mutation 的身份检查统一走这里
function hasIdentity() {
  return !!(loadToken() || loadIdentity().openid || loadIdentity().unionid);
}

// ---------- GraphQL 传输 ----------

async function gql(query) {
  const token = loadToken();
  const headers = Object.assign({}, HEADERS);
  if (token) headers['authorization'] = 'Bearer ' + token;
  const res = await fetch(HOST, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query }),
  });
  const body = await res.json().catch(() => ({}));
  // token 过期/无效 → 明确提示（P1：服务端已部署 JWT 验证后才会触发）
  if (res.status === 401) {
    const err = new Error('TOKEN_EXPIRED: 记账 token 无效或已过期，请到小程序重新复制 token 给 agent');
    err.code = 'TOKEN_EXPIRED';
    throw err;
  }
  if (body.errors && body.errors.length) {
    const first = body.errors[0] || {};
    const err = new Error(first.message || 'GraphQL 错误');
    err.code = first.extensions && first.extensions.code;
    throw err;
  }
  return body.data;
}

// 转义 GraphQL 字符串参数（防注入/防引号破坏查询）
function q(s) {
  return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

// ---------- 查询 ----------

// 注意：只有 Viewer.jizhangs 的参数拼写是 opneid（服务端 typo）；
// dates 里的 jizhangs 是 openid（两处不一致，已实测）
async function listJizhangs({ days = 7, type = '' } = {}) {
  const id = loadIdentity();
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const query = `{
    viewer {
      dates(start: "${fmt(start)}", end: "${fmt(end)}") {
        date
        jizhangs(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}", type: "${q(type)}") {
          id time comment type typeText amount
        }
        jizhangSum(openid: "${q(id.openid)}", type: "${q(type)}") { data }
      }
    }
  }`;
  const data = await gql(query);
  return data.viewer.dates.map((day) => ({
    date: day.date,
    items: (day.jizhangs || []).map((it) => ({
      time: it.time, comment: it.comment, type: it.type,
      typeText: it.typeText, amount: it.amount,
    })),
    sum: day.jizhangSum ? day.jizhangSum.data : null,
  }));
}

async function summary() {
  const id = loadIdentity();
  const query = `{
    viewer {
      equitySums(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}") { assetTotal debtTotal }
      equities(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}", first: 50) {
        id type typeText amount comment
      }
    }
  }`;
  const data = await gql(query);
  const v = data.viewer;
  return {
    assetTotal: v.equitySums.assetTotal,
    debtTotal: v.equitySums.debtTotal,
    net: Number((v.equitySums.assetTotal || 0) - (v.equitySums.debtTotal || 0)).toFixed(2),
    equities: v.equities || [],
  };
}

async function subscriptions() {
  const id = loadIdentity();
  const query = `{
    viewer {
      subscriptions(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}") {
        id title amount periodType periodTypeText status category
        startTime nextTime endTime monthlyAmount annualAmount
      }
      subscriptionSummary(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}") {
        monthlyTotal annualTotal count dueSoonCount dueSoonAmount
      }
    }
  }`;
  const data = await gql(query);
  return data.viewer;
}

async function points() {
  const id = loadIdentity();
  const query = `{
    viewer {
      pointsAccount(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}") {
        balance totalEarned totalSpent streak lastCheckInDate checkedInToday todayReward
      }
      pointsLedger(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}", first: 20) {
        id amount reason reasonText balanceAfter time
      }
    }
  }`;
  return gql(query).then((d) => d.viewer);
}

// ---------- 变更 ----------

async function record({ type, amount, comment, time }) {
  const id = loadIdentity();
  if (!hasIdentity()) return identityMissing();
  const t = time || new Date().toISOString().slice(0, 10);
  // 实测契约：create 不收 type，服务端按金额正负推断（支出传负数）
  const signedAmount = type === 'expenditure' ? '-' + amount : amount;
  const query = `mutation {
    jizhang {
      create(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}",
        time: "${q(t)}", comment: "${q(comment)}", amount: "${q(signedAmount)}") {
        id time comment typeText amount
      }
    }
  }`;
  const data = await gql(query);
  return data.jizhang.create;
}

async function smart(text) {
  const id = loadIdentity();
  if (!hasIdentity()) return identityMissing();
  const query = `mutation {
    jizhang {
      smart(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}", comment: "${q(text)}")
    }
  }`;
  const data = await gql(query);
  return data.jizhang.smart;
}

async function checkin() {
  const id = loadIdentity();
  if (!hasIdentity()) return identityMissing();
  const query = `mutation { points { checkIn(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}") } }`;
  const data = await gql(query);
  return data.points.checkIn;
}

async function draw(count) {
  const id = loadIdentity();
  if (!hasIdentity()) return identityMissing();
  const query = `mutation { points { draw(openid: "${q(id.openid)}", unionid: "${q(id.unionid)}", count: ${count || 1}) } }`;
  const data = await gql(query);
  return data.points.draw;
}

// ---------- CLI ----------

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

const COMMANDS = {
  record: ({ type, amount, comment, time }) => record({ type, amount, comment, time }),
  list: ({ days, type }) => listJizhangs({ days: Number(days) || 7, type: type || '' }),
  summary,
  equities: ({ type }) => summary().then((s) => ({ type: type || 'all', items: s.equities })),
  subscriptions,
  smart: ({ text }) => smart(text),
  points,
  checkin,
  draw: ({ count }) => draw(Number(count) || 1),
  raw: ({ query }) => gql(query),
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (!cmd || !(cmd in COMMANDS)) {
    console.error('用法: node scripts/api.js <record|list|summary|equities|subscriptions|smart|points|checkin|draw|raw> [--flags]');
    process.exit(1);
  }
  try {
    const result = await COMMANDS[cmd](args);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ error: err.message, code: err.code || null }));
    process.exit(1);
  }
}

main();
