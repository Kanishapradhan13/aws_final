/**
 * How a menu item looks. The section, the description and the picture are worked
 * out here from the name. A photo staff uploaded (imageUrl) comes first.
 */
import { el } from './dom.js';
import { illustration } from './illustrations.js';

/** Menu sections, in the order they are printed. */
export const SECTIONS = [
  ['rice', 'Rice dishes'],
  ['momos', 'Momos'],
  ['snacks', 'Snacks and noodles'],
  ['desserts', 'Desserts'],
  ['drinks', 'Drinks'],
  ['other', 'From the kitchen'],
];

// The first match wins, so "rice pudding" is a dessert and not a rice dish.
const CATEGORY_RULES = [
  ['momos', /\bmomos?\b|\bdumplings?\b/i],
  ['desserts', /\b(cake|dessert|sweet|ice ?cream|kheer|pudding|brownie|cookie|pastry|donut|muffin)s?\b/i],
  ['drinks', /\b(tea|suja|ngaja|coffee|juice|lassi|milk|water|soda|coke|drink|shake|smoothie|latte)s?\b/i],
  ['rice', /\brice\b|\bdatshi\b|\bpaa\b|\bbiryani\b|\bthali\b/i],
  ['snacks', /\b(puta|noodle|maggi|chip|fries|samosa|roll|sandwich|burger|snack|pakora|toast|chowmein|thukpa)s?\b/i],
];

// Which drawing suits a name. The first match wins.
const ART_RULES = [
  ['momo', /\bmomos?\b|\bdumplings?\b/i],
  ['datshi', /\bdatshi\b/i],
  ['butterTea', /\bsuja\b|\bbutter tea\b/i],
  ['glass', /\b(tea|coffee|ngaja|latte)s?\b/i],
  ['bowl', /\b(rice|noodle|maggi|thukpa|chowmein)s?\b/i],
];
const ART_BY_CATEGORY = { momos: 'momo', drinks: 'glass', rice: 'bowl' };

/** Descriptions of the sample menu. Items added by staff have none. */
const DESCRIPTIONS = {
  'ema-datshi-rice': 'Chillies in melted cheese, with rice.',
  'kewa-datshi-rice': 'Potatoes in cheese sauce, with rice.',
  'shamu-datshi-rice': 'Mushrooms in cheese sauce, with rice.',
  'phaksha-paa-rice': 'Pork with radish and dried chilli, with rice.',
  'veg-momo': 'Six steamed vegetable dumplings.',
  'beef-momo': 'Six steamed beef dumplings.',
  puta: 'Seasoned buckwheat noodles.',
  suja: 'Hot, salty butter tea.',
  ngaja: 'Hot, sweet milk tea.',
};

/**
 * Real photos can replace the drawings later: put a file with one of these names
 * in frontend/images/. Items are matched by name, ignoring anything in brackets.
 */
const PHOTOS = {
  'beef momo': 'beef-momo.jpg',
  'ema datshi with rice': 'ema-datshi.jpg',
  'kewa datshi with rice': 'kewa-datshi.jpg',
  ngaja: 'ngaja.jpg',
  'phaksha paa with rice': 'phaksha-paa.jpg',
  puta: 'puta.jpg',
  'shamu datshi with rice': 'shamu-datshi.jpg',
  suja: 'suja.jpg',
  'vegetable momo': 'vegetable-momo.jpg',
};

export function categoryOf(name) {
  return CATEGORY_RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? 'other';
}

export function artOf(name) {
  return ART_RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? ART_BY_CATEGORY[categoryOf(name)] ?? 'plate';
}

export function photoOf(name) {
  const key = name.replace(/\(.*?\)/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
  return Object.hasOwn(PHOTOS, key) ? `images/${PHOTOS[key]}` : null;
}

export const describe = (item) => DESCRIPTIONS[item.itemId] ?? '';

// The photos that exist, read once for each page load, so that no request is made
// for a photo that is not there.
let available = null;
function photosThere() {
  available ??= fetch('images/index.json', { cache: 'no-cache' })
    .then((res) => (res.ok ? res.json() : { photos: [] }))
    .then((list) => new Set(list.photos))
    // Without the list the drawings stay.
    .catch(() => new Set());
  return available;
}

// Each photo is loaded once, however often the menu is redrawn.
const loaded = new Map();
function load(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve) => {
      const probe = new Image();
      probe.onload = () => resolve(true);
      // A missing or damaged file: try again at the next redraw.
      probe.onerror = () => {
        loaded.delete(src);
        resolve(false);
      };
      probe.src = src;
    }));
  }
  return loaded.get(src);
}

/** The address of a photo staff uploaded. Only this site's own photos are used. */
export function uploadedPhotoOf(item) {
  return typeof item.imageUrl === 'string' && item.imageUrl.startsWith('/images/menu/') ? item.imageUrl : null;
}

/** The uploaded photo, else the bundled one, else nothing. */
async function photoFor(item) {
  const uploaded = uploadedPhotoOf(item);
  if (uploaded && await load(uploaded)) return uploaded;
  const bundled = photoOf(item.name);
  if (bundled && (await photosThere()).has(bundled.slice('images/'.length)) && await load(bundled)) {
    return bundled;
  }
  return null;
}

/**
 * The tile beside a menu item: its drawing, replaced by a photo only once the
 * photo has loaded, so a broken image is never shown.
 */
export function thumbnail(item) {
  const art = artOf(item.name);
  const tile = el('div', { className: 'thumb', dataset: { art } }, illustration(art));
  photoFor(item).then((src) => {
    if (!src) return;
    tile.replaceChildren(el('img', {
      src,
      alt: '',
      // Should it fail after all, the drawing comes back.
      onerror: () => tile.replaceChildren(illustration(art)),
    }));
  });
  return tile;
}
