'use strict';
/**
 * Draws the two architecture diagrams (original plan and as built) as SVG, then
 * saves PNG copies with the browser. Local only: nothing here uses AWS.
 *   node docs/screenshots/tools/diagrams.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..');
const W = 1700;
const H = 1290;
const INK = '#191919';
const MUTED = '#5c5c5c';
const CHANGE = '#c2410c';
const FILL = { plain: '#ffffff', changed: '#fff3ea', missing: '#f4f4f4' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (x, y, s, { size = 14, weight = 400, fill = INK, anchor = 'middle' } = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;

function draw(asBuilt) {
  const out = [];
  const add = (s) => out.push(s);

  /** A box with a title and up to three lines. `mark` is a difference number. */
  function box(x, y, w, h, title, lines = [], mark, kind) {
    const style = kind || (mark ? 'changed' : 'plain');
    const stroke = style === 'changed' ? CHANGE : style === 'missing' ? '#8a8a8a' : '#44546a';
    add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${FILL[style]}" stroke="${stroke}" stroke-width="${style === 'plain' ? 1.4 : 2.4}"${style === 'missing' ? ' stroke-dasharray="7 5"' : ''}/>`);
    const top = y + h / 2 - (lines.length * 17) / 2 + 5;
    add(text(x + w / 2, top, title, { size: 15, weight: 700, fill: style === 'missing' ? MUTED : INK }));
    lines.forEach((l, i) => add(text(x + w / 2, top + 18 + i * 17, l, { size: 12.5, fill: MUTED })));
    if (mark) {
      for (const [i, n] of [mark].flat().entries()) {
        const cx = x + w - 4 - i * 26;
        add(`<circle cx="${cx}" cy="${y + 2}" r="12" fill="${CHANGE}"/>`);
        add(text(cx, y + 6.5, n, { size: 12.5, weight: 700, fill: '#ffffff' }));
      }
    }
  }
  const zone = (x, y, w, h, label, dash = '') => {
    add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="none" stroke="#9aa7b8" stroke-width="1.3" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`);
    add(text(x + 12, y + 20, label, { size: 13, weight: 700, fill: '#44546a', anchor: 'start' }));
  };
  /** An arrow along the given points, with an optional label at [x, y]. */
  const arrow = (points, label, at) => {
    add(`<polyline points="${points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#44546a" stroke-width="1.6" marker-end="url(#head)"/>`);
    if (label) {
      const [x, y] = at;
      add(`<rect x="${x - label.length * 3.3 - 3}" y="${y - 12}" width="${label.length * 6.6 + 6}" height="16" fill="#ffffff"/>`);
      add(text(x, y, label, { size: 12, fill: MUTED }));
    }
  };
  const m = (n) => (asBuilt ? n : undefined);
  const p = (n) => (asBuilt ? n : undefined);
  const name = (built, planned) => (asBuilt ? built : planned);

  add(text(30, 40, asBuilt ? 'Cafe ordering system: as built (us-east-1)' : 'Cafe ordering system: original plan (us-east-1)',
    { size: 26, weight: 700, anchor: 'start' }));
  add(text(30, 65, asBuilt
    ? 'All names start cafe-, tag Project=cafe. Orange boxes with numbers differ from the plan (see the key).'
    : 'From CLAUDE.md and the first PLAN.md. What changed afterwards is shown on the as-built diagram.',
    { size: 14, fill: MUTED, anchor: 'start' }));

  // Users and the edge.
  box(30, 140, 170, 70, 'Student browser', ['plain HTML, JS']);
  box(30, 260, 170, 70, 'Staff browser', ['live board']);
  box(270, 190, 180, 90, 'CloudFront', asBuilt ? ['site + /api/*', 'security headers'] : ['site + /api/*'], m(1));
  box(270, 90, 180, 62, name('S3 cafe-site', 'S3 site'), ['private, OAC']);
  box(510, 190, 190, 90, 'HTTP API', asBuilt ? ['Cognito JWT', 'throttle 50 / 100'] : ['Cognito JWT, throttle']);
  box(510, 90, 190, 62, name('Cognito cafe-users', 'Cognito'), asBuilt ? ['rub.edu.bt sign-up'] : ['cst.edu.bt sign-up'], m(2));

  // VPC.
  zone(740, 90, 640, 330, asBuilt ? 'VPC cafe-vpc 10.0.0.0/16 (no NAT Gateway)' : 'VPC (no NAT Gateway)');
  box(760, 195, 120, 80, 'VPC Link', ['to ALB :80']);
  box(915, 195, 130, 80, name('cafe-alb', 'ALB'), asBuilt ? ['internal', 'idle 60 s'] : ['internal'], m(3));
  zone(1070, 118, 295, 138, 'Public subnet, AZ a', '5 4');
  zone(1070, 268, 295, 138, 'Public subnet, AZ b', '5 4');
  box(1090, 150, 255, 88, 'menu-service', asBuilt ? ['Fargate ARM64, 1 to 4', 'read-only root, keep-alive 65 s'] : ['Fargate ARM64, 1 to 4'], m(4));
  box(1090, 300, 255, 88, 'order-service', asBuilt ? ['Fargate ARM64, 1 to 4', 'read-only root, keep-alive 65 s'] : ['Fargate ARM64, 1 to 4'], m(4));
  add(text(1060, 413, 'Tasks may run in either zone', { size: 12, fill: MUTED, anchor: 'end' }));

  arrow([[200, 175], [235, 175], [235, 220], [270, 220]]);
  arrow([[200, 295], [235, 295], [235, 250], [270, 250]]);
  arrow([[360, 190], [360, 152]]);
  arrow([[450, 235], [510, 235]], '/api/*', [480, 226]);
  arrow([[605, 190], [605, 152]]);
  arrow([[700, 235], [760, 235]]);
  arrow([[880, 235], [915, 235]]);
  arrow([[1045, 215], [1065, 215], [1065, 194], [1090, 194]]);
  arrow([[1045, 255], [1065, 255], [1065, 344], [1090, 344]]);

  // Data.
  zone(1420, 90, 250, 420, 'DynamoDB (on-demand)');
  box(1440, 125, 210, 62, 'cafe-menu', ['menu items']);
  box(1440, 215, 210, 80, 'cafe-summaries', ['daily rows, counters']);
  box(1440, 325, 210, 80, 'cafe-orders', ['byStudent, byDate', 'stream: new + old']);
  box(1440, 430, 210, 62, 'cafe-connections', ['TTL 2 hours']);
  arrow([[1345, 175], [1420, 175], [1440, 156]]);
  arrow([[1345, 350], [1440, 365]], 'one write', [1385, 337]);
  arrow([[1345, 322], [1400, 322], [1400, 255], [1440, 255]], 'counter', [1405, 292]);

  // Event path.
  zone(30, 540, 1640, 190, 'Live updates (one order write drives all of it)');
  box(1440, 585, 210, 100, 'DynamoDB Streams', ['order changes']);
  box(1165, 585, 215, 100, name('cafe-orders-pipe', 'EventBridge Pipes'), asBuilt ? ['EventBridge Pipes', 'INSERT and MODIFY'] : ['filter order changes']);
  box(870, 585, 235, 100, 'cafe-notify.fifo', ['SQS FIFO, group = orderId', 'DLQ after 3 receives']);
  box(595, 585, 215, 100, name('cafe-notifier', 'Notifier Lambda'), asBuilt ? ['Lambda ARM64', 'max concurrency 3'] : ['removes 410 connections'], m(5));
  box(300, 585, 235, 100, 'WebSocket API', asBuilt ? ['Lambda authorizer', 'connect / disconnect'] : ['token in query string']);
  box(60, 585, 180, 100, 'Browsers', ['order.created', 'order.status']);
  arrow([[1650, 365], [1662, 365], [1662, 635], [1650, 635]]);
  arrow([[1440, 635], [1380, 635]]);
  arrow([[1165, 635], [1105, 635]]);
  arrow([[870, 635], [810, 635]]);
  arrow([[595, 635], [535, 635]], 'post', [565, 626]);
  arrow([[300, 635], [240, 635]]);
  arrow([[702, 585], [702, 520], [1440, 465]], 'look up', [900, 508]);

  // Summary.
  zone(30, 750, 820, 160, 'Daily summary, 20:00 Asia/Thimphu');
  box(60, 790, 200, 90, name('cafe-daily-summary', 'EventBridge Scheduler'), asBuilt ? ['EventBridge Scheduler'] : ['8 pm Thimphu']);
  box(330, 790, 200, 90, name('cafe-summary', 'Summary Lambda'), ['byDate query,', 'writes cafe-summaries']);
  box(600, 790, 220, 90, name('SNS cafe-admin', 'SNS admin topic'), asBuilt ? ['email, not KMS encrypted'] : ['email to admin'], m(6));
  arrow([[260, 835], [330, 835]]);
  arrow([[530, 835], [600, 835]]);

  // Delivery.
  zone(880, 750, 790, 160, 'Delivery');
  box(905, 790, 130, 90, 'GitHub', ['push to main']);
  box(1070, 790, 190, 90, 'CodePipeline', asBuilt ? ['skips docs/**', '+ frontend deploy'] : ['CodeConnections'], m(7));
  box(1295, 790, 160, 90, 'CodeBuild', ['ARM: lint,', 'tests, images']);
  box(1490, 790, 160, 90, 'ECR → ECS', ['keep 5 images,', 'rolling deploy']);
  arrow([[1035, 835], [1070, 835]]);
  arrow([[1260, 835], [1295, 835]]);
  arrow([[1455, 835], [1490, 835]]);

  // Operations.
  zone(30, 930, 1640, 150, 'Operations, security and configuration');
  box(55, 965, 215, 90, 'CloudWatch', ['6 alarms, dashboard,', 'logs 7 days']);
  box(295, 965, 195, 90, name('CloudTrail cafe-trail', 'CloudTrail'), asBuilt ? ['own bucket, 30 days'] : ['audit']);
  box(515, 965, 215, 90, 'SSM Parameter Store', asBuilt ? ['5 /cafe/ parameters'] : ['configuration']);
  box(755, 965, 160, 90, 'IAM', asBuilt ? ['one role each'] : ['least privilege']);
  box(940, 965, 230, 90, 'Encryption', asBuilt ? ['KMS on tables only;', 'S3, ECR, SQS own keys'] : ['KMS default encryption'], m(8));
  box(1195, 965, 215, 90, 'X-Ray', asBuilt ? ['sidecar off,', 'no tracing (not built)'] : ['ADOT sidecar'], p(9), asBuilt ? 'missing' : undefined);
  box(1435, 965, 210, 90, name('9 stacks + budgets', '9 stacks'), ['CloudFormation, SAM'], m(10));

  if (asBuilt) {
    add(text(30, 1112, 'Key: differences from the plan', { size: 15, weight: 700, anchor: 'start' }));
    const key = [
      '1  Security headers added at CloudFront', '2  College domain is rub.edu.bt (plan default cst.edu.bt)',
      '3  Idle timeout set to 60 s (fixes 502s)', '4  Read-only containers; night stop sets 0, 07:00 restarts',
      '5  Concurrency capped at 3 (account limit 10)', '6  Topic not encrypted, so alarms can publish',
      '7  Docs-only pushes skipped; frontend stage added', '8  KMS only on DynamoDB',
      '9  X-Ray not built', '10 Separate cafe-budgets stack added',
    ];
    key.forEach((line, i) => add(text(30 + (i % 2) * 800, 1138 + Math.floor(i / 2) * 22, line, { size: 13.5, anchor: 'start' })));
    add(text(30, 1264, 'Also: HTTPS-only bucket policies. Not shown: no food photo upload.', { size: 13, fill: MUTED, anchor: 'start' }));
  }

  const height = asBuilt ? H : 1100;
  return {
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}" font-family="Helvetica, Arial, sans-serif">
<defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#44546a"/></marker></defs>
<rect width="${W}" height="${height}" fill="#ffffff"/>
${out.join('\n')}
</svg>
`,
  };
}

(async () => {
  const browser = await chromium.launch();
  for (const [file, asBuilt] of [['60-architecture-original-plan', false], ['61-architecture-as-built', true]]) {
    const { svg, height } = draw(asBuilt);
    fs.writeFileSync(path.join(OUT, `${file}.svg`), svg);
    const page = await browser.newPage({ viewport: { width: W, height }, deviceScaleFactor: 1.5 });
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    await page.screenshot({ path: path.join(OUT, `${file}.png`) });
    await page.close();
    console.log(`saved ${file}.svg and .png`);
  }
  await browser.close();
})();
