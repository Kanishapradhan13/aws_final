'use strict';
/**
 * Images made from measurements. Reads only.
 *   node docs/screenshots/tools/metrics.js widgets   CloudWatch images (needs AWS sign-in)
 *   node docs/screenshots/tools/metrics.js charts    load test charts from the saved results
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..');
const EVIDENCE = path.join(__dirname, '../../evidence');
const aws = (...args) => execFileSync('aws', [...args, '--region', 'us-east-1'], { encoding: 'utf8', maxBuffer: 50e6 });

// ---------- CloudWatch ----------
function image(file, widget) {
  const body = {
    width: 1200, height: 420, theme: 'dark', timezone: '+0600', view: 'timeSeries', stacked: false, ...widget,
  };
  const b64 = aws('cloudwatch', 'get-metric-widget-image', '--metric-widget', JSON.stringify(body),
    '--query', 'MetricWidgetImage', '--output', 'text');
  fs.writeFileSync(path.join(OUT, file), Buffer.from(b64.trim(), 'base64'));
  console.log(`saved ${file}`);
}

function widgets() {
  const dashboard = JSON.parse(aws('cloudwatch', 'get-dashboard', '--dashboard-name', 'cafe-dashboard',
    '--query', 'DashboardBody', '--output', 'text'));
  const names = ['40-dashboard-api-requests-errors', '41-dashboard-api-latency', '42-dashboard-ecs-cpu',
    '43-dashboard-healthy-tasks', '44-dashboard-notification-queue', '45-dashboard-lambda'];
  const metric = dashboard.widgets.filter((w) => w.type === 'metric');
  if (metric.length !== names.length) throw new Error(`expected ${names.length} metric widgets, got ${metric.length}`);
  metric.forEach((w, i) => {
    const p = w.properties;
    image(`${names[i]}.png`, {
      title: `${p.title} (current deployment)`, metrics: p.metrics, stat: p.stat, period: p.period,
      annotations: p.annotations, start: '-PT8H', end: 'P0D',
    });
  });

  // The 500 user run, on the deployment that existed then (its ids differ).
  const api = '9w075oc5v3';
  const alb = 'app/cafe-alb/88b7b1ea90a75a81';
  const when = { start: '2026-11-28T22:30:00Z', end: '2026-11-28T23:20:00Z', period: 60 };
  image('70-load-run-api-latency.png', {
    ...when, title: 'Scaling run: API Gateway latency (ms)',
    metrics: [['AWS/ApiGateway', 'Latency', 'ApiId', api, { stat: 'p50', label: 'p50' }], ['...', { stat: 'p95', label: 'p95' }]],
    annotations: { horizontal: [{ label: 'target 500 ms', value: 500 }] },
  });
  image('71-load-run-requests-errors.png', {
    ...when, title: 'Scaling run: requests and 5xx per minute', stat: 'Sum',
    metrics: [['AWS/ApiGateway', 'Count', 'ApiId', api, { label: 'requests' }], ['.', '5xx', '.', '.', { label: '5xx (right axis)', yAxis: 'right' }]],
  });
  image('72-load-run-ecs-cpu.png', {
    ...when, title: 'Scaling run: ECS CPU % (target 50)', stat: 'Average',
    metrics: [['AWS/ECS', 'CPUUtilization', 'ClusterName', 'cafe-cluster', 'ServiceName', 'cafe-menu-service'], ['...', 'cafe-order-service']],
    annotations: { horizontal: [{ label: 'target', value: 50 }] },
  });
  image('73-load-run-healthy-tasks.png', {
    ...when, title: 'Scaling run: healthy tasks', stat: 'Maximum',
    metrics: [['AWS/ApplicationELB', 'HealthyHostCount', 'TargetGroup', 'targetgroup/cafe-menu-tg/336d3fd4932a797f', 'LoadBalancer', alb, { label: 'menu' }],
      ['...', 'targetgroup/cafe-order-tg/c70a96726093fe87', '.', '.', { label: 'order' }]],
  });
}

// ---------- Charts from the saved load test results ----------
const BLUE = '#257de0';
const ORANGE = '#f47230';
const INK = '#191919';
const MUTED = '#666666';

const read = (name) => {
  const dir = fs.readdirSync(EVIDENCE).filter((d) => d.startsWith('phase-d'));
  for (const d of dir) {
    const f = fs.readdirSync(path.join(EVIDENCE, d)).find((x) => x.endsWith(`-${name}`));
    if (f) return fs.readFileSync(path.join(EVIDENCE, d, f), 'utf8');
  }
  throw new Error(`no evidence file ${name}`);
};
const t = (x, y, s, { size = 13, fill = INK, weight = 400, anchor = 'middle' } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${s}</text>`;
const num = (v) => Math.round(v).toLocaleString('en-US');
/** A bar with a rounded top, anchored to the baseline. */
const bar = (x, base, w, h, fill) => {
  const r = Math.min(4, h, w / 2);
  return `<path d="M${x},${base} v${-(h - r)} q0,${-r} ${r},${-r} h${w - 2 * r} q${r},0 ${r},${r} v${h - r} z" fill="${fill}"/>`;
};
const legend = (x, y, items) => items.map(([label, colour], i) =>
  `<rect x="${x + i * 230}" y="${y - 11}" width="12" height="12" rx="3" fill="${colour}"/>${t(x + i * 230 + 18, y, label, { anchor: 'start' })}`).join('');

/** One panel of grouped bars with a value on each bar. */
function grouped({ x, y, w, h, title, groups, series, max, limit }) {
  const base = y + h;
  const scale = (v) => (v / max) * h;
  const slot = w / groups.length;
  let out = t(x, y - 22, title, { size: 15, weight: 700, anchor: 'start' });
  out += `<line x1="${x}" y1="${base}" x2="${x + w}" y2="${base}" stroke="#bbbbbb"/>`;
  if (limit) {
    out += `<line x1="${x}" y1="${base - scale(limit.value)}" x2="${x + w}" y2="${base - scale(limit.value)}" stroke="#888888" stroke-dasharray="6 4"/>`;
    out += t(x + w, base - scale(limit.value) - 6, limit.label, { size: 12, fill: MUTED, anchor: 'end' });
  }
  groups.forEach((g, i) => {
    const bw = Math.min(54, (slot - 30) / series.length);
    const left = x + i * slot + (slot - (bw * series.length + 2 * (series.length - 1))) / 2;
    series.forEach((s, j) => {
      const v = s.values[i];
      const bx = left + j * (bw + 2);
      out += bar(bx, base, bw, Math.max(scale(v), v ? 2 : 0), s.colour);
      out += t(bx + bw / 2, base - scale(v) - 7, num(v), { size: 12 });
    });
    out += t(x + i * slot + slot / 2, base + 19, g);
  });
  return out;
}

/** One panel with lines over time, one y axis. */
function lines({ x, y, w, h, title, xs, series, max, limit, step }) {
  const base = y + h;
  const px = (v) => x + (v / xs[xs.length - 1]) * w;
  const py = (v) => base - (v / max) * h;
  let out = t(x, y - 14, title, { size: 15, weight: 700, anchor: 'start' });
  for (let i = 0; i <= 4; i += 1) {
    const v = (max / 4) * i;
    out += `<line x1="${x}" y1="${py(v)}" x2="${x + w}" y2="${py(v)}" stroke="#e6e6e6"/>${t(x - 8, py(v) + 4, num(v), { size: 12, fill: MUTED, anchor: 'end' })}`;
  }
  if (limit) out += `<line x1="${x}" y1="${py(limit.value)}" x2="${x + w}" y2="${py(limit.value)}" stroke="#888888" stroke-dasharray="6 4"/>${t(x + w, py(limit.value) - 6, limit.label, { size: 12, fill: MUTED, anchor: 'end' })}`;
  for (const s of series) {
    const pts = [];
    s.points.forEach(([at, v], i) => {
      if (step && i) pts.push(`${px(at)},${py(s.points[i - 1][1])}`);
      pts.push(`${px(at)},${py(v)}`);
    });
    out += `<polyline points="${pts.join(' ')}" fill="none" stroke="${s.colour}" stroke-width="2"/>`;
  }
  return out;
}

const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="Helvetica, Arial, sans-serif"><rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;

async function charts() {
  const runs = ['load-realistic', 'load-stress', 'load-scale'];
  const raw = runs.map((r) => JSON.parse(read(`${r}-raw.json`)).summary);
  // Server side p95, read from the saved measurements so the numbers cannot drift.
  const server = runs.map((r) => Number(/API Gateway Latency ms\s*: p50 [\d.]+\s+p95 ([\d.]+)/.exec(read(`${r}-server-metrics.txt`))[1]));
  const names = ['100 users, realistic', '200 users, stress', '500 users, scaling'];

  const summary = svg(1400, 560,
    t(30, 36, 'Load tests: latency and errors as measured', { size: 21, weight: 700, anchor: 'start' })
    + legend(30, 66, [['measured by the client (Bhutan)', BLUE], ['measured at API Gateway', ORANGE]])
    + grouped({ x: 40, y: 130, w: 640, h: 330, title: '95th percentile latency (ms), dashed: 500 ms target', groups: names, max: 2600,
      limit: { value: 500, label: '' },
      series: [{ colour: BLUE, values: raw.map((s) => s.all.p95) }, { colour: ORANGE, values: server }] })
    + grouped({ x: 740, y: 130, w: 280, h: 330, title: 'Requests', groups: ['100', '200', '500'], max: 320000,
      series: [{ colour: BLUE, values: raw.map((s) => s.all.requests) }] })
    + grouped({ x: 1080, y: 130, w: 280, h: 330, title: 'Client errors (5xx + network)', groups: ['100', '200', '500'], max: 2800,
      series: [{ colour: BLUE, values: raw.map((s) => s.all.server5xx + s.all.network + s.all.other4xx) }] })
    + t(30, 530, 'Run lengths 5, 12 and 14 minutes. Runs 2 and 3 used a raised API throttle. Source: docs/evidence/phase-d1/.', { fill: MUTED, anchor: 'start' }));

  const scaling = JSON.parse(read('load-scale-raw.json'));
  const every = scaling.summary.every30s;
  const xs = every.map((e) => e.from + 30);
  const started = Date.parse(scaling.summary.started);
  const tasks = (key) => [[0, 1], ...scaling.timeline.map((p) => [Math.max(0, (Date.parse(p.at) - started) / 1000), p[key].running])]
    .filter(([at]) => at <= xs[xs.length - 1]).concat([[xs[xs.length - 1], scaling.timeline.at(-1)[key].running]]);
  const area = { x: 80, w: 1280, h: 170 };
  const axis = Array.from({ length: Math.floor(xs.at(-1) / 120) + 1 }, (_, i) => i * 2)
    .map((minute) => t(80 + (minute * 60 / xs.at(-1)) * 1280, 862, `${minute} min`, { size: 12, fill: MUTED })).join('');
  const overTime = svg(1400, 900,
    t(30, 36, 'Scaling run over time (500 browsing users)', { size: 21, weight: 700, anchor: 'start' })
    + lines({ ...area, y: 90, title: 'Requests per second', xs, max: 480, series: [{ colour: BLUE, points: every.map((e, i) => [xs[i], e.perSecond]) }] })
    + lines({ ...area, y: 360, title: 'Client p95 latency (ms)', xs, max: 6000, limit: { value: 500, label: 'target 500 ms' }, series: [{ colour: BLUE, points: every.map((e, i) => [xs[i], e.p95]) }] })
    + lines({ ...area, y: 650, title: 'Running tasks', xs, max: 4, step: true, series: [{ colour: BLUE, points: tasks('menu') }, { colour: ORANGE, points: tasks('order') }] })
    + legend(300, 636, [['menu-service', BLUE], ['order-service', ORANGE]]) + axis);

  const rows = read('load-502-before-and-after.txt').split('\n').filter((l) => /^(before|after):/.test(l))
    .map((l) => { const [, label, requests, bad] = /^(.*?)\s{2,}(\d+)\s+(\d+)/.exec(l); return { label, requests: Number(requests), bad: Number(bad) }; });
  const labels = ['before, 3 min', 'before, 4 min', 'before, 15 min', 'after, 3 min'];
  const fixed = svg(1200, 520,
    t(30, 36, 'Load balancer 502 errors before and after the keep-alive fix', { size: 21, weight: 700, anchor: 'start' })
    + grouped({ x: 40, y: 110, w: 540, h: 300, title: '502 responses', groups: labels, max: 115,
      series: [{ colour: BLUE, values: rows.map((r) => r.bad) }] })
    + grouped({ x: 630, y: 110, w: 540, h: 300, title: 'Requests in the same window', groups: labels, max: 330000,
      series: [{ colour: BLUE, values: rows.map((r) => r.requests) }] })
    + t(30, 490, 'Before: 500 users. After: 300 users. Menu CPU peaked at 98% in both. Source: docs/evidence/phase-d2a/.', { fill: MUTED, anchor: 'start' }));

  const browser = await chromium.launch();
  for (const [file, body] of [['46-load-test-summary', summary], ['47-load-scaling-over-time', overTime], ['48-load-502-before-after', fixed]]) {
    const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(body);
    const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1.5 });
    await page.setContent(`<body style="margin:0">${body}</body>`);
    await page.screenshot({ path: path.join(OUT, `${file}.png`) });
    await page.close();
    console.log(`saved ${file}.png`);
  }
  console.log(JSON.stringify({ clientP95: raw.map((s) => s.all.p95), serverP95: server.map(Math.round), rows }));
  await browser.close();
}

const command = process.argv[2];
if (command === 'widgets') widgets();
else if (command === 'charts') charts();
else console.log('usage: metrics.js widgets | charts');
