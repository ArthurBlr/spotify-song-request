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
  // A sprout in its pot: a bulb with a face, its brows set for a fight and a
  // grin, two leaves on a stem. It takes the colour of its owner all over; in
  // outlines its pot walks on two small feet, in pixels it has a dark band.
  {
    id: 'plant',
    list: 'body',
    n: 302,
    name: 'Pousse',
    rare: false,
    top: 16,
    feet: true,
    shape:
      '<path class="line" d="M24 17v-6.5"/>' +
      '<path d="M23 11C18 4 10 2.5 4.5 6c3.5 6 11 8.5 18.5 5zM25 11c5-7 13-8.5 18.5-5-3.5 6-11 8.5-18.5 5z"/>' +
      '<path d="M8.5 38V30a15.5 14 0 0 1 31 0v8z"/>' +
      '<rect x="6" y="36.5" width="36" height="5.5" rx="2"/><path d="M9.5 42h29l-3 8.5h-23z"/>',
    face:
      '<g class="eyes"><ellipse cx="18" cy="29" rx="2.5" ry="3"/><ellipse cx="30" cy="29" rx="2.5" ry="3"/></g>' +
      '<path class="line" d="M13.5 23.2l6.5 2.4M34.5 23.2l-6.5 2.4M19.5 32.8q4.5 3.2 9 0"/>',
    pixels: {
      top: 4,
      eye: 6,
      rows: grid(`
        .##.....##..
        ####...####.
        ...#.#.#....
        .....#......
        ...######...
        ..#o####o#..
        .###o##o###.
        .###o##o###.
        ...##oo##...
        ....####....
        .##########.
        ..#oooooo#..
        ...######...
        ...######...`),
    },
  },
];
