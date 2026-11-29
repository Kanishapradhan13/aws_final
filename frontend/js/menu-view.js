/**
 * How a menu item looks. The API stores only a name, a price and availability, so
 * the category and the description are worked out here, in the browser.
 */
import { el } from './dom.js';
import { icon } from './icons.js';

export const CATEGORY_LABELS = {
  drinks: 'Drinks',
  momos: 'Momos',
  rice: 'Rice dishes',
  snacks: 'Snacks',
  desserts: 'Desserts',
  other: 'From the kitchen',
};

// The first match wins, so "rice pudding" is a dessert and not a rice dish.
const RULES = [
  ['momos', /\bmomos?\b|\bdumplings?\b/i],
  ['desserts', /\b(cake|dessert|sweet|ice ?cream|kheer|pudding|brownie|cookie|pastry|donut|muffin)s?\b/i],
  ['drinks', /\b(tea|suja|ngaja|coffee|juice|lassi|milk|water|soda|coke|drink|shake|smoothie|latte)s?\b/i],
  ['rice', /\brice\b|\bdatshi\b|\bpaa\b|\bbiryani\b|\bthali\b/i],
  ['snacks', /\b(puta|noodle|chip|fries|samosa|roll|sandwich|burger|snack|pakora|toast|chowmein|maggi|thukpa)s?\b/i],
];

/** Descriptions of the sample menu. Items added by staff show their category instead. */
const DESCRIPTIONS = {
  'ema-datshi-rice': 'Chillies in melted cheese, served with rice.',
  'kewa-datshi-rice': 'Potatoes in a mild cheese sauce, with rice.',
  'shamu-datshi-rice': 'Mushrooms in cheese sauce, with rice.',
  'phaksha-paa-rice': 'Pork stir fried with radish and dried chilli, with rice.',
  'veg-momo': 'Six steamed dumplings with a vegetable filling.',
  'beef-momo': 'Six steamed dumplings with a beef filling.',
  puta: 'Buckwheat noodles, tossed and seasoned.',
  suja: 'Hot, salty butter tea.',
  ngaja: 'Hot, sweet milk tea.',
};

export function categoryOf(name) {
  return RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
}

export const describe = (item) => DESCRIPTIONS[item.itemId] ?? CATEGORY_LABELS[categoryOf(item.name)];

/**
 * The picture slot of a menu item: a coloured tile with the category icon.
 * To add photos later, put an <img> inside this tile (it already crops to fit).
 */
export function thumbnail(item, size = '') {
  const category = categoryOf(item.name);
  return el('div', { className: `thumb ${size}`.trim(), dataset: { category } }, icon(category));
}
