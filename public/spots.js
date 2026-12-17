// @ts-check
// Things drawn in the scenery that answer a click, for whoever finds them.
//
// The scene itself takes no click (scenery.css), so each spot is a link or a
// button of its own, laid over the thing it stands for. It is shown only at
// its place, and not while a new place is being drawn. Adding one takes a line
// in SPOTS below and a rule in spots.css that puts its box where the thing is.
//
// A spot with `href` is a link that opens in a new tab. A spot with `onPress`
// is a button, and `onPress` is told its id and how many times it has been
// pressed since the page was opened, for things that answer only the third
// press. `label` is what a screen reader says: name the thing, not what it does.
//
// Each spot is built twice, from the same line and in the same box. The one
// for the pointer lies under the page and the crowd, before them in index.html,
// so that a card over the thing keeps its clicks. The one for the keyboard and
// for screen readers comes after the page, so that Tab reaches it last, and
// shows only when it has the focus.

/**
 * @typedef {object} Spot
 * @property {string} id
 * @property {string} place
 * @property {string} label
 * @property {string} [href]
 * @property {(press: { id: string, count: number }) => void} [onPress]
 */

/** @type {Spot[]} */
export const SPOTS = [
  { id: 'colossus', place: 'temple', label: 'La statue', href: 'https://dopee.io/' },
  { id: 'lift-car', place: 'garage', label: 'La voiture sur le pont', href: 'https://arkya.gg/' },
  { id: 'tunnel-car', place: 'garage', label: 'La voiture du tunnel', href: 'https://arkya.gg/' },
];

/**
 * Builds the spots and keeps them to the place on screen, <html data-place>.
 * @param {Spot[]} [spots]
 */
export function setUpSpots(spots = SPOTS) {
  const pads = document.getElementById('spots');
  const keys = document.getElementById('spot-keys');
  if (!pads || !keys) return;
  const presses = new Map();
  /** @param {Spot} spot */
  const press = (spot) => {
    const count = (presses.get(spot.id) ?? 0) + 1;
    presses.set(spot.id, count);
    spot.onPress?.({ id: spot.id, count });
  };
  /** @param {Spot} spot @param {boolean} forKeys */
  const build = (spot, forKeys) => {
    const node = document.createElement(spot.href ? 'a' : 'button');
    if (spot.href) {
      const link = /** @type {HTMLAnchorElement} */ (node);
      link.href = spot.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else {
      /** @type {HTMLButtonElement} */ (node).type = 'button';
    }
    node.className = 'scene-spot';
    node.dataset.spot = spot.id;
    node.dataset.place = spot.place;
    if (forKeys) {
      node.setAttribute('aria-label', spot.label);
    } else {
      node.tabIndex = -1;
      node.setAttribute('aria-hidden', 'true');
      // What takes the click: spots.css may cut it to the shape of the thing.
      node.append(document.createElement('i'));
    }
    node.addEventListener('click', () => press(spot));
    return node;
  };
  pads.replaceChildren(...spots.map((spot) => build(spot, false)));
  keys.replaceChildren(...spots.map((spot) => build(spot, true)));

  const root = document.documentElement;
  // Both hold only the links and buttons built above.
  const nodes = /** @type {HTMLElement[]} */ ([...pads.children, ...keys.children]);
  const showHere = () => {
    for (const node of nodes) node.hidden = node.dataset.place !== root.dataset.place;
  };
  showHere();
  new MutationObserver(showHere).observe(root, { attributeFilter: ['data-place'] });
}
