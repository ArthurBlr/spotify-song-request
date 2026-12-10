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
// Empty for now: each hidden thing adds the items it gives.

// The first number of the items won, in each list.
export const WON = 300;
// How many numbers the items of one list may take, from WON on.
export const WON_SPAN = 100;

/** Turns a drawing made of lines of characters into its rows, as avatars.js does. */
export const grid = (text) => text.trim().split(/\s+/);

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
];
