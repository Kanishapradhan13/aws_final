/** Staff page: the live order board and menu management. */
import { $, el, emptyState, money, showConnection, showMessage, showToast, withBusy } from './dom.js';
import { icon } from './icons.js';
import { createLiveUpdates } from './live.js';
import { thumbnail } from './menu-view.js';
import { createOrderStore, STATUSES } from './order-store.js';
import { startPage } from './page.js';

const ACTIONS = { Placed: 'Start preparing', Preparing: 'Mark ready', Ready: 'Mark collected' };
const ACTION_ICONS = { Placed: 'flame', Preparing: 'bell', Ready: 'bag' };
const EMPTY_ICONS = { Placed: 'receipt', Preparing: 'flame', Ready: 'bell' };
const HIGHLIGHT_MS = 8000;

startPage(({ config, auth, api, user }) => {
  if (!user.isStaff) {
    $('#not-staff').hidden = false;
    return;
  }
  $('#app').hidden = false;

  const store = createOrderStore();
  const fresh = new Set();
  // The last status drawn for each order, so that only a change is animated.
  const shown = new Map();

  // ---------- board ----------
  function highlight(changes) {
    for (const { order, isNew } of changes) {
      if (!isNew) continue;
      fresh.add(order.orderId);
      setTimeout(() => { fresh.delete(order.orderId); redraw(true); }, HIGHLIGHT_MS);
    }
  }

  function orderCard(order) {
    const next = STATUSES[STATUSES.indexOf(order.status) + 1];
    const arrived = shown.has(order.orderId) ? shown.get(order.orderId) !== order.status : Boolean(drawn);
    shown.set(order.orderId, order.status);
    return el('article', {
      className: `card ticket ${fresh.has(order.orderId) ? 'fresh' : ''} ${arrived ? 'changed' : ''}`.trim(),
      dataset: { order: order.orderId },
    },
    el('div', { className: 'ticket-head' },
      el('div', { className: 'code' }, order.pickupCode),
      el('div', { className: 'time' }, icon('clock'), new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
    el('ul', { className: 'ticket-items' }, order.items.map((i) => el('li', {}, `${i.qty} × ${i.name}`))),
    el('div', { className: 'ticket-meta' },
      el('strong', {}, money(order.totalNu)),
      el('span', { className: 'muted email' }, order.studentEmail || '')),
    el('button', {
      type: 'button',
      className: 'block big',
      onclick: (event) => withBusy(event.currentTarget, async () => {
        try {
          store.apply(await api.setStatus(order.orderId, next));
          showToast(`${order.pickupCode} is now ${next}`);
        } catch (err) {
          // Someone else may have moved it already.
          if (err.status === 409 || err.status === 404) await refreshOrders();
          throw err;
        }
        redraw();
      }),
    }, icon(ACTION_ICONS[order.status]), ACTIONS[order.status]));
  }

  let drawn = '';
  function redraw(force = false) {
    const all = store.all().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const next = JSON.stringify(all);
    if (next === drawn && !force) return;
    for (const column of document.querySelectorAll('.column')) {
      const orders = all.filter((o) => o.status === column.dataset.status);
      column.querySelector('.count').textContent = String(orders.length);
      column.querySelector('.cards').replaceChildren(
        ...(orders.length ? orders.map(orderCard)
          : [emptyState(EMPTY_ICONS[column.dataset.status], 'No orders.')]));
    }
    // Set after drawing: cards in the very first board are not "new arrivals".
    drawn = next;
  }

  async function refreshOrders() {
    const requestedAt = Date.now();
    const list = await api.todaysOrders();
    highlight(store.replace(list, requestedAt));
    redraw(!drawn);
  }

  // ---------- menu management ----------
  let menu = [];

  async function loadMenu() {
    try {
      menu = await api.menu();
    } catch (err) {
      $('#menu-admin').replaceChildren(emptyState('alert', 'The menu did not load.',
        el('button', { type: 'button', onclick: loadMenu }, 'Try again')));
      showMessage(err.message);
      return;
    }
    renderMenu();
  }

  function menuRow(item) {
    const price = el('input', {
      type: 'number', min: '1', max: '10000', step: '1', value: item.priceNu,
      'aria-label': `Price of ${item.name} in Nu`,
    });
    const save = (changes) => api.updateItem(item.itemId, {
      name: item.name, priceNu: item.priceNu, available: item.available, ...changes,
    });
    const button = (text, className, done, action) => el('button', {
      type: 'button',
      className,
      onclick: (event) => withBusy(event.currentTarget, async () => {
        try {
          if (await action() === false) return;
          showToast(done);
        } catch (err) {
          if (err.status === 404) await loadMenu();
          throw err;
        }
        await loadMenu();
      }),
    }, text);

    return el('div', { className: `admin-item ${item.available ? '' : 'sold-out'}`.trim(), dataset: { item: item.itemId } },
      thumbnail(item, 'small'),
      el('div', { className: 'admin-name' },
        el('strong', {}, item.name),
        !item.available && el('span', { className: 'tag' }, 'Sold out'),
        el('div', { className: 'muted' }, money(item.priceNu))),
      el('div', { className: 'admin-actions' },
        el('span', { className: 'price-field' }, el('span', { 'aria-hidden': 'true' }, 'Nu'), price),
        button('Save price', '', 'Price saved', async () => {
          const priceNu = Number(price.value);
          if (!Number.isInteger(priceNu) || priceNu < 1) throw new Error('Enter a whole price of at least 1.');
          await save({ priceNu });
        }),
        button(item.available ? 'Mark sold out' : 'Mark available', 'ghost',
          item.available ? 'Marked as sold out' : 'Marked as available',
          () => save({ available: !item.available })),
        button('Delete', 'danger', 'Item deleted', async () => {
          if (!confirm(`Delete ${item.name} from the menu?`)) return false;
          await api.deleteItem(item.itemId);
        })));
  }

  function renderMenu() {
    $('#menu-admin').replaceChildren(
      ...(menu.length ? menu.map(menuRow) : [emptyState('other', 'Nothing is on the menu yet.')]));
  }

  $('#add-item').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    withBusy(form.querySelector('button'), async () => {
      const { name, priceNu } = Object.fromEntries(new FormData(form));
      await api.addItem({ name: name.trim(), priceNu: Number(priceNu) });
      form.reset();
      showToast('Item added');
      await loadMenu();
    });
  });

  for (const cards of document.querySelectorAll('.cards')) {
    cards.replaceChildren(emptyState('loading', 'Loading…'));
  }
  $('#menu-admin').replaceChildren(emptyState('loading', 'Loading the menu…'));
  loadMenu();

  createLiveUpdates({
    wsUrl: config.wsUrl,
    pollIntervalMs: config.pollIntervalMs,
    getToken: () => auth.getIdToken(),
    onState: showConnection,
    poll: refreshOrders,
    onMessage: ({ order }) => {
      const change = store.apply(order);
      if (change) highlight([change]);
      redraw();
    },
  }).start();
});
