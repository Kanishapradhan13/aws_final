/**
 * Menu illustrations: simple flat drawings made for this cafe, on a 48 by 48
 * grid, using only the site palette. Nothing is loaded from anywhere.
 */
const SVG = 'http://www.w3.org/2000/svg';

const INK = '#1F2A2E';
const TEAL = '#1F6F78';
const TERRACOTTA = '#C8643B';
const SAFFRON = '#E8A93A';
const CREAM = '#FFF8EE';

/** A path: its outline data, its fill, and optionally its line colour and width. */
const shape = (d, fill = 'none', stroke = INK, width = 1.6) => ({ d, fill, stroke, width });
const line = (d, stroke = INK, width = 1.6) => shape(d, 'none', stroke, width);

const DRAWINGS = {
  // A pleated dumpling on a plate.
  momo: [
    shape('M4 36a20 5.5 0 1 0 40 0a20 5.5 0 1 0-40 0Z', TEAL),
    shape('M10 34C9.500 25.500 16 19.500 21 17.500L24 13.500L27 17.500C32 19.500 38.500 25.500 38 34C33 38.500 15 38.500 10 34Z', CREAM),
    line('M23 18C19.500 20.500 17 24 16.500 28.500'),
    line('M24 18.500C23.500 22 23.800 25.500 24 28'),
    line('M25 18C28.500 20.500 31 24 31.500 28.500'),
    line('M34 15c-2-2.500 2-4 0-7', TERRACOTTA, 1.8),
    line('M13 17c-1.800-2 1.800-3.500 0-6', TERRACOTTA, 1.8),
  ],
  // A bowl of chillies in cheese.
  datshi: [
    shape('M9 24c1-5 6-6 9-4c2-5 10-5 12 0c3-2 8-1 9 4Z', SAFFRON),
    shape('M15 21.500C14 15 18 11 23 10C20.500 14 21 18 19 22Z', TERRACOTTA),
    shape('M26 20.500C28 15 33 13 37 14.500C33 15.500 31.500 18.500 31 22Z', TERRACOTTA),
    line('M23 10c1.500-1 2.500-2.500 2.500-4', TEAL, 2),
    line('M37 14.500c1.800 0 3-1 4-2.500', TEAL, 2),
    shape('M6 24H42C41.500 34 33.500 40 24 40S6.500 34 6 24Z', TEAL),
    line('M11 29.500c8 3 18 3 26 0', CREAM, 1.4),
    shape('M18 40h12l-1.500 3h-9Z', TEAL),
  ],
  // Butter tea: a wide cup on a saucer, with steam.
  butterTea: [
    shape('M7 39a17 3.800 0 1 0 34 0a17 3.800 0 1 0-34 0Z', SAFFRON),
    line('M35 25c7-1 7.500 8.500-1.500 8.500'),
    shape('M11 21H37C37 31 32 38 24 38S11 31 11 21Z', TERRACOTTA),
    shape('M11 21a13 3.200 0 1 0 26 0a13 3.200 0 1 0-26 0Z', SAFFRON),
    line('M13.500 28c6.500 2.500 14.500 2.500 21 0', CREAM, 1.4),
    line('M20 14c-2.500-2.500 2.500-4.500 0-8', TEAL, 1.8),
    line('M28 14c-2.500-2.500 2.500-4.500 0-8', TEAL, 1.8),
  ],
  // Milk tea or coffee in a glass.
  glass: [
    shape('M13 15H35L31.500 42H16.500Z', CREAM),
    shape('M14.200 24H33.800L31.500 42H16.500Z', TERRACOTTA),
    shape('M14.200 24c3-2.500 6 1.500 9.800 0s6.800-2 9.800 0l-.5 3.500H14.700Z', SAFFRON),
    line('M13 15H35L31.500 42H16.500Z'),
    line('M20 30l1 8', CREAM, 1.8),
    line('M20 11c-2-2 2-3.500 0-6', TEAL, 1.8),
    line('M28 11c-2-2 2-3.500 0-6', TEAL, 1.8),
  ],
  // A bowl of rice or noodles with chopsticks.
  bowl: [
    line('M25 21L41 7', INK, 2),
    line('M30 22L44 12', INK, 2),
    shape('M10 25c0-5 4-7 7-6c1-4 8-5 10-1c4-2 11 1 11 7Z', CREAM),
    line('M15 22.500c2-2 3 1.500 5 0s3 1.500 5 0s3 1.500 5 0s2.500 1 3.500 0', SAFFRON, 1.8),
    shape('M6 25H42C41.500 34.500 33.500 40 24 40S6.500 34.500 6 25Z', TERRACOTTA),
    line('M10 29.500H38', CREAM, 1.4),
    shape('M18 40h12l-1.500 3h-9Z', TERRACOTTA),
  ],
  // Anything else: a plate and a spoon.
  plate: [
    shape('M4 25a16 16 0 1 0 32 0a16 16 0 1 0-32 0Z', CREAM),
    shape('M10 25a10 10 0 1 0 20 0a10 10 0 1 0-20 0Z', 'none', TEAL, 2),
    shape('M37 15.500c0-8 8-8 8 0c0 4-2 6-4 6s-4-2-4-6Z', SAFFRON),
    shape('M39.800 21.500h2.400L43 41a2 2 0 0 1-4 0Z', SAFFRON),
  ],
};

export function illustration(kind) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const { d, fill, stroke, width } of DRAWINGS[kind] ?? DRAWINGS.plate) {
    const path = document.createElementNS(SVG, 'path');
    const attributes = { d, fill, stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    for (const [key, value] of Object.entries(attributes)) path.setAttribute(key, value);
    svg.append(path);
  }
  return svg;
}
