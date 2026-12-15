#!/usr/bin/env node
// scripts/api.js —— 远景记账 skill 的 GraphQL 客户端
// 直连真实后端 https://api.yuanjingtech.com/graphql（x-override-host 路由到 jizhang2）
// 身份：config/token.json 的 JWT（Authorization header），服务端 middleware 用 JWT 的 openid 覆盖查询参数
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
const TOKEN_PATH = path.join(SKILL_ROOT, 'config', 'token.json');

// ---------- token ----------

function loadToken() {
  try {
    const obj = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf8'));
    return obj.token || '';
  } catch (e) {
    return '';
  }
}

// token 缺失时的统一错误
function tokenMissing() {
  return {
    error: 'TOKEN_REQUIRED',
    message: '还没有配置记账 token。请到小程序「我的」页点「复制给 agent 的 prompt」，把带 token 的 prompt 粘贴给 agent，由 agent 写入 config/token.json 后重试。',
  };
}

function hasToken() {
  return !!loadToken();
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

// 注意：openid/opneid 参数值不再重要——服务端 middleware 用 JWT 里的 openid 覆盖查询参数；
// 只有 Viewer.jizhangs 的参数拼写是 opneid（服务端 typo），其余是 openid
async function listJizhangs({ days = 7, type = '' } = {}) {
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  const query = `{
    viewer {
      dates(start: "${fmt(start)}", end: "${fmt(end)}") {
        date
        jizhangs(openid: "", unionid: "", type: "${q(type)}") {
          id time comment type typeText amount
        }
        jizhangSum(openid: "", type: "${q(type)}") { data }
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
  const query = `{
    viewer {
      equitySums(openid: "", unionid: "") { assetTotal debtTotal }
      equities(openid: "", unionid: "", first: 50) {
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
  const query = `{
    viewer {
      subscriptions(openid: "", unionid: "") {
        id title amount periodType periodTypeText status category
        startTime nextTime endTime monthlyAmount annualAmount
      }
      subscriptionSummary(openid: "", unionid: "") {
        monthlyTotal annualTotal count dueSoonCount dueSoonAmount
      }
    }
  }`;
  const data = await gql(query);
  return data.viewer;
}

async function points() {
  const query = `{
    viewer {
      pointsAccount(openid: "", unionid: "") {
        balance totalEarned totalSpent streak lastCheckInDate checkedInToday todayReward
      }
      pointsLedger(openid: "", unionid: "", first: 20) {
        id amount reason reasonText balanceAfter time
      }
    }
  }`;
  return gql(query).then((d) => d.viewer);
}

// ---------- 变更 ----------

async function record({ type, amount, comment, time }) {
  if (!hasToken()) return tokenMissing();
  const t = time || new Date().toISOString().slice(0, 10);
  // 实测契约：create 不收 type，服务端按金额正负推断（支出传负数）
  const signedAmount = type === 'expenditure' ? '-' + amount : amount;
  const query = `mutation {
    jizhang {
      create(openid: "", unionid: "",
        time: "${q(t)}", comment: "${q(comment)}", amount: "${q(signedAmount)}") {
        id time comment typeText amount
      }
    }
  }`;
  const data = await gql(query);
  return data.jizhang.create;
}

async function smart(text) {
  if (!hasToken()) return tokenMissing();
  const query = `mutation {
    jizhang {
      smart(openid: "", unionid: "", comment: "${q(text)}")
    }
  }`;
  const data = await gql(query);
  return data.jizhang.smart;
}

async function checkin() {
  if (!hasToken()) return tokenMissing();
  const query = `mutation { points { checkIn(openid: "", unionid: "") } }`;
  const data = await gql(query);
  return data.points.checkIn;
}

async function draw(count) {
  if (!hasToken()) return tokenMissing();
  const query = `mutation { points { draw(openid: "", unionid: "", count: ${count || 1}) } }`;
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
