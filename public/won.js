// @ts-check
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
// - `bonus`, optional, marks one of the variants that are close to impossible
//   to get: it is not needed to have found everything (lib/wardrobe.js
//   foundAll), and the editor does not count it;
// - the drawing is the one of the other entries of its list in avatars.js:
//   for an extra { onHead, shape, pixels: { anchor, from, left?, rows } },
//   for a body { top, feet, shape, face?, pixels: { top, eye, rows } }, for a
//   colour { value, effect? }. `shape` is drawn in the « Néon » style,
//   `pixels` in the « Pixel » one. An extra may also hang something behind
//   the body: `back` in « Néon », and `pixels.back` in « Pixel », placed as
//   its `rows` are, with `pixels.wind` the same rows in the wind, for the
//   two to take turns.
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

// One boxing glove, the left one, for the pair of gloves below: the right one is its mirror.
const GLOVE =
  '<path class="glove" d="M1.5 31.5C1.5 27.5 4 26 7 26s5.5 1.6 5.5 5.2c0 2.6-1.2 4.4-2.6 5.6H3.8C2.3 35.6 1.5 33.8 1.5 31.5z"/>' +
  '<path class="glove-line" d="M11.6 31.4q-2.8-.6-4 2.2M4.2 28.6q1.4-1 3-.9"/>' +
  '<rect class="glove-cuff" x="3.2" y="36" width="6.8" height="4.4" rx="1.2"/>';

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
  { id: 'clawd-gold', list: 'body', n: 301, name: 'Claw’d doré', rare: true, bonus: true, ...CLAWD, color: { value: '#ffd34d', effect: 'gold' } },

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
  // The colour of the mirror ball of the game hall: facets of light that sweep over it.
  { id: 'color-disco', list: 'color', n: 320, name: 'Disco', rare: true, value: '#c86bff', effect: 'disco' },

  // A small alien, out of the saucer that crashed on the moon: a wide skull
  // that narrows to a small chin, two big slanted eyes, and two antennae that
  // leave from the temples, so that a hat still sits between them. It takes
  // the colour of its owner.
  {
    id: 'body-alien',
    list: 'body',
    n: 320,
    name: 'Alien',
    rare: true,
    top: 13,
    feet: true,
    shape:
      '<path class="line" d="M15 19.5Q10 15.5 8 9M33 19.5Q38 15.5 40 9"/>' +
      '<circle class="solid" cx="7.5" cy="7.5" r="2.6"/><circle class="solid" cx="40.5" cy="7.5" r="2.6"/>' +
      '<path d="M24 47.5C17.5 47.5 9 40 8 30.5 7 20 14.5 13 24 13s17 7 16 17.5C39 40 30.5 47.5 24 47.5z"/>',
    face:
      '<g class="eyes"><path d="M21.5 33C16.5 33.5 12 30 11.5 25 16.5 24.8 21 28 21.5 33zM26.5 33C31.5 33.5 36 30 36.5 25 31.5 24.8 27 28 26.5 33z"/>' +
      '<path class="ink" d="M20.2 31.4C18 31.4 16.4 29.9 16 28 18.2 28.2 19.8 29.5 20.2 31.4zM27.8 31.4C30 31.4 31.6 29.9 32 28 29.8 28.2 28.2 29.5 27.8 31.4z"/></g>' +
      '<path class="line" d="M22 40.5q2 1.2 4 0"/>',
    pixels: {
      top: 3,
      eye: 6,
      rows: grid(`
        ##........##
        ##........##
        ..#......#..
        ...######...
        ..########..
        .##########.
        .#oo####oo#.
        .#ooo##ooo#.
        .##oo##oo##.
        ..########..
        ...##oo##...
        ....####....
        ..##....##..
        ..##....##..`),
    },
  },

  // A bobble hat, as worn on the slopes: a red knit dome with its ribs, a
  // white cuff turned up, and a white pompom on top.
  {
    id: 'extra-bobble',
    list: 'extra',
    n: 322,
    name: 'Bonnet à pompon',
    rare: true,
    onHead: true,
    shape:
      '<path class="knit" d="M12.5 13Q12.5 4 24 4t11.5 9z"/>' +
      '<path class="knit-rib" d="M18.5 12.5Q18.5 7 21 5M24 12.5V4.5M29.5 12.5Q29.5 7 27 5"/>' +
      '<rect class="cuff" x="10.5" y="11.5" width="27" height="6" rx="2.6"/>' +
      '<circle class="pompom" cx="24" cy="3.2" r="3.8"/>',
    pixels: {
      anchor: 'top',
      from: -2,
      rows: grid(`
        .....ww.....
        ....wwww....
        ...dddddd...
        ..dddddddd..
        ..dddddddd..
        ..wwwwwwww..`),
    },
  },

  // The cap of a ticket inspector, out of the vending machine of the metro: a
  // navy crown wider at the top than its band, a gold badge on the front, and
  // a black peak over the eyes. Its pixels use n for the navy (avatars.js).
  {
    id: 'extra-cap',
    list: 'extra',
    n: 323,
    name: 'Casquette de contrôleur',
    rare: true,
    onHead: true,
    shape:
      '<path class="cap-crown" d="M10 8.5Q24 2 38 8.5L34.5 13h-21z"/>' +
      '<rect class="cap-band" x="13" y="12.5" width="22" height="3.6" rx="1"/>' +
      '<path class="cap-peak" d="M12.5 16.2Q24 21.5 35.5 16.2Q24 18.4 12.5 16.2z"/>' +
      '<path class="cap-badge" d="M24 4.8l2.6 1.5v2.9L24 10.8l-2.6-1.6V6.3z"/>',
    pixels: {
      anchor: 'top',
      from: -2,
      rows: grid(`
        .nnnnnnnnnn.
        .nnnnyynnnn.
        ..nnnnnnnn..
        ..kkkkkkkk..
        ...kkkkkk...`),
    },
  },

  // The cape, for whoever has found everything else (lib/wardrobe.js
  // foundAll): deep crimson, it hangs behind the body from the shoulders,
  // whose points it rounds, down to the heels, and sways; in pixels it takes
  // turns with itself in the wind. Nothing of it in front: no clasp that
  // could pass for a third eye. Its pixels use v for its crimson, besides the
  // paints of avatars.js.
  {
    id: 'extra-cape',
    list: 'extra',
    n: 325,
    name: 'Cape',
    rare: true,
    onHead: false,
    back:
      '<g class="cape-sway"><path class="cape" d="M13 22.5C9 23.5 5.5 25.5 5.5 29C4 36 3 44 2.5 51Q7.5 48.8 12.5 51.2Q18.2 48.8 24 51.2Q29.8 48.8 35.5 51.2Q40.5 48.8 45.5 51C45 44 44 36 42.5 29C42.5 25.5 39 23.5 35 22.5z"/>' +
      '<path class="cape-fold" d="M7.5 37Q6 43.5 6.6 49M40.5 37Q42 43.5 41.4 49"/></g>',
    shape: '',
    pixels: {
      anchor: '',
      from: 7,
      left: -2,
      rows: [],
      back: grid(`
        ..vvvvvvvvvvvv..
        ..vvvvvvvvvvvv..
        .vvvvvvvvvvvvvv.
        .vvvvvvvvvvvvvv.
        vvvvvvvvvvvvvvvv
        vvvvvvvvvvvvvvvv`),
      wind: grid(`
        ..vvvvvvvvvvvv..
        .vvvvvvvvvvvvvv.
        .vvvvvvvvvvvvvv.
        vvvvvvvvvvvvvvvv
        vvvvvvvvvvvvvvvv
        .vvvvvvvvvvvvvv.`),
    },
  },

  // A full-face motorbike helmet, from the motorbike of the expressway: a red
  // shell with a white stripe over the top, and a dark visor across the eyes,
  // which still show through it, with a glint of light. It is laid on the
  // eyes rather than on the top of the head, so that the visor is where the
  // eyes are on every body, and covers the mouth with its chin bar.
  {
    id: 'extra-helmet',
    list: 'extra',
    n: 324,
    name: 'Casque de moto',
    rare: false,
    onHead: false,
    shape:
      '<path class="helmet" fill-rule="evenodd" d="M6.5 30C6.5 15.5 14 8 24 8s17.5 7.5 17.5 22l-.8 7q-1 5.5-6.7 6H14q-5.7-.5-6.7-6zM12 24q0-3 3-3h18q3 0 3 3v8.5q0 2.5-2.5 2.5h-19Q12 35 12 32.5z"/>' +
      '<path class="helmet-stripe" d="M24 8.8v11"/>' +
      '<path class="helmet-visor" d="M12 24q0-3 3-3h18q3 0 3 3v8.5q0 2.5-2.5 2.5h-19Q12 35 12 32.5z"/>' +
      '<path class="helmet-glint" d="M31.8 22.8l-5.4 10.8"/>' +
      '<circle class="helmet-pivot" cx="9.6" cy="27.5" r="1.5"/><circle class="helmet-pivot" cx="38.4" cy="27.5" r="1.5"/>' +
      '<path class="helmet-vent" d="M19.5 39h9"/>',
    pixels: {
      anchor: 'eye',
      from: 1,
      rows: grid(`
        ....dwwd....
        ..dddwwddd..
        .ddddwwdddd.
        .dddddddddd.
        ddkkkkkkkkdd
        ddkwkkkkwkdd
        ddkwkkkkwkdd
        ddkkkkkkkkdd
        .dddddddddd.
        ..dddddddd..`),
    },
  },

  // A lucky cat, as the one of the noodle bar: a cat that sits up, one white
  // paw raised in front of its ear, its pads showing, a red collar and a
  // gold coin on its belly. It is always gold, and shimmers as the colour « Or » does.
  {
    id: 'body-maneki',
    list: 'body',
    n: 321,
    name: 'Maneki doré',
    rare: true,
    bonus: true,
    top: 16,
    feet: true,
    color: { value: '#ffd34d', effect: 'gold' },
    shape:
      '<path d="M8 30v-8l3-14 10 8h6l10-8 3 14v13a13 13 0 0 1-13 13h-6a13 13 0 0 1-13-13z"/>' +
      '<rect class="maneki-paw" x="33" y="11" width="11" height="25" rx="5.5" transform="rotate(-6 38.5 36)"/>' +
      '<path class="maneki-pad" d="M38.2 16.5h.1M35.8 18.6h.1M40.6 18.4h.1"/>' +
      '<path class="maneki-collar" d="M12 41q12 5.5 24 0"/>' +
      '<ellipse class="medal" cx="24" cy="46.3" rx="3.4" ry="2.5"/>',
    pixels: {
      top: 4,
      eye: 6,
      rows: grid(`
        ............
        ........wdw.
        .#......www.
        .##.....www.
        .#######www.
        .########w#.
        .##o####o##.
        .##o####o##.
        .##########.
        .####oo####.
        .dddddddddd.
        ..##dyyd##..
        ..##....##..
        ..##....##..`),
    },
  },

  // A pair of boxing gloves, from the ring of the pit, held up at the sides
  // as a boxer keeps their guard: red mitts, a thumb, and a white cuff.
  {
    id: 'extra-gloves',
    list: 'extra',
    n: 320,
    name: 'Gants de boxe',
    rare: false,
    onHead: false,
    shape:
      GLOVE +
      `<g transform="matrix(-1 0 0 1 48 0)">${GLOVE}</g>`,
    pixels: {
      anchor: '',
      from: 6,
      left: -2,
      rows: grid(`
        .dd..........dd.
        dwdd........ddwd
        dddd........dddd
        ddd..........ddd
        www..........www`),
    },
  },
  // A box of popcorn from the snack stand of the drive-in, worn upside down
  // as a hat: red and white stripes that narrow to its bottom, up in the air,
  // and popcorn spilling from under it, onto the head and down the sides.
  {
    id: 'extra-popcorn',
    list: 'extra',
    n: 321,
    name: 'Cornet de pop-corn',
    rare: true,
    onHead: true,
    shape:
      '<path class="pop-box" d="M12.5 14.5L17 1h14l4.5 13.5z"/>' +
      '<path class="pop-stripe" d="M17 1h2.8l-2.7 13.5h-4.6zM22.6 1h2.8l.9 13.5h-4.6zM28.2 1H31l4.5 13.5h-4.6z"/>' +
      '<path class="pop-rim" d="M12.5 14.5L17 1h14l4.5 13.5z"/>' +
      '<g class="pop-corn"><circle cx="10.2" cy="15.4" r="1.9"/><circle cx="12.6" cy="14.4" r="1.6"/><circle cx="13" cy="16.8" r="1.7"/>' +
      '<circle cx="37.8" cy="15.4" r="1.9"/><circle cx="35.4" cy="14.4" r="1.6"/><circle cx="35" cy="16.8" r="1.7"/>' +
      '<circle cx="21" cy="15.6" r="1.5"/><circle cx="27.4" cy="15.8" r="1.5"/>' +
      '<circle cx="7.2" cy="20.8" r="1.4"/><circle cx="8.6" cy="19.8" r="1.3"/><circle cx="40.8" cy="22.6" r="1.4"/><circle cx="39.5" cy="21.7" r="1.3"/></g>',
    pixels: {
      anchor: 'top',
      from: -2,
      rows: grid(`
        ....dwdw....
        ....dwdw....
        ...wdwdwd...
        ...wdwdwd...
        ..dwdwdwdw..
        .ywy....ywy.
        w..........y`),
    },
  },
];
