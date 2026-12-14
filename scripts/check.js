#!/usr/bin/env node
// scripts/check.js —— jizhang-skill 自检
// 检查项：① 脚本语法 ② GraphQL 契约（opneid/openid 拼写）③ 后端连通性 ④ identity 配置

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

function ok(name) { pass++; console.log(`✓ ${name}`); }
function bad(name, detail) { fail++; console.log(`✗ ${name}${detail ? ' — ' + detail : ''}`); }

async function checkSyntax() {
  for (const f of ['api.js', 'launch.js', 'check.js']) {
    const p = path.join(__dirname, f);
    try {
      execFileSync('node', ['--check', p], { stdio: 'pipe' });
      ok(`语法 ${f}`);
    } catch (e) {
      bad(`语法 ${f}`, e.stderr ? e.stderr.toString().split('\n')[0] : e.message);
    }
  }
}

async function checkContract() {
  // 拼写契约（实测）：Viewer.jizhangs=opneid（typo），dates 内 jizhangs/jizhangSum=openid
  const api = fs.readFileSync(path.join(__dirname, 'api.js'), 'utf8');
  if (api.includes('jizhangs(openid:') && api.includes('jizhangSum(openid:')) ok('契约 dates 内 jizhangs/jizhangSum 用 openid');
  else bad('契约 dates 内用 openid', 'api.js 拼写不对');
  if (!api.includes('opneid: "${')) ok('契约 未误用 opneid 进查询串');
  else bad('契约 未误用 opneid', 'api.js 查询串里出现 opneid');
  if (api.includes('equitySums(openid:')) ok('契约 equities/equitySums 用 openid');
  else bad('契约 equities/equitySums 用 openid');
}

async function checkBackend() {
  const HOST = 'https://api.yuanjingtech.com/graphql';
  try {
    const res = await fetch(HOST, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-override-host': 'jizhang2.yuanjingtech.com' },
      body: JSON.stringify({ query: '{ viewer { dates(start: "2026-12-01", end: "2026-12-14") { date } } }' }),
    });
    const body = await res.json();
    if (body.data && Array.isArray(body.data.viewer.dates)) ok('后端连通（dates 查询返回 ' + body.data.viewer.dates.length + ' 天）');
    else bad('后端连通', JSON.stringify(body).slice(0, 120));
  } catch (e) {
    bad('后端连通', e.message);
  }
}

function checkIdentity() {
  const p = path.join(ROOT, 'config', 'identity.json');
  if (!fs.existsSync(p)) {
    console.log('○ identity 未配置（首次使用前需要：小程序「我的」页复制 openid 写入）');
    return;
  }
  try {
    const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (obj.openid) ok('identity 已配置（openid ' + obj.openid.slice(0, 6) + '…）');
    else console.log('○ identity 已存在但 openid 为空（首次使用前需要：小程序「我的」页复制 openid 写入）');
  } catch (e) {
    bad('identity JSON 合法', e.message);
  }
}

async function main() {
  await checkSyntax();
  await checkContract();
  await checkBackend();
  checkIdentity();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main();
