#!/usr/bin/env node
// scripts/chart.js —— 记账数据图表（零依赖 SVG，输出可直接嵌 widget 的 HTML 片段）
//
// 用法：
//   node scripts/chart.js bar  --data '{"labels":["12-01","12-02"],"values":[35,20],"title":"每日支出","unit":"元"}'
//   node scripts/chart.js donut --data '{"labels":["餐饮","交通"],"values":[120,80],"title":"分类占比"}'
//   node scripts/chart.js line --data '{"labels":["12-01","12-02"],"values":[35,20],"title":"支出趋势"}'
//   node scripts/chart.js from-json --file result.json --type bar   # 从 api.js 的 JSON 结果画
//
// 输出：一段自包含 HTML（<svg> 内联），agent 把它放进 widgetRenderer 的 html 参数即可。

'use strict';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 配色：中国色系（与股东偏好一致）
const PALETTE = ['#E43F2D', '#E6B422', '#789262', '#425066', '#F0CE85', '#7EC5D0', '#9D5C7A', '#5B8C5A'];

function barChart(d) {
  const w = 480, h = 260, pad = { l: 40, r: 16, t: 30, b: 34 };
  const labels = d.labels || [];
  const values = d.values || [];
  if (!labels.length) return htmlEmpty(d.title || '无数据');
  const max = Math.max(...values, 1);
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const bw = Math.max(4, Math.min(56, (iw / labels.length) - 8));
  let bars = '';
  labels.forEach((lb, i) => {
    const v = values[i] || 0;
    const bh = Math.max(2, (v / max) * ih);
    const x = pad.l + (i + 0.5) * (iw / labels.length) - bw / 2;
    const y = pad.t + ih - bh;
    bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${PALETTE[i % PALETTE.length]}" opacity="0.9"/>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="10" fill="#666">${esc(v)}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(h - pad.b + 16).toFixed(1)}" text-anchor="middle" font-size="10" fill="#999">${esc(lb)}</text>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:${w}px">
    <text x="${pad.l}" y="18" font-size="13" font-weight="600" fill="#333">${esc(d.title || '')}</text>
    ${bars}
    <line x1="${pad.l}" y1="${pad.t + ih}" x2="${w - pad.r}" y2="${pad.t + ih}" stroke="#e5e5e5"/>
  </svg>`;
}

function donutChart(d) {
  const w = 320, h = 240, cx = 110, cy = 120, r = 78, sw = 26;
  const labels = d.labels || [];
  const values = d.values || [];
  const total = values.reduce((a, b) => a + (b || 0), 0);
  if (!total) return htmlEmpty(d.title || '无数据');
  let angle = -Math.PI / 2;
  let paths = '';
  let legend = '';
  labels.forEach((lb, i) => {
    const v = values[i] || 0;
    if (!v) return;
    const frac = v / total;
    const a2 = angle + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
    const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
    paths += `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${PALETTE[i % PALETTE.length]}" opacity="0.92"/>`;
    angle = a2;
    legend += `<g transform="translate(210,${30 + i * 22})">
      <rect width="10" height="10" rx="2" fill="${PALETTE[i % PALETTE.length]}"/>
      <text x="16" y="9" font-size="12" fill="#555">${esc(lb)} ${esc(v)}</text>
    </g>`;
  });
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:${w}px">
    <text x="12" y="18" font-size="13" font-weight="600" fill="#333">${esc(d.title || '')}</text>
    ${paths}
    <circle cx="${cx}" cy="${cy}" r="${(r - sw / 2).toFixed(0)}" fill="#fff"/>
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="#333">${total}</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="#999">总计</text>
    ${legend}
  </svg>`;
}

function lineChart(d) {
  const w = 480, h = 260, pad = { l: 40, r: 16, t: 30, b: 34 };
  const labels = d.labels || [];
  const values = d.values || [];
  if (labels.length < 2) return htmlEmpty(d.title || '数据点不足');
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const pts = values.map((v, i) => {
    const x = pad.l + (i / (labels.length - 1)) * iw;
    const y = pad.t + ih - ((v - min) / Math.max(1, max - min)) * ih;
    return [x, y];
  });
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = path + `L ${pts[pts.length - 1][0].toFixed(1)} ${pad.t + ih} L ${pts[0][0].toFixed(1)} ${pad.t + ih} Z`;
  let dots = pts.map((p, i) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" fill="#425066"/>
    <text x="${p[0].toFixed(1)}" y="${(p[1] - 8).toFixed(1)}" text-anchor="middle" font-size="10" fill="#666">${esc(values[i] || 0)}</text>
    <text x="${p[0].toFixed(1)}" y="${(h - pad.b + 16).toFixed(1)}" text-anchor="middle" font-size="10" fill="#999">${esc(labels[i])}</text>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:${w}px">
    <text x="${pad.l}" y="18" font-size="13" font-weight="600" fill="#333">${esc(d.title || '')}</text>
    <path d="${area}" fill="#425066" opacity="0.08"/>
    <path d="${path}" fill="none" stroke="#425066" stroke-width="2.5" stroke-linejoin="round"/>
    ${dots}
    <line x1="${pad.l}" y1="${pad.t + ih}" x2="${w - pad.r}" y2="${pad.t + ih}" stroke="#e5e5e5"/>
  </svg>`;
}

function htmlEmpty(title) {
  return `<div style="padding:40px 0;text-align:center;color:#999;font-size:13px">${esc(title)}</div>`;
}

function htmlWrap(svg) {
  return `<div style="background:var(--card,#fff);border-radius:12px;padding:8px;border:1px solid var(--border,#eee)">\n${svg}\n</div>`;
}

// ---- CLI ----

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const type = args._[0] || 'bar';
  let data;
  if (args.file) {
    const fs = await import('node:fs/promises');
    data = JSON.parse(await fs.readFile(args.file, 'utf8'));
  } else if (args.data) {
    data = JSON.parse(args.data);
  } else {
    console.error('用法: node scripts/chart.js <bar|donut|line> [--data JSON | --file file.json]');
    process.exit(1);
  }
  const svg = type === 'donut' ? donutChart(data)
    : type === 'line' ? lineChart(data)
    : type === 'bar' ? barChart(data)
    : (console.error('未知图表类型: ' + type + '（支持 bar/donut/line）'), process.exit(1));
  console.log(htmlWrap(svg));
}

main();
