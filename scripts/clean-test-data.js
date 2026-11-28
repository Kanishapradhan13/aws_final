#!/usr/bin/env node
'use strict';

/**
 * Delete all orders, WebSocket connection rows and summary rows (daily totals and
 * pickup counters). The menu is not touched. This cannot be undone.
 *   node scripts/clean-test-data.js          shows what would be deleted
 *   node scripts/clean-test-data.js --yes    deletes it
 */
const { execFile } = require('node:child_process');

const REGION = 'us-east-1';
const TABLES = { 'cafe-orders': 'orderId', 'cafe-connections': 'connectionId', 'cafe-summaries': 'summaryId' };

const aws = (...args) => new Promise((resolve, reject) => {
  execFile('aws', [...args, '--region', REGION, '--output', 'json'], { maxBuffer: 100e6 }, (err, out, errOut) => {
    if (err) return reject(new Error(errOut.trim()));
    resolve(out.trim() ? JSON.parse(out) : null);
  });
});
const count = async (table) => (await aws('dynamodb', 'scan', '--table-name', table, '--select', 'COUNT', '--consistent-read')).Count;

async function remove(table, key) {
  const found = await aws('dynamodb', 'scan', '--table-name', table, '--consistent-read',
    '--projection-expression', '#k', '--expression-attribute-names', JSON.stringify({ '#k': key }));
  const batches = [];
  for (let i = 0; i < found.Items.length; i += 25) {
    batches.push(found.Items.slice(i, i + 25).map((item) => ({ DeleteRequest: { Key: { [key]: item[key] } } })));
  }
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (batches.length) {
      let requests = batches.shift();
      for (let attempt = 1; requests.length; attempt += 1) {
        if (attempt > 8) throw new Error(`${table}: some items could not be deleted`);
        const result = await aws('dynamodb', 'batch-write-item', '--request-items', JSON.stringify({ [table]: requests }));
        requests = result?.UnprocessedItems?.[table] ?? [];
        if (requests.length) await new Promise((r) => setTimeout(r, attempt * 500));
      }
    }
  }));
}

async function main() {
  const yes = process.argv.includes('--yes');
  const menuBefore = await count('cafe-menu');
  console.log(`cafe-menu: ${menuBefore} items (kept)`);
  for (const [table, key] of Object.entries(TABLES)) {
    const before = await count(table);
    if (!yes) {
      console.log(`${table}: ${before} items would be deleted`);
      continue;
    }
    await remove(table, key);
    console.log(`${table}: ${before} items before, ${await count(table)} after`);
  }
  if (yes) console.log(`cafe-menu: ${await count('cafe-menu')} items after`);
  else console.log('Nothing was changed. Run again with --yes to delete.');
}

main().catch((err) => {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
});
