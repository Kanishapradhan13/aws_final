/**
 * Small line icons drawn as inline SVG. No image files and no remote requests.
 * Each icon is a list of path "d" strings on a 24 by 24 grid.
 */
const SVG = 'http://www.w3.org/2000/svg';

const PATHS = {
  // Food categories.
  drinks: ['M4 9h12v5a6 6 0 0 1-12 0z', 'M16 10h1.5a2.5 2.5 0 0 1 0 5H16', 'M8 3c-1 1.2 1 2.3 0 3.5', 'M12 3c-1 1.2 1 2.3 0 3.5'],
  momos: ['M3 17c0-5 4-9 9-9s9 4 9 9z', 'M12 8c0 2-1 3-3 4', 'M12 8c0 2 1 3 3 4', 'M12 8V6', 'M3 20h18'],
  rice: ['M3 12h18a9 9 0 0 1-18 0z', 'M6 12a6 5 0 0 1 12 0', 'M10 9.5h.01', 'M13.5 10h.01', 'M12 7.5h.01'],
  snacks: ['M3 13h18a9 8 0 0 1-18 0z', 'M7 13c0-3 2-3 2-6', 'M11 13c0-3 2-3 2-6', 'M15 13c0-3 2-3 2-6'],
  desserts: ['M6 11h12l-1.5 9h-9z', 'M6 11a3 3 0 0 1 2-5 4 4 0 0 1 8 0 3 3 0 0 1 2 5', 'M12 3V2', 'M9.5 11l.7 9', 'M14.5 11l-.7 9'],
  other: ['M6 3v6a2 2 0 0 0 4 0V3', 'M8 11v10', 'M17 3c-2 1-3 3.5-3 6.5V13h3v8', 'M17 3v10'],
  // Interface.
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  cart: ['M3 4h2l2.4 11h10.2L20 7H6', 'M9 20h.01', 'M17 20h.01'],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 21h4'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  flame: ['M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.500 1-4 2.500-5 0 2 1 3 2 3 0-4 0-6 1.500-9z'],
  bag: ['M5 8h14l-1 13H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  alert: ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
};

/** An icon that screen readers skip: the text beside it carries the meaning. */
export function icon(name, className = '') {
  const svg = document.createElementNS(SVG, 'svg');
  const attributes = {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
    class: `icon ${className}`.trim(),
  };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
  for (const d of PATHS[name] ?? PATHS.other) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
