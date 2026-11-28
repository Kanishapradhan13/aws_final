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

export function showMessage(text, kind = 'error') {
  const box = $('#message');
  box.textContent = text;
  box.className = `message ${kind === 'info' ? 'info' : ''}`;
  box.hidden = !text;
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
