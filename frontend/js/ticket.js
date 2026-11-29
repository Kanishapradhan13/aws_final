/** The pickup ticket: the code, a plain sentence and the four steps. */
import { el } from './dom.js';
import { STATUSES } from './order-store.js';

const SENTENCES = {
  Placed: ' We’ll start on it soon.',
  Preparing: ' We’ll tell you when it’s ready.',
  Ready: ' Show this code at the counter.',
  Collected: ' Thank you.',
};

/** "Preparing. We'll tell you when it's ready." The first word is the status label. */
export function statusSentence(status) {
  return el('p', { className: 'sentence' },
    el('strong', { className: `status ${status}` }, status), '.', SENTENCES[status]);
}

/**
 * The four steps as text over thin lines. The step names are drawn by the style
 * sheet, so the current status appears as page text only once, in the sentence.
 */
export function tracker(status) {
  const at = STATUSES.indexOf(status);
  return el('div', {
    className: 'tracker', role: 'img',
    'aria-label': `Order progress: step ${at + 1} of ${STATUSES.length}, ${status}`,
  }, ...STATUSES.map((name, i) => el('span', {
    className: `step ${i < at ? 'done' : ''} ${i === at ? 'current' : ''}`.trim(),
    dataset: { label: name },
  })));
}
