/** Pure calculations and text for the daily summary. */
import { thimphuHour } from '../shared/dates.mjs';

const TOP_ITEMS = 5;

/** Work out the day's totals from its orders. */
export function summarise(date, orders) {
  const quantities = new Map();
  const hours = new Map();
  let revenueNu = 0;
  let collectedOrders = 0;

  for (const order of orders) {
    // Pay at pickup: money has only changed hands for collected orders.
    if (order.status === 'Collected') {
      collectedOrders += 1;
      revenueNu += order.totalNu;
    }
    for (const { itemId, name, qty } of order.items ?? []) {
      const entry = quantities.get(itemId) ?? { name, qty: 0 };
      entry.qty += qty;
      quantities.set(itemId, entry);
    }
    const hour = thimphuHour(new Date(order.createdAt));
    hours.set(hour, (hours.get(hour) ?? 0) + 1);
  }

  const topItems = [...quantities.values()]
    .sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))
    .slice(0, TOP_ITEMS);
  // Ties go to the earlier hour.
  const [busiest] = [...hours].sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  return {
    date,
    totalOrders: orders.length,
    collectedOrders,
    revenueNu,
    topItems,
    busiestHour: busiest ? { hour: busiest[0], orders: busiest[1] } : null,
  };
}

const clock = (hour) => `${String(hour % 24).padStart(2, '0')}:00`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The email body. */
export function formatSummary(summary) {
  const lines = [`Cafe daily summary for ${summary.date}`, ''];
  if (summary.totalOrders === 0) {
    lines.push('No orders were placed.');
  } else {
    const { busiestHour } = summary;
    lines.push(
      `Total orders: ${summary.totalOrders}`,
      `Collected orders: ${summary.collectedOrders}`,
      `Revenue (collected orders only): Nu ${summary.revenueNu}`,
      `Busiest hour (Thimphu time): ${clock(busiestHour.hour)} to ${clock(busiestHour.hour + 1)}, ${plural(busiestHour.orders, 'order')}`,
      '',
      'Top items by quantity (all orders):',
      ...summary.topItems.map((item, i) => `${i + 1}. ${item.name} x ${item.qty}`),
    );
  }
  return lines.join('\n');
}
