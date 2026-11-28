/** Student page: menu, cart, ordering and live order status. */
import { askToNotify, beep, notify, unlockAudio } from './alerts.js';
import { $, el, money, showConnection, showMessage, withBusy } from './dom.js';
import { createLiveUpdates } from './live.js';
import { createOrderStore } from './order-store.js';
import { startPage } from './page.js';

const MAX_QTY = 20;
const MAX_COLLECTED_SHOWN = 5;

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

  const empty = (text) => el('p', { className: 'empty' }, text);

  // ---------- menu and cart ----------
  async function loadMenu() {
    try {
      menu = await api.menu();
    } catch (err) {
      if (!menu) {
        $('#menu').replaceChildren(empty('The menu did not load.'),
          el('button', { type: 'button', onclick: loadMenu }, 'Try again'));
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
    if (!menu.length) return $('#menu').replaceChildren(empty('Nothing is on the menu yet.'));
    $('#menu').replaceChildren(...menu.map((item) => el('div', {
      className: `item ${item.available ? '' : 'sold-out'}`,
      dataset: { item: item.itemId },
    },
    el('div', {},
      el('strong', {}, item.name),
      !item.available && el('span', { className: 'tag' }, 'Sold out'),
      el('div', { className: 'muted' }, money(item.priceNu))),
    el('button', {
      type: 'button',
      disabled: !item.available,
      'aria-label': `Add ${item.name}`,
      onclick: () => change(item.itemId, 1),
    }, 'Add'))));
  }

  function renderCart() {
    const lines = [...cart].map(([itemId, qty]) => ({ ...menu.find((i) => i.itemId === itemId), qty }));
    if (!lines.length) return $('#cart').replaceChildren(empty('Your cart is empty.'));
    const total = lines.reduce((sum, l) => sum + l.priceNu * l.qty, 0);
    const step = (line, by, text, label) => el('button', {
      type: 'button', className: 'ghost', 'aria-label': `${label} ${line.name}`,
      onclick: () => change(line.itemId, by),
    }, text);

    $('#cart').replaceChildren(
      ...lines.map((line) => el('div', { className: 'item' },
        el('div', {}, line.name, el('div', { className: 'muted' }, money(line.priceNu * line.qty))),
        el('div', { className: 'stepper' },
          step(line, -1, '−', 'One less'), el('span', {}, String(line.qty)), step(line, 1, '+', 'One more')))),
      el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, money(total))),
      el('button', {
        type: 'button', id: 'place-order', className: 'block', disabled: placing,
        onclick: (event) => placeOrder(event.currentTarget),
      }, placing ? 'Placing order…' : 'Place order (pay at pickup)'),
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
        $('#new-order').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
  function renderOrders() {
    const all = store.all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const open = all.filter((o) => o.status !== 'Collected');
    const done = all.filter((o) => o.status === 'Collected').slice(0, MAX_COLLECTED_SHOWN);

    if (!all.length) $('#orders').replaceChildren(empty('You have no orders yet.'));
    else {
      $('#orders').replaceChildren(...[...open, ...done].map((o) => el('article', {
        className: 'order', dataset: { order: o.orderId },
      },
      el('div', { className: 'order-head' },
        el('span', { className: 'code' }, o.pickupCode),
        el('span', { className: `status ${o.status}` }, o.status)),
      el('div', {}, o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')),
      el('div', { className: 'muted' }, `${money(o.totalNu)} · ${new Date(o.createdAt).toLocaleString()}`))));
    }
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

  $('#menu').replaceChildren(empty('Loading the menu…'));
  $('#cart').replaceChildren(empty('Your cart is empty.'));
  $('#orders').replaceChildren(empty('Loading your orders…'));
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
        if (!store.isLoaded()) $('#orders').replaceChildren(empty('Your orders did not load. Retrying…'));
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
