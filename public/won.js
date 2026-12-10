// The avatar items that are won rather than chosen: a hat or a body that
// someone unlocks by finding something hidden in the page. Both sides read
// this list: the server (lib/wardrobe.js) to know what may be handed out and
// who may wear it, the page (avatars.js) to draw it. Each item is declared
// once, here, with its drawings.
//
// An item is { id, list, n, name, rare, ...drawing }:
// - `id` names it in the code, such as 'fisher-hat': it is what the server
//   keeps of who owns what;
// - `list` is the list of the look it belongs to: 'body', 'extra' or 'color';
// - `n` is its number in that list, from WON on. Browsers keep the number of
//   what they wear: never change it, never give it to another item;
// - `name` is what the page and the journal call it, in French;
// - `rare` makes the journal say so when someone finds it;
// - the drawing is the one of the other entries of its list in avatars.js:
//   for an extra { onHead, shape, pixels: { anchor, from, left?, rows } },
//   for a body { top, feet, shape, face?, color?, pixels: { top, eye, rows } },
//   for a colour { value, effect? }. `shape` is drawn in the « Néon » style,
//   `pixels` in the « Pixel » one. A body with a `color`, { value, effect? },
//   is always drawn in it, whatever colour its wearer chose.
//
// For example:
//
//   {
//     id: 'fisher-hat',
//     list: 'extra',
//     n: 300,
//     name: 'Chapeau du pêcheur',
//     rare: false,
//     onHead: true,
//     shape: '<path class="body" d="M14 14l3-9h14l3 9"/><path class="line" d="M8 14h32"/>',
//     pixels: { anchor: 'top', from: 0, rows: grid(`
//       ....wwww....
//       ...wwwwww...
//       wwwwwwwwwwww`) },
//   },
//
// Empty for now: each hidden thing adds the items it gives.

// The first number of the items won, in each list.
export const WON = 300;
// How many numbers the items of one list may take, from WON on.
export const WON_SPAN = 100;

/** Turns a drawing made of lines of characters into its rows, as avatars.js does. */
export const grid = (text) => text.trim().split(/\s+/);

// Claw'd, a small crab: a wide shell that carries the face, two claws held up
// and three legs on each side, which take turns as it walks.
const CLAWD = {
  top: 22,
  feet: false,
  shape:
    '<path class="line" d="M8.5 31.5Q3 27 4.5 18.5M39.5 31.5Q45 27 43.5 18.5"/>' +
    '<path d="M4.5 19.5Q-.5 16.5 1 9.5L4 13.5 5.5 7Q10 11.5 4.5 19.5zM43.5 19.5Q48.5 16.5 47 9.5L44 13.5 42.5 7Q38 11.5 43.5 19.5z"/>' +
    '<path class="line foot-l" d="M9 42.5L3 46M10.5 45.5L5 52M15 47L11.5 53.5"/>' +
    '<path class="line foot-r" d="M39 42.5L45 46M37.5 45.5L43 52M33 47L36.5 53.5"/>' +
    '<path d="M5 37Q5 22 24 22T43 37Q43 47 24 47T5 37z"/>',
  pixels: {
    top: 4,
    eye: 6,
    rows: grid(`
      ............
      #.#......#.#
      ###......###
      .#........#.
      .#.######.#.
      .##########.
      ###o####o###
      ###o####o###
      .##########.
      .####oo####.
      ..########..
      .#.#....#.#.
      #..#....#..#
      #..#....#..#`),
  },
};

export const WON_ITEMS = [
  // A yellow sou'wester: its dome, a band, and a wide brim that falls over the ears,
  // with its shadow on the head in pixels, so that it stands out on a yellow body.
  {
    id: 'fisher-hat',
    list: 'extra',
    n: 300,
    name: 'Chapeau du pêcheur',
    rare: false,
    onHead: true,
    shape:
      '<path class="gold" d="M14.5 14.5Q15 3 24 3t9.5 11.5z"/><path class="line band" d="M15.5 10.5Q24 8.5 32.5 10.5"/>' +
      '<path class="gold" d="M5 19.5Q6 13.5 24 13.5T43 19.5Q24 15.5 5 19.5z"/>',
    pixels: {
      anchor: 'top',
      from: 0,
      rows: grid(`
        ....yyyy....
        ...wwwwww...
        .yyyyyyyyyy.
        yykkkkkkkkyy`),
    },
  },
  // The same crab twice: the golden one is always gold, and shimmers as the colour « Or » does.
  { id: 'clawd', list: 'body', n: 300, name: 'Claw’d', rare: true, ...CLAWD },
  { id: 'clawd-gold', list: 'body', n: 301, name: 'Claw’d doré', rare: true, ...CLAWD, color: { value: '#ffd34d', effect: 'gold' } },
];
