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
//   for a body { top, feet, shape, face?, pixels: { top, eye, rows } }, for a
//   colour { value, effect? }. `shape` is drawn in the « Néon » style,
//   `pixels` in the « Pixel » one.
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
// Each hidden thing adds the items it gives.

// The first number of the items won, in each list.
export const WON = 300;
// How many numbers the items of one list may take, from WON on.
export const WON_SPAN = 100;

/** Turns a drawing made of lines of characters into its rows, as avatars.js does. */
export const grid = (text) => text.trim().split(/\s+/);

export const WON_ITEMS = [
  {
    // A quaver worn as a hat: its head on the head, its stem and its flag standing up.
    id: 'note-hat',
    list: 'extra',
    n: 301,
    name: 'Chapeau note de musique',
    rare: true,
    onHead: true,
    shape:
      '<path class="line band" d="M24.3 9.6V.8"/>' +
      '<path class="shade" d="M24.3.4c.6 3 3.4 4.2 5.4 5.6 2.2 1.7 2.3 4.6.5 6.8.3-2.5-.6-4.2-2.6-5.3-1.3-.7-2.6-1.1-3.3-1.6z"/>' +
      '<ellipse class="shade" cx="19.6" cy="10.6" rx="5.2" ry="3.6" transform="rotate(-22 19.6 10.6)"/>',
    pixels: {
      anchor: 'top',
      from: -2,
      rows: grid(`
        .......yy...
        .......y.y..
        .......y..y.
        .....yyy....
        ....ywyy....`),
    },
  },
];
