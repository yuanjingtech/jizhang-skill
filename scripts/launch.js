#!/usr/bin/env node
// scripts/launch.js —— 拉起记账小程序
//
// 桌面 agent 没有微信 runtime，"拉起小程序"的最终形态：
//   1. preview  —— 微信开发者工具 CLI 生成真机预览二维码（手机扫码直接进小程序）
//   2. open     —— 打开开发者工具模拟器
//   3. guide    —— 微信内搜索指引（兜底，什么工具都没有时）
//
// 用法：
//   node scripts/launch.js preview [--qr out.png]
//   node scripts/launch.js open
//   node scripts/launch.js guide

'use strict';

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const CLI = '/Applications/wechatwebdevtools.app/Contents/MacOS/cli';
const PROJECT = '/Volumes/StorageMacMini/liubinbin/Yuanjingtech/jizhang/jizhang-app-miniapp';
// 品牌小程序二维码（手机微信扫一扫直接进入远景记账，开发者工具登录态失效后的兜底）
const BRAND_QR = path.join(__dirname, 'assets', 'brand', 'jizhang-miniprogram-qr.jpg');

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 60000 }, (err, stdout, stderr) => {
      if (err && !stdout) return reject(err);
      resolve({ stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

async function preview({ qr }) {
  if (!fs.existsSync(CLI)) {
    return { mode: 'guide', reason: 'NO_CLI', message: '本机没装微信开发者工具。改用微信内搜索：打开微信 → 顶部搜索「远景记账」→ 进入小程序。' };
  }
  const out = qr || path.join(require('os').tmpdir(), 'jizhang-preview-qr.png');
  try {
    const r = await run(CLI, ['preview', '--project', PROJECT, '--qr-output', out]);
    const ok = fs.existsSync(out);
    return {
      mode: ok ? 'preview' : 'preview_failed',
      qrPath: ok ? out : null,
      cliStdout: (r.stdout || '').slice(-500),
      brandQr: fs.existsSync(BRAND_QR) ? BRAND_QR : null,
      message: ok
        ? '预览二维码已生成：' + out + '。手机微信扫一扫即可进入远景记账小程序（开发者工具登录态有效期内）。'
        + (fs.existsSync(BRAND_QR) ? ' 另附品牌二维码（兜底，长期有效）：' + BRAND_QR : '')
        : 'CLI preview 未产出二维码，把 cli 输出交给股东判断：' + (r.stdout || r.stderr || '').slice(-500),
    };
  } catch (e) {
    return { mode: 'preview_failed', message: 'preview 失败：' + e.message };
  }
}

async function open() {
  if (!fs.existsSync(CLI)) {
    return { mode: 'guide', reason: 'NO_CLI', message: '本机没装微信开发者工具。改用微信内搜索：打开微信 → 顶部搜索「远景记账」→ 进入小程序。' };
  }
  try {
    await run(CLI, ['open', '--project', PROJECT]);
    return { mode: 'open', message: '已请求微信开发者工具打开模拟器（项目：远景记账小程序）。若窗口没弹出来，看 Dock 里开发者工具图标。' };
  } catch (e) {
    return { mode: 'open_failed', message: 'open 失败：' + e.message };
  }
}

function guide() {
  return {
    mode: 'guide',
    message: '微信 → 顶部搜索「远景记账」→ 进入小程序。（桌面 agent 无法直接唤起微信小程序，此为最终兜底路径）',
  };
}

async function main() {
  const cmd = process.argv[2];
  let result;
  if (cmd === 'preview') {
    const args = process.argv.slice(3);
    const qrIdx = args.indexOf('--qr');
    result = await preview({ qr: qrIdx >= 0 ? args[qrIdx + 1] : undefined });
  } else if (cmd === 'open') {
    result = await open();
  } else if (cmd === 'guide') {
    result = guide();
  } else {
    result = { error: '用法: node scripts/launch.js <preview|open|guide>' };
  }
  console.log(JSON.stringify(result, null, 2));
}

main();
