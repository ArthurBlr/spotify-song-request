// The avatar items that are won rather than chosen: a hat or a body that
// someone unlocks by finding something hidden in the page or in its shop.
// Both sides read this list: the server (lib/wardrobe.js) to know what may be
// handed out and who may wear it, the page (avatars.js) to draw it. Each item
// is declared once, here, with its drawings. Both sides also read here which
// choices are open to all, without winning anything (OPEN).
//
// An item is { id, list, n, name, rare, ...drawing }:
// - `id` names it in the code, such as 'fisher-hat': it is what the server
//   keeps of who owns what;
// - `list` is the list of the look it belongs to: 'body', 'extra' or 'color';
// - `n` is its number in that list: from WON on for an item made to be won;
//   below CHOICES, past those open to all (OPEN), for a choice that was open
//   to all before it was to be won. Browsers keep the number of what they
//   wear: never change it, never give it to another item;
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
// The first ones are the choices that were open to all at the beginning, and
// are won now: whoever wore one then keeps it (lib/wardrobe.js keepWorn). Each
// hidden thing, and the shop, adds the items it gives, or hands out these.

// The choices open to all, in each list: the numbers below this one. The
// server passes them on for anyone (lib/room.js), the page offers them to
// anyone and draws from them a look for whoever has not chosen.
export const OPEN = { style: 2, color: 3, body: 2, extra: 2 };
// The first numbers of each list, those of the choices of the beginnings:
// open to all below OPEN, won from there on, their numbers kept.
export const CHOICES = 32;
// The first number of the items made to be won, in each list.
export const WON = 300;
// How many numbers the items of one list may take, from WON on.
export const WON_SPAN = 100;

/** Turns a drawing made of lines of characters into its rows, as avatars.js does. */
export const grid = (text) => text.trim().split(/\s+/);

export const WON_ITEMS = [
  { id: 'color-orange', list: 'color', n: 3, name: 'Orange', rare: false, value: '#ff8a5c' },
  { id: 'color-violet', list: 'color', n: 4, name: 'Violet', rare: false, value: '#a98bff' },
  { id: 'color-green', list: 'color', n: 5, name: 'Vert', rare: false, value: '#7dff8a' },
  { id: 'color-blue', list: 'color', n: 6, name: 'Bleu', rare: false, value: '#5cb8ff' },
  { id: 'color-white', list: 'color', n: 7, name: 'Blanc', rare: false, value: '#f5f1ff' },
  {
    id: 'body-ghost',
    list: 'body',
    n: 2,
    name: 'Fantôme',
    rare: false,
    top: 12,
    feet: false,
    shape: '<path d="M8 50V28a16 16 0 0 1 32 0v22l-5.3-5-5.4 5-5.3-5-5.3 5-5.4-5z"/>',
    pixels: {
      top: 2,
      eye: 5,
      rows: grid(`
        ............
        ............
        ....####....
        ..########..
        .##########.
        .##o####o##.
        .##o####o##.
        .##########.
        .##########.
        .####oo####.
        .##########.
        .##########.
        .##.####.##.
        .#...##...#.`),
    },
  },
  {
    id: 'body-cat',
    list: 'body',
    n: 3,
    name: 'Chat',
    rare: false,
    top: 16,
    feet: true,
    shape: '<path d="M8 30v-8l3-14 10 8h6l10-8 3 14v13a13 13 0 0 1-13 13h-6a13 13 0 0 1-13-13z"/>',
    pixels: {
      top: 4,
      eye: 6,
      rows: grid(`
        ............
        ............
        .#........#.
        .##......##.
        .##########.
        .##########.
        .##o####o##.
        .##o####o##.
        .##########.
        .####oo####.
        .##########.
        ..########..
        ..##....##..
        ..##....##..`),
    },
  },
  {
    id: 'body-bear',
    list: 'body',
    n: 4,
    name: 'Ours',
    rare: false,
    top: 15,
    feet: true,
    shape:
      '<circle cx="13" cy="16" r="5.5"/><circle cx="35" cy="16" r="5.5"/><rect x="8" y="15" width="32" height="33" rx="14"/>',
    pixels: {
      top: 4,
      eye: 6,
      rows: grid(`
        ............
        ............
        .##......##.
        .###....###.
        ..########..
        .##########.
        .##o####o##.
        .##o####o##.
        .##########.
        .###oooo###.
        .####oo####.
        ..########..
        ..##....##..
        ..##....##..`),
    },
  },
  {
    id: 'extra-shades',
    list: 'extra',
    n: 2,
    name: 'Lunettes noires',
    rare: false,
    onHead: false,
    shape:
      '<path class="shade" d="M11 26h11v5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3zM26 26h11v5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z"/><path class="line band" d="M22 27.5h4"/>',
    pixels: {
      anchor: 'eye',
      from: 6,
      rows: grid(`
        .kkkkkkkkkk.
        ..kkk..kkk..`),
    },
  },
  {
    id: 'extra-hat',
    list: 'extra',
    n: 3,
    name: 'Chapeau',
    rare: false,
    onHead: true,
    shape: '<path class="body" d="M16 14V4h16v10"/><path class="line" d="M10 14h28"/>',
    pixels: {
      anchor: 'top',
      from: 0,
      rows: grid(`
        ...wwwwww...
        ...wwwwww...
        .wwwwwwwwww.`),
    },
  },
  {
    id: 'extra-antennas',
    list: 'extra',
    n: 5,
    name: 'Antennes',
    rare: false,
    onHead: true,
    shape:
      '<path class="line" d="M18 15l-3-9M30 15l3-9"/><circle class="solid" cx="15" cy="5" r="2.6"/><circle class="solid" cx="33" cy="5" r="2.6"/>',
    pixels: {
      anchor: 'top',
      from: 0,
      rows: grid(`
        ..c......c..
        ...c....c...
        ...c....c...`),
    },
  },
  {
    id: 'extra-bowtie',
    list: 'extra',
    n: 6,
    name: 'Nœud papillon',
    rare: false,
    onHead: false,
    shape: '<path class="solid" d="M24 43.5l-7-4v8zM24 43.5l7-4v8z"/>',
    pixels: { anchor: '', from: 11, rows: grid('...wwkkww...') },
  },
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
