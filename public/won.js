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

  // Those of the counter downstairs: things of the casino. Besides the paints
  // of avatars.js, their pixels use g for the green of the felt and d for the
  // red of the chips.
  {
    id: 'extra-visor',
    list: 'extra',
    n: 310,
    name: 'Visière de croupier',
    rare: false,
    onHead: true,
    shape: '<path class="line felt-band" d="M11 20.5q13-5.5 26 0"/><path class="felt" d="M7 21q17-8 34 0l-3.5 5.5q-13.5-6-27 0z"/>',
    pixels: {
      anchor: 'top',
      from: 4,
      rows: grid(`
        ..gggggggg..
        gggggggggggg`),
    },
  },
  {
    id: 'extra-fan',
    list: 'extra',
    n: 311,
    name: 'Éventail de cartes',
    rare: false,
    onHead: true,
    shape:
      '<g class="cards">' +
      '<rect x="20.5" y="0" width="7" height="10" rx="1.2" transform="rotate(-44 24 17)"/>' +
      '<rect x="20.5" y="0" width="7" height="10" rx="1.2" transform="rotate(44 24 17)"/>' +
      '<rect x="20.5" y="0" width="7" height="10" rx="1.2" transform="rotate(-22 24 17)"/>' +
      '<rect x="20.5" y="0" width="7" height="10" rx="1.2" transform="rotate(22 24 17)"/>' +
      '<rect x="20.5" y="-1" width="7" height="10" rx="1.2"/></g>' +
      '<path class="ink" d="M24 1.6c-1.2 1.5-2.6 2.4-2.6 3.6 0 .8.6 1.3 1.3 1.3.5 0 .8-.2 1-.5l-.6 1.6h1.8l-.6-1.6c.2.3.5.5 1 .5.7 0 1.3-.5 1.3-1.3 0-1.2-1.4-2.1-2.6-3.6z"/>' +
      '<path class="red-ink" d="M31.2 5.4l1.6 2-1.6 2-1.6-2zM16.8 5.4l1.6 2-1.6 2-1.6-2z"/>',
    pixels: {
      anchor: 'top',
      from: 0,
      rows: grid(`
        ..ww.ww.ww..
        .wdwwwkwwdw.
        ..wwwwwwww..`),
    },
  },
  {
    id: 'extra-chain',
    list: 'extra',
    n: 312,
    name: 'Chaîne du flambeur',
    rare: false,
    onHead: false,
    shape:
      '<path class="chain" d="M11.5 36.5q2 8.5 12.5 9.5 10.5-1 12.5-9.5"/>' +
      '<circle class="gold" cx="24" cy="46.5" r="4.6"/><circle class="medal" cx="24" cy="46.5" r="2"/>',
    pixels: {
      anchor: '',
      from: 9,
      rows: grid(`
        .y........y.
        ..y......y..
        ...yy..yy...
        ....yyyy....
        ....ywyy....`),
    },
  },
  {
    id: 'body-chip',
    list: 'body',
    n: 310,
    name: 'Jeton',
    rare: false,
    top: 14,
    feet: true,
    shape:
      '<circle cx="24" cy="31" r="17"/><circle class="ring" cx="24" cy="31" r="12.5"/>' +
      '<path class="notch" d="M21.9 14.1A17 17 0 0 1 26.1 14.1M34.5 17.6A17 17 0 0 1 37.4 20.5M40.9 28.9A17 17 0 0 1 40.9 33.1M37.4 41.5A17 17 0 0 1 34.5 44.4M26.1 47.9A17 17 0 0 1 21.9 47.9M13.5 44.4A17 17 0 0 1 10.6 41.5M7.1 33.1A17 17 0 0 1 7.1 28.9M10.6 20.5A17 17 0 0 1 13.5 17.6"/>',
    pixels: {
      top: 2,
      eye: 6,
      rows: grid(`
        ............
        ............
        ....wwww....
        ..########..
        .w########w.
        .##########.
        w##o####o##w
        w##o####o##w
        .##########.
        .w##o##o##w.
        ..###oo###..
        ....wwww....
        ..##....##..
        ..##....##..`),
    },
  },
  {
    id: 'body-card',
    list: 'body',
    n: 311,
    name: 'Carte',
    rare: false,
    top: 13,
    feet: true,
    shape:
      '<rect x="9" y="13" width="30" height="36" rx="4"/>' +
      '<path class="pip" d="M12.6 22.2l2.2-5.6 2.2 5.6M13.4 20.3h2.8M35.4 39.8l-2.2 5.6-2.2-5.6M34.6 41.7h-2.8"/>' +
      '<path class="suit" d="M14.8 23.6c-.9 1.1-2 1.8-2 2.8 0 .6.5 1 1 1 .4 0 .6-.1.8-.4l-.5 1.2h1.4l-.5-1.2c.2.3.4.4.8.4.5 0 1-.4 1-1 0-1-1.1-1.7-2-2.8zM33.2 38.4c-.9-1.1-2-1.8-2-2.8 0-.6.5-1 1-1 .4 0 .6.1.8.4l-.5-1.2h1.4l-.5 1.2c.2-.3.4-.4.8-.4.5 0 1 .4 1 1 0 1-1.1 1.7-2 2.8z"/>',
    pixels: {
      top: 2,
      eye: 6,
      rows: grid(`
        ............
        ............
        ..########..
        .#k########.
        .kkk#######.
        .##########.
        .##o####o##.
        .##o####o##.
        .##########.
        .###o##o###.
        .####oo####.
        .#######kkk.
        ..##....##..
        ..##....##..`),
    },
  },
  {
    id: 'body-slot',
    list: 'body',
    n: 312,
    name: 'Bandit manchot',
    rare: false,
    top: 14,
    feet: true,
    shape:
      '<path class="line" d="M39 37h3.5V20"/><circle class="lever" cx="42.5" cy="17.5" r="3.2"/>' +
      '<path class="gold" d="M18.5 14.5q5.5-6.5 11 0z"/>' +
      '<path d="M8 48V21q0-7 7-7h18q7 0 7 7v27z"/>',
    face:
      '<rect class="reels" x="12" y="23.5" width="24" height="13" rx="2.5"/>' +
      '<path class="reel-line" d="M20 24.5v11M28 24.5v11"/>' +
      '<g class="eyes"><ellipse cx="16.5" cy="30" rx="2.3" ry="3.2"/><ellipse cx="31.5" cy="30" rx="2.3" ry="3.2"/></g>' +
      '<path class="seven" d="M22 27.5h4l-2.4 5.5"/>' +
      '<path class="line" d="M19 42.5h10"/>',
    pixels: {
      top: 2,
      eye: 5,
      rows: grid(`
        ............
        ....yyyy...d
        .##########w
        .##########w
        .#kkkkkkkk#w
        .#kwwkkwwk#w
        .#kwwkkwwk#w
        .#kkkkkkkk#w
        .##########w
        .##########.
        .##oooooo##.
        .##########.
        ..##....##..
        ..##....##..`),
    },
  },
  { id: 'color-jackpot', list: 'color', n: 310, name: 'Jackpot', rare: true, value: '#2fdc8a', effect: 'jackpot' },
];
