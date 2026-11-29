/** Student page: menu, cart, ordering and live order status. */
import { askToNotify, beep, notify, unlockAudio } from './alerts.js';
import { $, el, emptyState, money, showConnection, showMessage, showToast, withBusy } from './dom.js';
import { createLiveUpdates } from './live.js';
import { categoryOf, describe, SECTIONS, thumbnail } from './menu-view.js';
import { createOrderStore } from './order-store.js';
import { startPage } from './page.js';
import { statusSentence, tracker } from './ticket.js';

const MAX_QTY = 20;
const MAX_COLLECTED_SHOWN = 5;

unlockAudio();

startPage(({ config, auth, api, user }) => {
  const store = createOrderStore();
  const cart = new Map();
  const dismissed = new Set();
  let menu = null;
  let placing = false;
  let newOrder = null; // { orderId, pickupCode, status } of the order just placed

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
        $('#menu').replaceChildren(emptyState('The menu did not load.',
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

  function menuRow(item) {
    const description = describe(item);
    return el('div', {
      className: `item ${item.available ? '' : 'sold-out'}`.trim(),
      dataset: { item: item.itemId },
    },
    thumbnail(item),
    el('div', { className: 'item-body' },
      el('strong', { className: 'item-name' }, item.name),
      description && el('p', { className: 'desc' }, description),
      el('p', { className: 'in-cart', hidden: true })),
    el('div', { className: 'item-side' },
      el('span', { className: 'price' }, money(item.priceNu)),
      el('button', {
        type: 'button',
        className: 'add outline',
        disabled: !item.available,
        'aria-label': `Add ${item.name}`,
        onclick: () => change(item.itemId, 1),
      }, item.available ? 'Add' : 'Sold out')));
  }

  /** The menu as a printed list, one section for each kind of dish. */
  function renderMenu() {
    if (!menu.length) return $('#menu').replaceChildren(emptyState('Nothing is on the menu yet.'));
    const sections = SECTIONS.map(([category, title]) => {
      const items = menu.filter((i) => categoryOf(i.name) === category);
      return items.length > 0 && el('section', { className: 'menu-group' },
        el('h3', {}, title), ...items.map(menuRow));
    });
    $('#menu').replaceChildren(...sections.filter(Boolean));
    markInCart();
  }

  /** Update the "1 in cart" notes without redrawing, so keyboard focus stays put. */
  function markInCart() {
    for (const row of document.querySelectorAll('#menu .item')) {
      const qty = cart.get(row.dataset.item) || 0;
      const note = row.querySelector('.in-cart');
      note.hidden = !qty;
      note.textContent = qty ? `${qty} in cart` : '';
    }
  }

  /** The bar that keeps the cart within reach on a phone. */
  function renderCartBar(lines, total) {
    const bar = $('#cart-bar');
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    bar.hidden = !count;
    document.body.classList.toggle('has-cart-bar', Boolean(count));
    bar.replaceChildren(
      el('span', {}, `${count} ${count === 1 ? 'item' : 'items'} · ${money(total)}`),
      el('strong', {}, 'View cart'));
  }

  function renderCart() {
    const lines = [...cart].map(([itemId, qty]) => ({ ...menu.find((i) => i.itemId === itemId), qty }));
    const total = lines.reduce((sum, l) => sum + l.priceNu * l.qty, 0);
    renderCartBar(lines, total);
    markInCart();
    const limit = el('p', { className: 'limit' }, 'You can have 3 open orders at a time. Pay at pickup.');
    if (!lines.length) return $('#cart').replaceChildren(emptyState('Your cart is empty.'), limit);
    const step = (line, by, sign, label) => el('button', {
      type: 'button', className: 'step-button outline', 'aria-label': `${label} ${line.name}`,
      onclick: () => change(line.itemId, by),
    }, sign);

    $('#cart').replaceChildren(
      ...lines.map((line) => el('div', { className: 'cart-line' },
        el('span', { className: 'cart-name' }, line.name),
        el('span', { className: 'cart-price' }, money(line.priceNu * line.qty)),
        el('div', { className: 'stepper' },
          step(line, -1, '−', 'One less'), el('span', {}, String(line.qty)), step(line, 1, '+', 'One more')))),
      el('div', { className: 'total' }, el('span', {}, 'Total'), el('span', {}, money(total))),
      el('button', {
        type: 'button', id: 'place-order', className: 'block', disabled: placing,
        onclick: (event) => placeOrder(event.currentTarget),
      }, placing ? 'Placing order…' : 'Place order'),
      limit,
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
        // The order is in: empty the cart at once, before the ticket appears.
        cart.clear();
        placing = false;
        renderCart();
        newOrder = { orderId, pickupCode, status: 'Placed' };
        renderOrders();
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
   * The big ticket for the order just placed. It is the only place that order is
   * shown until it is collected or a newer order replaces it.
   */
  function renderNewOrder() {
    const box = $('#new-order');
    if (!newOrder) return;
    const latest = store.all().find((o) => o.orderId === newOrder.orderId) ?? newOrder;
    const changed = latest.status !== newOrder.status;
    newOrder = latest;
    if (latest.status === 'Collected') {
      // No longer active: it moves to the list.
      newOrder = null;
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    box.hidden = false;
    box.className = `pickup ${changed ? 'changed' : ''}`.trim();
    box.replaceChildren(
      el('p', { className: 'label' }, 'Your pickup code'),
      el('div', { className: 'code' }, latest.pickupCode),
      statusSentence(latest.status),
      tracker(latest.status));
  }

  function orderCard(o) {
    const changed = shown.has(o.orderId) && shown.get(o.orderId) !== o.status;
    shown.set(o.orderId, o.status);
    const done = o.status === 'Collected';
    return el('article', {
      className: `order ${o.status.toLowerCase()} ${changed ? 'changed' : ''}`.trim(),
      dataset: { order: o.orderId },
    },
    el('div', { className: 'code' }, o.pickupCode),
    statusSentence(o.status),
    !done && tracker(o.status),
    el('p', { className: 'order-items' }, o.items.map((i) => `${i.qty} × ${i.name}`).join(', ')),
    el('p', { className: 'muted' }, `${money(o.totalNu)} · ${new Date(o.createdAt).toLocaleString()}`));
  }

  function renderOrders() {
    // First, because it decides which order the list leaves out.
    renderNewOrder();
    const all = store.all().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const listed = all.filter((o) => o.orderId !== newOrder?.orderId);
    const open = listed.filter((o) => o.status !== 'Collected');
    const done = listed.filter((o) => o.status === 'Collected').slice(0, MAX_COLLECTED_SHOWN);

    if (open.length || done.length) $('#orders').replaceChildren(...[...open, ...done].map(orderCard));
    else {
      $('#orders').replaceChildren(emptyState(newOrder
        ? 'Your new order is on the pickup ticket.' : 'You have no orders yet.'));
    }
    renderBanner(all);
  }

  function renderBanner(all) {
    const ready = all.filter((o) => o.status === 'Ready' && !dismissed.has(o.orderId));
    const banner = $('#ready-banner');
    banner.hidden = !ready.length;
    if (!ready.length) return banner.replaceChildren();
    const codes = ready.map((o) => o.pickupCode).join(', ');
    banner.replaceChildren(
      el('span', {}, `Ready for pickup. Show ${ready.length > 1 ? 'codes' : 'code'} ${codes} at the counter.`),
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

  $('#menu').replaceChildren(emptyState('Loading the menu…'));
  renderCart();
  $('#orders').replaceChildren(emptyState('Loading your orders…'));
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
        if (!store.isLoaded()) $('#orders').replaceChildren(emptyState('Your orders did not load. Retrying…'));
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
