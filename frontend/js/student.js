/** Student page: menu, cart, ordering and live order status. */
import { askToNotify, beep, notify, unlockAudio } from './alerts.js';
import { $, el, emptyState, money, showConnection, showMessage, showToast, withBusy } from './dom.js';
import { icon } from './icons.js';
import { createLiveUpdates } from './live.js';
import { describe, thumbnail } from './menu-view.js';
import { createOrderStore, STATUSES } from './order-store.js';
import { startPage } from './page.js';

const MAX_QTY = 20;
const MAX_COLLECTED_SHOWN = 5;
const STEP_ICONS = { Placed: 'receipt', Preparing: 'flame', Ready: 'bell', Collected: 'bag' };

unlockAudio();

startPage(({ config, auth, api, user }) => {
  const store = createOrderStore();
  const cart = new Map();
  const dismissed = new Set();
  let menu = null;
  let placing = false;
  let newOrderId = null;

  $('#app').hidden = false;
  $('#staff-link').hidden = !user.isStaff;

  // The last status drawn for each order, so that only a change is animated.
  const shown = new Map();
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- menu and cart ----------
  async function loadMenu() {
    try {
      menu = await api.menu();
    } catch (err) {
      if (!menu) {
        $('#menu').replaceChildren(emptyState('alert', 'The menu did not load.',
          el('button', { type: 'button', onclick: loadMenu }, 'Try again')));
      }
      showMessage(err.message);
      return;
    }
    // Drop anything that sold out or left the menu.
    for (const itemId of cart.keys()) {
      if (!menu.some((i) => i.itemId === itemId && i.available)) cart.delete(itemId);
    }
    renderMenu();
    renderCart();
  }

  function change(itemId, by) {
    const qty = Math.min(MAX_QTY, (cart.get(itemId) || 0) + by);
    if (qty > 0) cart.set(itemId, qty);
    else cart.delete(itemId);
    renderCart();
  }

  function renderMenu() {
    if (!menu.length) return $('#menu').replaceChildren(emptyState('other', 'Nothing is on the menu yet.'));
    $('#menu').replaceChildren(...menu.map((item) => el('div', {
      className: `item ${item.available ? '' : 'sold-out'}`,
      dataset: { item: item.itemId },
    },
    thumbnail(item),
    el('div', { className: 'item-body' },
      el('div', { className: 'item-name' },
        el('strong', {}, item.name),
        !item.available && el('span', { className: 'tag' }, 'Sold out')),
      el('p', { className: 'desc' }, describe(item)),
      el('div', { className: 'item-foot' },
        el('span', { className: 'price' }, money(item.priceNu)),
        el('button', {
          type: 'button',
          className: 'add',
          disabled: !item.available,
          'aria-label': `Add ${item.name}`,
          onclick: () => change(item.itemId, 1),
        }, icon('plus'), 'Add'))))));
  }

  /** The bar that keeps the cart within reach on a phone. */
  function renderCartBar(lines, total) {
    const bar = $('#cart-bar');
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    bar.hidden = !count;
    document.body.classList.toggle('has-cart-bar', Boolean(count));
    bar.replaceChildren(icon('cart'),
      el('span', {}, `${count} ${count === 1 ? 'item' : 'items'} · ${money(total)}`),
      el('strong', {}, 'View cart'));
  }

  function renderCart() {
    const lines = [...cart].map(([itemId, qty]) => ({ ...menu.find((i) => i.itemId === itemId), qty }));
    const total = lines.reduce((sum, l) => sum + l.priceNu * l.qty, 0);
    renderCartBar(lines, total);
    if (!lines.length) return $('#cart').replaceChildren(emptyState('cart', 'Your cart is empty.'));
    const step = (line, by, iconName, label) => el('button', {
      type: 'button', className: 'round', 'aria-label': `${label} ${line.name}`,
      onclick: () => change(line.itemId, by),
    }, icon(iconName));

    $('#cart').replaceChildren(
      ...lines.map((line) => el('div', { className: 'cart-line' },
        thumbnail(line, 'small'),
        el('div', { className: 'cart-name' }, line.name, el('div', { className: 'muted' }, money(line.priceNu * line.qty))),
        el('div', { className: 'stepper' },
          step(line, -1, 'minus', 'One less'), el('span', {}, String(line.qty)), step(line, 1, 'plus', 'One more')))),
      el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, money(total))),
      el('button', {
        type: 'button', id: 'place-order', className: 'block big', disabled: placing,
        onclick: (event) => placeOrder(event.currentTarget),
      }, icon('bag'), placing ? 'Placing order…' : 'Place order (pay at pickup)'),
    );
  }

  function placeOrder(button) {
    if (placing) return;
    placing = true;
    askToNotify();
    withBusy(button, async () => {
      try {
        const items = [...cart].map(([itemId, qty]) => ({ itemId, qty }));
        const { orderId, pickupCode } = await api.placeOrder(items);
        cart.clear();
        newOrderId = orderId;
        $('#new-order').replaceChildren(
          el('p', {}, 'Order placed. Your pickup code is'),
          el('div', { className: 'code' }, pickupCode),
          el('p', { className: 'muted' }, 'Pay when you collect it.'));
        $('#new-order').hidden = false;
        $('#new-order').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'nearest' });
        showToast(`Order ${pickupCode} placed`);
        await refreshOrders().catch(() => {});
      } catch (err) {
        // Most likely something sold out: show the current menu.
        if (err.status === 400 || err.status === 409) await loadMenu();
        throw err;
      } finally {
        placing = false;
        renderCart();
      }
    });
    renderCart();
  }

  // ---------- orders ----------
  /**
   * The four steps of an order. The step names are drawn by the style sheet, so
   * the current status appears as text only once, in the status label.
   */
  function tracker(status) {
    const at = STATUSES.indexOf(status);
    return el('div', {
      className: 'tracker', role: 'img',
      'aria-label': `Order progress: step ${at + 1} of ${STATUSES.length}, ${status}`,
    }, ...STATUSES.map((name, i) => el('span', {
      className: `step ${i < at ? 'done' : ''} ${i === at ? 'current' : ''}`.trim(),
      dataset: { label: name },
    }, el('span', { className: 'dot' }, icon(i < at ? 'check' : STEP_ICONS[name])))));
  }

  function orderCard(o) {
    const changed = shown.has(o.orderId) && shown.get(o.orderId) !== o.status;
    shown.set(o.orderId, o.status);
    return el('article', {
      className: `order ${o.status.toLowerCase()} ${changed ? 'changed' : ''}`.trim(),
      dataset: { order: o.orderId },
    },
    el('div', { className: 'order-head' },
      el('span', { className: 'code' }, o.pickupCode),
      el('span', { className: `status ${o.status}` }, o.status)),
    o.status !== 'Collected' && tracker(o.status),
    el('div', { className: 'order-items' }, o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')),
    el('div', { className: 'muted' }, `${money(o.totalNu)} · ${new Date(o.createdAt).toLocaleString()}`));
  }

  function renderOrders() {
    const all = store.all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const open = all.filter((o) => o.status !== 'Collected');
    const done = all.filter((o) => o.status === 'Collected').slice(0, MAX_COLLECTED_SHOWN);

    if (!all.length) $('#orders').replaceChildren(emptyState('receipt', 'You have no orders yet.'));
    else $('#orders').replaceChildren(...[...open, ...done].map(orderCard));
    // The big code card is no longer needed once that order has been collected.
    if (done.some((o) => o.orderId === newOrderId)) $('#new-order').hidden = true;
    renderBanner(all);
  }

  function renderBanner(all) {
    const ready = all.filter((o) => o.status === 'Ready' && !dismissed.has(o.orderId));
    const banner = $('#ready-banner');
    banner.hidden = !ready.length;
    if (!ready.length) return banner.replaceChildren();
    const codes = ready.map((o) => o.pickupCode).join(', ');
    banner.replaceChildren(
      icon('bell', 'ring'),
      el('span', {}, `Order ${codes} is ready for pickup!`),
      el('button', {
        type: 'button',
        onclick: () => {
          ready.forEach((o) => dismissed.add(o.orderId));
          renderBanner(store.all());
        },
      }, 'OK'));
  }

  /** Alert for every order that has just become Ready. */
  function announce(changes) {
    const ready = changes.filter((c) => c.order.status === 'Ready');
    if (!ready.length) return;
    beep();
    for (const { order } of ready) {
      notify('Your order is ready', `Collect order ${order.pickupCode} at the counter.`, order.orderId);
    }
  }

  let drawn = '';
  function redraw() {
    // Only rebuild when something changed, so polling does not flicker the page.
    const next = JSON.stringify(store.all());
    if (next === drawn) return;
    drawn = next;
    renderOrders();
  }

  async function refreshOrders() {
    const requestedAt = Date.now();
    const list = await api.myOrders();
    announce(store.replace(list, requestedAt));
    redraw();
  }

  $('#menu').replaceChildren(emptyState('loading', 'Loading the menu…'));
  $('#cart').replaceChildren(emptyState('cart', 'Your cart is empty.'));
  $('#orders').replaceChildren(emptyState('loading', 'Loading your orders…'));
  loadMenu();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMenu(); });
  setInterval(() => { if (!document.hidden) loadMenu(); }, 60_000);

  createLiveUpdates({
    wsUrl: config.wsUrl,
    pollIntervalMs: config.pollIntervalMs,
    getToken: () => auth.getIdToken(),
    onState: showConnection,
    poll: async () => {
      try {
        await refreshOrders();
      } catch (err) {
        if (!store.isLoaded()) $('#orders').replaceChildren(emptyState('alert', 'Your orders did not load. Retrying…'));
        throw err;
      }
    },
    onMessage: ({ type, order }) => {
      if (type !== 'order.status') return;
      // Staff receive every order: show only this person's own.
      if (!store.all().some((o) => o.orderId === order.orderId)) {
        refreshOrders().catch(() => {});
        return;
      }
      const change = store.apply(order);
      if (change) announce([change]);
      redraw();
    },
  }).start();
});
