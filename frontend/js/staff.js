/** Staff page: the live order board and menu management. */
import { $, el, emptyState, money, showConnection, showMessage, showToast, withBusy } from './dom.js';
import { createLiveUpdates } from './live.js';
import { createOrderStore, STATUSES } from './order-store.js';
import { startPage } from './page.js';
import { preparePhoto, uploadPhoto } from './photo.js';

const ACTIONS = { Placed: 'Start preparing', Preparing: 'Mark ready', Ready: 'Mark collected' };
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
      className: `ticket ${fresh.has(order.orderId) ? 'fresh' : ''} ${arrived ? 'changed' : ''}`.trim(),
      dataset: { order: order.orderId },
    },
    el('div', { className: 'code' }, order.pickupCode),
    el('p', { className: 'ticket-items' }, order.items.map((i) => `${i.qty} × ${i.name}`).join(', ')),
    el('p', { className: 'ticket-meta' },
      `${new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${money(order.totalNu)} · ${order.studentEmail || ''}`),
    el('button', {
      type: 'button',
      className: 'block',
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
    }, ACTIONS[order.status]));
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
          : [emptyState('No orders.')]));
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
      $('#menu-admin').replaceChildren(emptyState('The menu did not load.',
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
      el('div', { className: 'admin-name' },
        el('strong', {}, item.name),
        !item.available && el('span', { className: 'tag' }, 'Sold out'),
        el('div', { className: 'muted' }, money(item.priceNu))),
      el('div', { className: 'admin-actions' },
        el('span', { className: 'price-field' }, el('span', { 'aria-hidden': 'true' }, 'Nu'), price),
        button('Save price', 'outline', 'Price saved', async () => {
          const priceNu = Number(price.value);
          if (!Number.isInteger(priceNu) || priceNu < 1) throw new Error('Enter a whole price of at least 1.');
          await save({ priceNu });
        }),
        button(item.available ? 'Mark sold out' : 'Mark available', 'outline',
          item.available ? 'Marked as sold out' : 'Marked as available',
          () => save({ available: !item.available })),
        button('Delete', 'danger', 'Item deleted', async () => {
          if (!confirm(`Delete ${item.name} from the menu?`)) return false;
          await api.deleteItem(item.itemId);
        })));
  }

  function renderMenu() {
    $('#menu-admin').replaceChildren(
      ...(menu.length ? menu.map(menuRow) : [emptyState('Nothing is on the menu yet.')]));
  }

  // ---------- adding an item, with or without a photo ----------
  const addForm = $('#add-item');
  const preview = $('#photo-preview');
  let photo = null; // A promise of the resized photo, while one is chosen.

  function progress(text, percent = null) {
    const box = $('#photo-status');
    box.hidden = !text;
    box.querySelector('span').textContent = text;
    const bar = box.querySelector('progress');
    bar.hidden = percent === null;
    bar.value = percent ?? 0;
  }

  function clearPhoto() {
    photo = null;
    addForm.elements.photo.value = '';
    preview.hidden = true;
    preview.querySelector('img').removeAttribute('src');
  }

  addForm.elements.photo.addEventListener('change', async () => {
    const [file] = addForm.elements.photo.files;
    preview.hidden = true;
    photo = null;
    showMessage('');
    progress('');
    if (!file) return;
    const chosen = preparePhoto(file);
    photo = chosen;
    try {
      const ready = await chosen;
      if (photo !== chosen) return; // Another file was picked meanwhile.
      preview.querySelector('img').src = ready.preview;
      preview.querySelector('figcaption').textContent =
        `${ready.width} × ${ready.height} pixels, ${Math.ceil(ready.blob.size / 1024)} KB`;
      preview.hidden = false;
    } catch (err) {
      if (photo !== chosen) return;
      clearPhoto();
      showMessage(err.message);
    }
  });

  /** Upload the photo of a new item, then save its address on the item. */
  async function addPhoto(item, { blob }) {
    progress('Uploading the photo…', 0);
    const { upload, imageUrl } = await api.photoUpload(item.itemId, { contentType: blob.type, size: blob.size });
    await uploadPhoto(upload, blob, (percent) => progress('Uploading the photo…', percent));
    progress('Saving the item…');
    await api.updateItem(item.itemId, {
      name: item.name, priceNu: item.priceNu, available: item.available, imageUrl,
    });
  }

  addForm.addEventListener('submit', (event) => {
    event.preventDefault();
    withBusy(addForm.querySelector('button'), async () => {
      const { name, priceNu } = Object.fromEntries(new FormData(addForm));
      // Wait for the resize first: a bad photo then stops the item being added.
      const ready = await photo;
      const { item } = await api.addItem({ name: name.trim(), priceNu: Number(priceNu) });
      let problem = null;
      if (ready) {
        try {
          await addPhoto(item, ready);
        } catch (err) {
          problem = err.message;
        }
      }
      progress('');
      addForm.reset();
      clearPhoto();
      await loadMenu();
      if (problem) {
        throw new Error(`${item.name} was added without its photo: the upload failed. ${problem} Delete the item and add it again to retry.`);
      }
      showToast(ready ? 'Item added with its photo' : 'Item added');
    });
  });

  for (const cards of document.querySelectorAll('.cards')) {
    cards.replaceChildren(emptyState('Loading…'));
  }
  $('#menu-admin').replaceChildren(emptyState('Loading the menu…'));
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
