import { icon } from './icons.js';

/**
 * Build DOM nodes. Strings are always added as text nodes, so menu names,
 * emails and other user text can never become markup.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const $ = (selector) => document.querySelector(selector);

export const money = (nu) => `Nu ${nu}`;

/** Errors and notices, shown as a toast that stays until it is closed or replaced. */
export function showMessage(text, kind = 'error') {
  const box = $('#message');
  box.className = `message ${kind === 'info' ? 'info' : ''}`.trim();
  box.hidden = !text;
  if (!text) return box.replaceChildren();
  box.replaceChildren(
    icon(kind === 'info' ? 'bell' : 'alert'),
    el('span', {}, text),
    el('button', { type: 'button', className: 'close', 'aria-label': 'Dismiss', onclick: () => { box.hidden = true; } },
      icon('close')),
  );
}

const TOAST_MS = 3500;
let toastTimer = null;

/** A short confirmation that goes away by itself. */
export function showToast(text) {
  const box = $('#toast');
  box.replaceChildren(icon('check'), el('span', {}, text));
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, TOAST_MS);
}

/** A friendly placeholder for something empty, loading or broken. */
export function emptyState(iconName, text, ...extra) {
  return el('div', { className: `empty ${iconName === 'loading' ? 'loading' : ''}`.trim() },
    iconName === 'loading' ? el('span', { className: 'spinner' }) : icon(iconName),
    el('p', {}, text), ...extra);
}

/** Disable a button while its action runs, and show any error. */
export async function withBusy(button, action) {
  button.disabled = true;
  showMessage('');
  try {
    await action();
  } catch (err) {
    showMessage(err.message);
  } finally {
    button.disabled = false;
  }
}

export function showConnection(state) {
  const pill = $('#connection');
  pill.hidden = false;
  pill.className = `pill ${state === 'live' ? 'live' : ''}`;
  pill.textContent = state === 'live' ? 'Live' : 'Checking for updates';
}
