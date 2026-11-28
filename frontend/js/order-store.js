/**
 * Orders seen by this page. Updates can arrive late or twice (polling, WebSocket
 * retries), and a status only ever moves forward, so an older status never
 * replaces a newer one.
 */
export const STATUSES = ['Placed', 'Preparing', 'Ready', 'Collected'];
const rank = (status) => STATUSES.indexOf(status);

export function createOrderStore() {
  const orders = new Map();
  let loaded = false;

  /** Add or update one order. Returns what changed, or null. */
  function apply(order) {
    const known = orders.get(order.orderId);
    if (known && rank(order.status) < rank(known.order.status)) return null;
    orders.set(order.orderId, { order: { ...known?.order, ...order }, seenAt: Date.now() });
    if (known && known.order.status === order.status) return null;
    return { order, isNew: !known };
  }

  return {
    apply(order) {
      return apply(order);
    },
    /**
     * Take a full list from the API that was requested at `requestedAt`. Returns
     * the changes, which are empty for the first list.
     */
    replace(list, requestedAt) {
      const ids = new Set(list.map((o) => o.orderId));
      for (const [orderId, entry] of orders) {
        // Keep anything that arrived after the list was requested.
        if (!ids.has(orderId) && entry.seenAt < requestedAt) orders.delete(orderId);
      }
      const changes = list.map(apply).filter(Boolean);
      const first = !loaded;
      loaded = true;
      return first ? [] : changes;
    },
    all: () => [...orders.values()].map((e) => e.order),
    isLoaded: () => loaded,
  };
}
