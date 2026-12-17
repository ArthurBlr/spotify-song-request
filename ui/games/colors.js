// @ts-check
// The colours of the players' tokens: the colour of each one's character, when
// every one of them reads well on the dark of the page and none is too close to
// another; otherwise the two tubes of the page, cyan and magenta, then yellow
// and violet for a game of more.

const TUBES = ['#3df0e0', '#ff4fa3', '#ffe066', '#a98bff'];
// The dark of the page (style.css --bg), and what a token needs against it.
const BACKGROUND = [10, 6, 23];
const CONTRAST = 4.5;
// How far apart two colours must be, as a distance between their red, green and blue.
const APART = 120;

/** [r, g, b] of a colour as a browser writes it back, 'rgb(61, 240, 224)' or '#3df0e0'; null for anything else. */
function channels(color) {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*1)?\)$/.exec(color ?? '');
  if (rgb) return rgb.slice(1, 4).map(Number);
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? '');
  return hex ? hex.slice(1, 4).map((pair) => Number.parseInt(pair, 16)) : null;
}

/** The relative luminance of [r, g, b], as WCAG counts it. */
function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const readable = (rgb) => (luminance(rgb) + 0.05) / (luminance(BACKGROUND) + 0.05) >= CONTRAST;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) >= APART;

/** The colour of each seat, from the colours of the players' characters, in the order of their seats. */
export function tokenColors(colors) {
  const parsed = colors.map(channels);
  const fine =
    parsed.length > 0 &&
    parsed.every((rgb) => rgb && readable(rgb)) &&
    parsed.every((rgb, i) => parsed.slice(i + 1).every((other) => apart(/** @type {number[]} */ (rgb), /** @type {number[]} */ (other))));
  return fine ? colors.map((_, i) => `rgb(${parsed[i].join(' ')})`) : colors.map((_, i) => TUBES[i % TUBES.length]);
}
