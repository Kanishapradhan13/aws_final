'use strict';

/**
 * Load sample canteen items into cafe-menu. Uses the same environment variables
 * as the service. Safe to run again: fixed itemIds mean items are overwritten.
 */
const { PutCommand } = require('@aws-sdk/lib-dynamodb');
const { loadConfig } = require('../src/config');
const { createDb } = require('../src/db');

const ITEMS = [
  ['ema-datshi-rice', 'Ema Datshi with Rice', 80],
  ['kewa-datshi-rice', 'Kewa Datshi with Rice', 75],
  ['shamu-datshi-rice', 'Shamu Datshi with Rice', 90],
  ['phaksha-paa-rice', 'Phaksha Paa with Rice', 120],
  ['veg-momo', 'Vegetable Momo (6 pieces)', 60],
  ['beef-momo', 'Beef Momo (6 pieces)', 80],
  ['puta', 'Puta (Buckwheat Noodles)', 70],
  ['suja', 'Suja (Butter Tea)', 20],
  ['ngaja', 'Ngaja (Milk Tea)', 15],
].map(([itemId, name, priceNu]) => ({ itemId, name, priceNu, available: true }));

async function seed() {
  const config = loadConfig();
  const db = createDb(config);
  for (const Item of ITEMS) {
    await db.send(new PutCommand({ TableName: config.tables.menu, Item }));
  }
  console.log(`Seeded ${ITEMS.length} items into ${config.tables.menu}`);
}

if (require.main === module) {
  seed().catch((err) => {
    console.error(`Seeding failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { ITEMS };
