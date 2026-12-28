// @ts-check
// Everyone who has the page open gets a small character that strolls along the
// bottom of the screen. It shows what its owner does: emojis float up from
// it, it dances, says a few words, sends gifts to the others, high-fives
// them, challenges them to a game, and announces the sounds its owner plays
// for the room. Each browser
// chooses its own: the choice is kept in this browser and sent with every
// poll, so the server only passes it on.
//
// A look is { name, style, color, body, extra }: a typed name and four numbers
// that point into the lists below. Each body and each accessory is drawn
// twice, once per style: as glowing outlines, and as pixels. The lists below
// hold the choices open to all (OPEN, in won.js); most of the others are won
// rather than chosen: those are in won.js, and the editor offers them to
// whoever the server says owns them.
// Where they walk is the same on every screen: see paths.js. Someone under a
// mishap (mishaps.js) is marked with it, for the sheet of what caused it to
// draw over their head, and may have to stand still until it ends.

import { answer } from './effects.js';
import { mishapKind } from './mishaps.js';
import { legAt, spotAt } from './paths.js';
import { BOARD, play } from './sounds.js';
import { OPEN, WON, WON_ITEMS } from './won.js';

/** Turns a drawing made of lines of characters into its rows. */
const grid = (text) => text.trim().split(/\s+/);

const COLORS = [
  { name: 'Rose', value: '#ff4fa3' },
  { name: 'Cyan', value: '#3df0e0' },
  { name: 'Jaune', value: '#ffe066' },
];

// The choices open to all, at their numbers: OPEN in won.js says how many each
// list has, and the others of the same numbers on (won.js) are drawn the same way.
// Outlines are drawn in a box of 48 by 56, feet on the ground at y = 54; `top`
// is where the head ends, for what sits on it.
// Pixels are a grid of 12 by 14: # is the body, o a hole for an eye or the
// mouth. `top` and `eye` are the rows where the head and the eyes start.
const BODIES = [
  {
    name: 'Rond',
    top: 14,
    feet: true,
    shape: '<rect x="8" y="14" width="32" height="34" rx="16"/>',
    pixels: {
      top: 3,
      eye: 6,
      rows: grid(`
        ............
        ............
        ............
        ...######...
        ..########..
        .##########.
        .##o####o##.
        .##o####o##.
        .##########.
        .###o##o###.
        ..###oo###..
        ...######...
        ..##....##..
        ..##....##..`),
    },
  },
  {
    name: 'Robot',
    top: 16,
    feet: true,
    shape: '<rect x="8" y="16" width="32" height="32" rx="7"/>',
    pixels: {
      top: 3,
      eye: 5,
      rows: grid(`
        ............
        ............
        ............
        .##########.
        .##########.
        .#oo####oo#.
        .#oo####oo#.
        .##########.
        .##########.
        .##oooooo##.
        .##########.
        .##########.
        ..##....##..
        ..##....##..`),
    },
  },
];

// Outlines are drawn for a head that ends at y = 14; `onHead` ones are moved
// to fit each body.
// Pixels are drawn for a head that starts at row 3 and eyes at row 6, from row
// `from` down, and follow the `anchor`. w is white, y gold, k black, c the
// colour of the body.
const EXTRAS = [
  { name: 'Rien', onHead: false, shape: '', pixels: { anchor: '', from: 0, rows: [] } },
  {
    name: 'Casque audio',
    onHead: true,
    shape:
      '<path class="line band" d="M8 31v-5a16 16 0 0 1 32 0v5"/><rect class="solid" x="3" y="27" width="7" height="11" rx="3"/><rect class="solid" x="38" y="27" width="7" height="11" rx="3"/>',
    pixels: {
      anchor: 'top',
      from: 2,
      rows: grid(`
        ..wwwwwwww..
        ............
        ............
        c..........c
        c..........c
        c..........c`),
    },
  },
];

// The accessory « Couronne » is the host's alone, the owner of the page: the
// server passes it on for them only. Its number stays the one it had among
// the open choices; the same in lib/room.js.
const HOST_EXTRA = 4;
const HOST_CROWN = {
  name: 'Couronne',
  onHead: true,
  shape: '<path class="gold" d="M14 15V5l5.5 5L24 3l4.5 7L34 5v10z"/>',
  pixels: {
    anchor: 'top',
    from: 0,
    rows: grid(`
      ..y.y..y.y..
      ..yyyyyyyy..
      ..yyyyyyyy..`),
  },
};

const FEET =
  '<rect class="foot foot-l" x="13" y="46" width="9" height="8" rx="3.5"/><rect class="foot foot-r" x="26" y="46" width="9" height="8" rx="3.5"/>';
const FACE =
  '<g class="eyes"><ellipse cx="18" cy="30" rx="2.6" ry="3.4"/><ellipse cx="30" cy="30" rx="2.6" ry="3.4"/></g><path class="line" d="M20 38q4 3.5 8 0"/>';

// A body can bring its own `face`: the others share this one. What an
// accessory hangs behind the body (`back`, won.js) is drawn first.
function neonDrawing(look) {
  const body = entry('body', look.body);
  const extra = entry('extra', look.extra);
  const lift = extra.onHead ? body.top - 14 : 0;
  const back = extra.back ? `<g class="back" transform="translate(0 ${lift})">${extra.back}</g>` : '';
  return (
    `<svg class="sprite" viewBox="0 0 48 56" aria-hidden="true">${back}${body.feet ? FEET : ''}` +
    `<g class="body">${body.shape}</g>${body.face ?? FACE}<g transform="translate(0 ${lift})">${extra.shape}</g></svg>`
  );
}

// Which paint each character of a pixel drawing stands for. The paints are
// laid one over the other in this order. r and e are the robot's: its
// beacon, and its eyes, which the style sheet moves. g and d are the green
// and the red of the casino's pieces, n the navy of the inspector's cap, v the
// crimson of the cape (won.js).
const PAINTS = {
  '#': 'px-body',
  c: 'px-body',
  o: 'px-dark',
  k: 'px-dark',
  w: 'px-white',
  e: 'px-eye',
  y: 'px-gold',
  r: 'px-beacon',
  g: 'px-green',
  d: 'px-red',
  n: 'px-navy',
  v: 'px-cape',
};

/** The paths of pixel drawings laid one over the other: `layers` are [rows, from row, left column]. */
function painted(layers) {
  const paths = Object.fromEntries(Object.values(PAINTS).map((paint) => [paint, '']));
  for (const [rows, from, left = 0] of layers) {
    rows.forEach((line, row) => {
      [...line].forEach((mark, column) => {
        if (PAINTS[mark]) paths[PAINTS[mark]] += `M${(left + column) * 4} ${(from + row) * 4}h4v4h-4z`;
      });
    });
  }
  return Object.entries(paths)
    .map(([paint, d]) => (d ? `<path class="${paint}" d="${d}"/>` : ''))
    .join('');
}

// What an accessory hangs behind the body (`back`, won.js) is painted first;
// with rows in the `wind`, the two take turns (style.css).
function pixelDrawing(look) {
  const body = entry('body', look.body).pixels;
  const extra = entry('extra', look.extra).pixels;
  const shift = extra.anchor ? body[extra.anchor] - (extra.anchor === 'top' ? 3 : 6) : 0;
  const from = extra.from + shift;
  const back = extra.back ? `<g class="back${extra.wind ? ' still' : ''}">${painted([[extra.back, from, extra.left]])}</g>` : '';
  const wind = extra.wind ? `<g class="back wind">${painted([[extra.wind, from, extra.left]])}</g>` : '';
  const front = painted([[body.rows, 0], [extra.rows, from, extra.left]]);
  return `<svg class="sprite pixel" viewBox="0 0 48 56" shape-rendering="crispEdges" aria-hidden="true">${back}${wind}${front}</svg>`;
}

const STYLES = [
  { name: 'Néon', draw: neonDrawing },
  { name: 'Pixel', draw: pixelDrawing },
];

const NAME_MAX = 16;
const STORE_KEY = 'sr_avatar';
const LISTS = { style: STYLES, color: COLORS, body: BODIES, extra: EXTRAS };

// Choices reserved to whoever holds a code: the server only passes them on for
// a visitor it knows as such, so that nobody else can wear them. They are
// numbered from 100 on. A colour can come with an effect, played by the
// style sheet.
const RESERVED = 100;
const RESERVED_LISTS = {
  style: [],
  color: [
    { name: 'Or', value: '#ffd34d', effect: 'gold' },
    { name: 'Arc-en-ciel', value: '#ff4fa3', effect: 'rainbow' },
  ],
  body: [
    {
      name: 'Diablotin',
      top: 14,
      feet: true,
      shape:
        '<path d="M13 21q-6-8 0-15 1 8 7 11zM35 21q6-8 0-15-1 8-7 11z"/><rect x="8" y="14" width="32" height="34" rx="16"/>',
      pixels: {
        top: 3,
        eye: 6,
        rows: grid(`
          ............
          .#........#.
          .##......##.
          ..########..
          ..########..
          .##########.
          .##o####o##.
          .##o####o##.
          .##########.
          .###o##o###.
          ..###oo###..
          ...######...
          ..##....##..
          ..##....##..`),
      },
    },
  ],
  extra: [
    {
      name: 'Auréole',
      onHead: true,
      shape: '<ellipse class="gold" cx="24" cy="6" rx="11" ry="3.5"/>',
      pixels: { anchor: 'top', from: 0, rows: grid('..yyyyyyyy..') },
    },
    {
      name: 'Ailes',
      onHead: false,
      shape:
        '<path class="wing" d="M9 36C1 34-3 24 1 13c5 3 8 9 8 23zM39 36c8-2 12-12 8-23-5 3-8 9-8 23z"/>',
      // Wider than the body: these rows start two squares to its left.
      pixels: {
        anchor: 'eye',
        from: 4,
        left: -2,
        rows: grid(`
          w..............w
          ww............ww
          www..........www
          .ww..........ww.
          ..w..........w..`),
      },
    },
  ],
};

// And the admin's, from 200 on: the server passes them on for the admin only,
// not for those who hold a code. One shape, a small robot that runs the
// place: the same family as the others, with an antenna whose light blinks,
// a visor its eyes sweep, bolts for ears and two small arms. The style sheet
// plays the beacon and the eyes, faster while the crowd dances.
const ADMIN_ONLY = 200;
const ADMIN_LISTS = {
  style: [],
  color: [],
  body: [
    {
      name: 'Petit robot',
      top: 16,
      feet: true,
      shape:
        '<path class="line arm arm-l" d="M10 38q-5 .5-6.5 6"/><path class="line arm arm-r" d="M38 38q5 .5 6.5 6"/>' +
        '<path class="line" d="M24 17V9"/><circle class="beacon" cx="24" cy="6.5" r="3.2"/>' +
        '<rect class="solid" x="4.5" y="26" width="4.5" height="10" rx="2"/><rect class="solid" x="39" y="26" width="4.5" height="10" rx="2"/>' +
        '<path d="M9 31a15 15 0 0 1 30 0v10a7 7 0 0 1-7 7H16a7 7 0 0 1-7-7z"/>',
      face:
        '<rect class="visor" x="12" y="24.5" width="24" height="10" rx="5"/>' +
        '<g class="eyes"><g class="scan"><rect x="15.5" y="27.5" width="5.5" height="4" rx="2"/><rect x="27" y="27.5" width="5.5" height="4" rx="2"/></g></g>' +
        '<path class="line" d="M19.5 40.5h9"/><path class="grille" d="M22.5 38.8v3.4M25.5 38.8v3.4"/>',
      pixels: {
        top: 2,
        eye: 6,
        rows: grid(`
          .....rr.....
          .....##.....
          ...######...
          ..########..
          .##########.
          ##oooooooo##
          ##oeeooeeo##
          ##oooooooo##
          .##########.
          .###oooo###.
          .##########.
          ###########.
          ..##....##..
          ..##....##..`).map((row, index) => (index === 11 ? '.##########.' : row)),
      },
    },
  ],
  extra: [],
};

// And the items won (won.js), from 300 on or at the numbers of the choices that
// were open to all before: the server passes them on for their owners only.
// Each one sits at its own number in the list of its field.
const WON_LISTS = { style: new Map(), color: new Map(), body: new Map(), extra: new Map() };
for (const item of WON_ITEMS) WON_LISTS[item.list].set(item.n, item);

/** What a number stands for in the list of a field: an open choice, a reserved one, one of the admin's, the host's crown, or one won. */
function entry(field, n) {
  if (WON_LISTS[field].has(n)) return WON_LISTS[field].get(n);
  if (field === 'extra' && n === HOST_EXTRA) return HOST_CROWN;
  if (n >= WON) return LISTS[field][0];
  if (n >= ADMIN_ONLY) return ADMIN_LISTS[field][n - ADMIN_ONLY] ?? LISTS[field][0];
  return (n >= RESERVED ? RESERVED_LISTS[field][n - RESERVED] : LISTS[field][n]) ?? LISTS[field][0];
}

/**
 * The drawing of a look, as SVG markup. It is put together from the constants
 * above only: the name a visitor typed never goes through here.
 */
function drawing(look) {
  return `<span class="skin">${entry('style', look.style).draw(look)}</span>`;
}

/** The colour a look is drawn in: the one chosen, or the one its body always has (won.js). */
function colorOf(look) {
  return entry('body', look.body).color ?? entry('color', look.color);
}

/** Gives an element the colour of a look, and the effect that goes with a reserved colour. */
function tint(node, look) {
  const color = colorOf(look);
  node.style.color = color.value;
  node.dataset.effect = color.effect ?? '';
}

function cleanName(name) {
  const plain = String(name ?? '').replace(/\s+/g, ' ').trim();
  return [...plain].slice(0, NAME_MAX).join('').trim();
}

/** Brings any look, ours or someone else's, within what this page can draw. */
function tidy(look) {
  const pick = (field) => {
    const n = look[field];
    if (!Number.isInteger(n) || n < 0) return 0;
    if (WON_LISTS[field].has(n) || (field === 'extra' && n === HOST_EXTRA)) return n;
    if (n >= WON) return 0;
    if (n >= ADMIN_ONLY) return ADMIN_LISTS[field][n - ADMIN_ONLY] ? n : 0;
    if (n >= RESERVED) return RESERVED_LISTS[field][n - RESERVED] ? n : 0;
    return n < OPEN[field] ? n : 0;
  };
  return { name: cleanName(look.name), style: pick('style'), color: pick('color'), body: pick('body'), extra: pick('extra') };
}

/**
 * Whether this browser may wear choice `n` of `field`, as the server sees it:
 * a reserved one with a code, one of the admin's as the admin, the crown as
 * the host, an item won once it owns it.
 */
function mayWear(field, n) {
  if (WON_LISTS[field].has(n)) return owned.has(WON_LISTS[field].get(n).id);
  if (field === 'extra' && n === HOST_EXTRA) return host;
  if (n >= WON) return false;
  if (n >= ADMIN_ONLY) return admin;
  if (n >= RESERVED) return vip;
  return n < OPEN[field];
}

/** Someone who has not chosen yet still gets a character, the same on every screen, of the choices open to all. */
function defaultLook(key) {
  let n = 7;
  for (const char of key) n = (n * 31 + char.charCodeAt(0)) >>> 0;
  const pick = (field, bits) => bits % OPEN[field];
  return { name: '', style: pick('style', n >>> 17), color: pick('color', n), body: pick('body', n >>> 5), extra: pick('extra', n >>> 11) };
}

function readSaved() {
  try {
    // Nothing saved is null, which JSON.parse reads as null: no look yet.
    const saved = JSON.parse(/** @type {string} */ (localStorage.getItem(STORE_KEY)));
    return saved && typeof saved === 'object' ? tidy(saved) : null;
  } catch {
    return null;
  }
}

// Null until this browser has chosen.
let mine = readSaved();
let myKey = '';
// Whether the server knows this browser as holding a code for the reserved choices,
// and as the admin, for the admin's.
let vip = false;
let admin = false;
// And as the host, the owner of the page, who alone wears the crown.
let host = false;
// The ids of the items won that the server says this browser owns.
let owned = new Set();
// Whether it acts as the admin on the others: not while the admin looks at the page as everyone does.
let leading = false;
// Set once this browser has been dressed as the robot, the first time it was the admin.
const BOSS_KEY = 'sr_boss';
/** @typedef {{ at: number, kind: string, value: string, to?: string }} Act What someone's avatar did. */
/**
 * Someone present, as the server describes them: see `renderCrowd`.
 * @typedef {object} Person
 * @property {string} key
 * @property {boolean} [you]
 * @property {object | null} avatar
 * @property {boolean} [vip]
 * @property {boolean} [admin]
 * @property {boolean} [host]
 * @property {Act[]} acts
 * @property {number} jailed
 * @property {{ votes: number, needed: number, voted?: boolean } | null} [jail]
 * @property {{ kind: string, left: number, at: number } | null} [mishap]
 * @property {{ to: string, at: number, left: number }} [five]
 */
/**
 * What a poll says of the table of games (`game` of /api/queue): see api/queue.js.
 * @typedef {{ game?: string, phase?: string, free?: boolean, dare?: { by: string, to: string, at: number, left: number, you?: boolean } }} TableStamp
 */
/**
 * What `renderCrowd` is told besides the people: see there.
 * @typedef {{ dancing?: boolean, star?: string, gifts?: string[], dares?: { name: string, dare: string }[], table?: TableStamp | null,
 *   holdsCode?: boolean, runs?: boolean, leads?: boolean, hosts?: boolean, owns?: string[], chips?: number | null }} CrowdOptions
 */
/** @type {{ people: Person[] } & CrowdOptions} */
let lastCrowd = { people: [], dancing: false };
// What the page does when a look is saved, when a gift is picked for
// someone, when one arrives for this browser, when someone votes to send
// someone else to jail, when someone's sound plays, when this browser offers
// someone a high five or takes the one they offer, when the high five
// offered to this browser changes, when this browser challenges someone to a
// game or takes up the challenge of someone, and when the game offered to
// this browser changes.
/** @typedef {{ key: string, name: string, at: number, left: number, picture: HTMLElement }} Offer A high five offered to this browser. */
/** @typedef {Offer & { words: string }} Dare A game offered to this browser: `words` follow « te défie », as in « en duel ». */
/**
 * @type {{
 *   changed: () => void,
 *   give: (key: string, emoji: string) => void,
 *   gifted: (name: string, emoji: string) => void,
 *   jail: (key: string, free: boolean) => void,
 *   sounded: (name: string, person: { key: string, you: boolean, avatar: object | null }) => void,
 *   five: (key: string) => void,
 *   clap: (key: string) => void,
 *   offered: (offer: Offer | null) => void,
 *   dare: (key: string, game: string) => void,
 *   accept: (key: string) => void,
 *   dared: (dare: Dare | null) => void,
 * }}
 */
let on = { changed() {}, give() {}, gifted() {}, jail() {}, sounded() {}, five() {}, clap() {}, offered() {}, dare() {}, accept() {}, dared() {} };

/** The header that carries this browser's look with a poll. */
export function avatarHeader() {
  return mine ? { 'x-avatar': encodeURIComponent(JSON.stringify(mine)) } : {};
}

/**
 * A name as the server keeps it: one line, without control characters nor
 * anything that reverses the reading order, NAME_MAX characters at most. ''
 * when nothing is left of it.
 */
export function plainName(name) {
  return cleanName(
    String(name ?? '')
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .replace(/[\p{Cc}‪-‮⁦-⁩]/gu, ''),
  );
}

/** Whether this browser has given its avatar a name the others can read. */
export function hasName() {
  return Boolean(plainName(mine?.name));
}

/**
 * Gives this browser's avatar the name `name`, the way the editor saves it,
 * the rest of the look kept: the one it already wears, chosen or drawn for it.
 */
export function nameMe(name) {
  wearLook({ ...(mine ?? defaultLook(myKey)), name: plainName(name) });
}

/** A picture of this browser's own character, as big as its container. */
export function myPortrait() {
  return portrait({ key: myKey, you: true, avatar: null });
}

/**
 * A picture of this browser's own character, as the others see it, wearing
 * choice `n` of `field` in place of its own: how a piece would look on it.
 */
export function myPortraitWith(field, n) {
  return portrait({ key: myKey, you: false, avatar: { ...myLook(), [field]: n } });
}

/** The character of the person whose key is `key` says `words` in a bubble, when they are on the floor. */
export function speakAs(key, words) {
  const walker = walkers.get(key);
  if (walker) speak(walker, words);
}

/**
 * This browser's look as the others get it: what it may not wear, or no
 * longer, gives way to the first choice. The browser keeps the choice: it
 * comes back if the right to it does.
 */
function myLook() {
  const look = mine ?? defaultLook(myKey);
  const kept = (field) => (mayWear(field, look[field]) ? look[field] : 0);
  return { ...look, style: kept('style'), color: kept('color'), body: kept('body'), extra: kept('extra') };
}

// --- The crowd -----------------------------------------------------------------

const crowd = /** @type {HTMLDivElement} */ (document.getElementById('crowd'));
const button = /** @type {HTMLButtonElement} */ (document.getElementById('avatar-button'));
const walkers = new Map(); // person key -> { key, node, tag, figure, look, shown, heard, x, y, timer, jailed }
// The jail, at the left end of the floor: those the others voted out stand in it, behind bars.
const cell = document.createElement('div');
cell.className = 'cell';
cell.hidden = true;
crowd.append(cell);
// The width the jail takes from the floor, in pixels: the others walk beside it.
let cellWidth = 0;
// The server's clock minus this one, in ms: the crowd walks to the server's time, the same on every screen.
let clockOffset = 0;
// Whether the crowd is already on this screen: until then, what people did is not played back.
let drawn = false;
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

const DEPTH = 18; // how far up the screen they may wander, in pixels
const ROOM = 44; // width kept for one character
const EDGE = 34; // how far they stay from the sides, so that their name is not cut off
const FLOAT_MS = 4200; // no reaction takes longer than this to float away
const SPEECH_MS = 4000; // how long a few words stay up: the length of their animation
// A character freed from a mishap hurries back to its walk at this many pixels a
// second, for this long at least and at most.
const UNSTICK_SPEED = 160;
const UNSTICK_MS = { least: 600, most: 3000 };
// The dance moves this page knows, and how long each one lasts.
const MOVES = { spin: 900, jump: 800, wave: 1200 };
// What floats up from an avatar when its owner votes to skip, adds a track or pauses the music.
const DEEDS = {
  skip: ['👎'],
  add: ['🎵', '🎶', '🎵'],
  bump: ['⏫', '🎵'],
  remove: ['🗑️'],
  pause: ['⏸️'],
  play: ['▶️'],
  jail: ['🚔'],
  jailed: ['🚨'],
};
// What is heard with some of them.
const DEED_SOUNDS = { bump: 'whoosh', skip: 'trombone', jailed: 'siren' };
// What floats up from the admin's, and from someone the admin lets out of jail.
DEEDS.pass = ['⏭️'];
DEEDS.clear = ['🧹'];
DEEDS.freed = ['🔓', '🎉'];
// And from whoever takes the room somewhere with the map.
DEEDS.travel = ['🗺️', '📍'];
// And from whoever has just found an item to wear.
DEEDS.found = ['✨', '🎁', '✨'];
Object.assign(DEED_SOUNDS, { pass: 'scratch', clear: 'whoosh', freed: 'tada', travel: 'whoosh' });
// Over the head of the host, the owner of the page: nobody else's.
const CROWN =
  '<svg viewBox="0 0 24 16" aria-hidden="true"><path d="M2 14V4l5.5 4.5L12 1l4.5 7.5L22 4v10z"/><circle cx="12" cy="10" r="1.6"/></svg>';
// Slots in the jail: from its left wall, one character after the other.
const CELL_PAD = 8;
// As many people sending a 🔥 within these few seconds make the whole crowd jump.
const HYPE = { people: 3, withinMs: 8000, restMs: 12_000 };
let hypedAt = 0;
// Two characters who high-five meet this far apart, from the left of one to the left of
// the other, in pixels: their hands touch. They walk to each other at this many pixels a
// second, for this long at least and at most, then stand together this long.
const FIVE = { gap: 40, speed: 520, least: 350, most: 850, hold: 800 };
// The high five offered to this browser that the page shows: '<key> <at>', '' for none.
let offerShown = '';
// The high fives this browser took, as '<key> <at>': no longer offered here, whatever a poll says.
const taken = new Set();
// The game offered to this browser that the page shows: '<key> <at>', '' for none.
let dareShown = '';
// The games this browser took up, as '<key> <at>': no longer offered here, whatever a poll says.
const takenDares = new Set();
// Sounds that arrive with the same poll keep the gaps they were played with,
// cut down to this: a page that polls seldom does not drag them out.
const SOUND_GAP_MS = 1500;

/**
 * Draws the people present: [{ key, you, avatar, vip, admin, host, acts, jailed, jail, mishap }],
 * `avatar` being a look or null, `acts` what their avatar did lately:
 * [{ at, kind, value, to }], `jailed` the seconds they still spend in jail,
 * `jail` where the vote to send them there stands, and `mishap` the one they
 * are under, if any: { kind, left, at }.
 * They dance on the spot while `dancing` is true, and the one whose key is
 * `star` is in the spotlight: the track that is playing is theirs. `gifts`
 * are the emojis that can be sent to someone with a click on their character,
 * and `dares` the games they can be challenged to there, [{ name, dare }];
 * `table` is what the poll says of the table of games, null while it is free.
 * `holdsCode` is whether the server lets this browser wear the reserved choices,
 * `runs` whether it knows this browser as the admin, and `leads` whether the
 * admin's ways with the others are offered (not in the admin's classic view).
 * `hosts` is whether it knows this browser as the host, the owner of the page.
 * `owns` lists the ids of the items won this browser owns, and `chips` is the
 * count of its purse, null without one.
 * Returns true when someone else's avatar did something lately.
 * @param {Person[]} people
 * @param {CrowdOptions} [options]
 * @returns {boolean}
 */
export function renderCrowd(
  people,
  { dancing = false, star = '', gifts = [], dares = [], table = null, holdsCode = false, runs = false, leads = runs, hosts = false, owns = [], chips = null } = {},
) {
  lastCrowd = { people, dancing, star, gifts, dares, table, holdsCode, runs, leads, hosts, owns, chips };
  crowd.classList.toggle('dancing', dancing);
  vip = holdsCode || runs;
  admin = runs;
  leading = leads;
  owned = new Set(owns);
  host = hosts;
  offerChoices(chips);

  let lively = false;
  const present = new Set();
  const sounds = [];
  const playBack = drawn;
  drawn = people.length > 0;
  const prisoners = people.filter((person) => person.jailed > 0);
  const width = prisoners.length ? CELL_PAD * 2 + prisoners.length * ROOM : 0;
  cell.hidden = !prisoners.length;
  cell.style.width = `${width}px`;
  const widthChanged = width !== cellWidth;
  cellWidth = width;
  // Known before anyone is drawn: who offers a high five to this browser is marked.
  myKey = people.find((person) => person.you)?.key ?? myKey;
  for (const person of people) {
    present.add(person.key);
    const known = walkers.get(person.key);
    const walker = known ?? arrive(person.key);
    dress(walker, lookOf(person), person.you);
    walker.node.classList.toggle('star', person.key === star);
    walker.node.classList.toggle('host', Boolean(person.host));
    walker.node.classList.toggle('admin', Boolean(person.admin));
    wanted(walker, person.jailed > 0 ? null : person.jail);
    jail(walker, prisoners.indexOf(person));
    suffer(walker, person.mishap);
    raise(walker, person.five);

    const fresh = person.acts.filter((done) => done.at > walker.heard);
    if (!fresh.length) continue;
    // Not empty: see the line above.
    walker.heard = /** @type {Act} */ (fresh.at(-1)).at;
    // One's own are shown on the spot, without waiting for the server; but
    // being taken to jail is the others' doing, and so is a high five taken.
    if (person.you) {
      if (known) for (const done of fresh) if (done.value === 'jailed' || done.kind === 'five') perform(walker, done);
      continue;
    }
    lively = true;
    // The page has just opened: what people did before is not played back. Someone
    // who arrives later is heard, a sound played as they came in included.
    if (!known && !playBack) continue;
    fresh.forEach((done, i) => {
      if (done.kind === 'sound') sounds.push({ walker, done });
      else setTimeout(() => perform(walker, done), i * 400);
    });
  }
  playInTurn(sounds);
  for (const [key, walker] of walkers) {
    if (!present.has(key)) leave(key, walker);
  }
  // The floor got wider or narrower: everyone free walks on from where they are on every screen.
  if (widthChanged) for (const walker of walkers.values()) if (!walker.jailed) follow(walker);
  if (lively) cheerTogether(people);
  if (admin && myKey) dressAsBoss();
  offerToMe(people);
  dareToMe(people, table);

  button.hidden = !people.some((person) => person.you);
  // Drawn again only when this browser's look changes, not at each poll.
  const mini = /** @type {HTMLSpanElement} */ (document.getElementById('avatar-mini'));
  const look = myLook();
  const shown = JSON.stringify(look);
  if (mini.dataset.shown !== shown) {
    mini.dataset.shown = shown;
    tint(mini, look);
    mini.innerHTML = drawing(look);
  }
  return lively;
}

/**
 * The first time this browser is the admin, its character becomes the robot,
 * the rest of its look kept. Once only: the admin is free to change it after.
 */
function dressAsBoss() {
  try {
    if (localStorage.getItem(BOSS_KEY)) return;
    mine = tidy({ ...(mine ?? defaultLook(myKey)), body: ADMIN_ONLY });
    localStorage.setItem(STORE_KEY, JSON.stringify(mine));
    localStorage.setItem(BOSS_KEY, '1');
  } catch {
    // Storage is blocked: the robot is not forced at every page view either.
    return;
  }
  // The others see it with the next poll: do not wait for it.
  setTimeout(() => on.changed());
}

/** Plays the sounds that came with a poll, everyone's together, in the order and about the rhythm they were played. */
function playInTurn(sounds) {
  sounds.sort((a, b) => a.done.at - b.done.at);
  let delay = 0;
  sounds.forEach(({ walker, done }, i) => {
    if (i) delay += Math.min(SOUND_GAP_MS, done.at - sounds[i - 1].done.at);
    setTimeout(() => perform(walker, done), delay);
  });
}

/** Makes this browser's own character do something: see `perform`. */
export function actAsMe(kind, value, to) {
  const walker = walkers.get(myKey);
  if (walker) perform(walker, { kind, value, to });
}

/** The look of a person, { key, you, avatar }: ours, theirs, or the one drawn for those who have not chosen. */
function lookOf(person) {
  if (person.you && mine) return myLook();
  return person.avatar ? tidy(person.avatar) : defaultLook(person.key);
}

/**
 * What `portrait(person)` would draw, as a string: the same for two people who
 * look the same here. A picture drawn for one key can stay for as long as it holds.
 */
export function lookKey(person) {
  return JSON.stringify(lookOf(person));
}

/** A small picture of the character of a person, { key, you, avatar }, in their colour. */
export function portrait(person) {
  const look = lookOf(person);
  const picture = document.createElement('span');
  picture.className = 'mini';
  tint(picture, look);
  picture.innerHTML = drawing(look);
  return picture;
}

function arrive(key) {
  const node = document.createElement('div');
  node.className = 'walker';
  // Keeps them from dancing all in step.
  node.style.setProperty('--offset', `${(-Math.random()).toFixed(2)}s`);
  const crown = document.createElement('span');
  crown.className = 'crown';
  crown.innerHTML = CROWN;
  const wanted = document.createElement('span');
  wanted.className = 'wanted';
  wanted.hidden = true;
  // Raised over the head while they offer someone a high five.
  const hand = document.createElement('span');
  hand.className = 'five-hand';
  hand.textContent = '✋';
  hand.hidden = true;
  const tag = document.createElement('span');
  tag.className = 'tag';
  const figure = document.createElement('span');
  figure.className = 'figure';
  // Every pointer goes through to what is under it: see `walkerAt`.
  figure.style.pointerEvents = 'none';
  // What a mishap draws over the head: in the figure, so that it follows every jump.
  const overlay = document.createElement('span');
  overlay.className = 'mishap';
  overlay.hidden = true;
  overlay.setAttribute('aria-hidden', 'true');
  node.append(crown, wanted, hand, tag, figure);

  const walker = {
    key, node, tag, figure, wanted, overlay, look: null, shown: '', heard: 0, x: 0, y: 0, timer: 0, jailed: false,
    // The mishap shown, as '<kind> <when it began>', and when a stuck one began: null while free to walk.
    mishap: '', stuckAt: null, mishapTimer: 0,
    // The high five it offers, as '<to> <at>', '' for none; and the one it is clapping, null when none.
    hand, five: '', offer: null, fiveTimer: 0, clapping: null,
  };
  crowd.append(node);
  walkers.set(key, walker);
  follow(walker);
  return walker;
}

/** Puts a character behind bars, in slot `slot` of the jail; a slot of -1 lets it out. */
function jail(walker, slot) {
  const jailed = slot >= 0;
  walker.node.classList.toggle('jailed', jailed);
  if (!jailed) {
    if (walker.jailed) {
      walker.jailed = false;
      follow(walker);
    }
    return;
  }
  walker.jailed = true;
  clearTimeout(walker.timer);
  walker.node.classList.remove('walking');
  walker.node.style.transitionDuration = '0.6s';
  walker.node.style.transform = `translate(${CELL_PAD + slot * ROOM}px, 0)`;
  walker.node.style.zIndex = '1';
}

/** Over the head of someone the others vote to send to jail: how many votes, out of how many needed. */
function wanted(walker, tally) {
  if (walker.wanted.hidden !== !tally) walker.wanted.hidden = !tally;
  const words = tally && `🚔 ${tally.votes}/${tally.needed}`;
  if (words && walker.wanted.textContent !== words) walker.wanted.textContent = words;
}

function dress(walker, look, you) {
  const shown = JSON.stringify([look, you]);
  if (shown === walker.shown) return;
  walker.shown = shown;
  walker.look = look;
  tint(walker.node, look);
  walker.node.classList.toggle('you', you);
  walker.tag.textContent = look.name || (you ? 'Moi' : '');
  walker.tag.hidden = !walker.tag.textContent;
  walker.figure.innerHTML = drawing(look);
  // The overlay of a mishap starts at the top of the head, as an accessory worn on it does.
  const pixel = entry('style', look.style).draw === pixelDrawing;
  const body = entry('body', look.body);
  walker.figure.style.setProperty('--lift', String(pixel ? (body.pixels.top - 3) * 4 : body.top - 14));
  // And where the eyes are, in the same units, for what a mishap draws on the face.
  walker.figure.style.setProperty('--eye', String(pixel ? body.pixels.eye * 4 : 26));
  walker.overlay.classList.toggle('pixel', pixel);
  walker.figure.append(walker.overlay);
}

/**
 * Shows the mishap someone is under, { kind, left, at }, or none: their
 * character is marked data-mishap="<kind>", which the sheet of what caused it
 * draws on, and a stuck one stands where it was when the mishap began, the
 * same spot on every screen. It ends by itself after `left` seconds.
 */
function suffer(walker, mishap) {
  const known = mishap && mishapKind(mishap.kind);
  clearTimeout(walker.mishapTimer);
  if (known) walker.mishapTimer = setTimeout(() => suffer(walker, null), Math.max(1, mishap.left) * 1000);
  const shown = known ? `${known.kind} ${mishap.at}` : '';
  if (shown === walker.mishap) return;
  walker.mishap = shown;
  if (known) walker.node.dataset.mishap = known.kind;
  else delete walker.node.dataset.mishap;
  walker.overlay.hidden = !known;
  const stuckAt = known?.stuck && Number.isFinite(mishap.at) ? mishap.at : null;
  if (stuckAt === walker.stuckAt) return;
  const wasStuck = walker.stuckAt !== null;
  walker.stuckAt = stuckAt;
  walker.node.classList.toggle('stuck', stuckAt !== null);
  if (walker.jailed) return;
  if (stuckAt !== null || !wasStuck) follow(walker);
  else rejoin(walker);
}

/**
 * Takes a character back to its walk after something held it in place: it
 * hurries to where it would be by now, then goes on its way. With reduced
 * motion, or held by a mishap still, it is simply put where it belongs.
 */
function rejoin(walker) {
  clearTimeout(walker.timer);
  if (walker.jailed || walker.clapping) return;
  if (walker.stuckAt !== null || lessMotion.matches) {
    follow(walker);
    return;
  }
  const from = walker.x;
  const ahead = spotAt(walker.key, Date.now() + clockOffset + UNSTICK_MS.most);
  const pixels = Math.abs(ahead.x - from) * crowd.clientWidth;
  const ms = Math.min(UNSTICK_MS.most, Math.max(UNSTICK_MS.least, (pixels / UNSTICK_SPEED) * 1000));
  Object.assign(walker, spotAt(walker.key, Date.now() + clockOffset + ms));
  walker.node.classList.add('walking');
  walker.node.classList.toggle('left', walker.x < from);
  place(walker, ms / 1000);
  walker.timer = setTimeout(() => follow(walker), ms);
}

/**
 * Shows the high five someone offers, { to, at, left }, or none: a hand raised
 * over their head for everyone, which comes down by itself after `left`
 * seconds; the character it is offered to on this screen is marked, for a
 * click on it to take it.
 */
function raise(walker, five) {
  const shown = five && !taken.has(`${walker.key} ${five.at}`) ? `${five.to} ${five.at}` : '';
  if (shown === walker.five) return;
  walker.five = shown;
  walker.offer = shown ? five : null;
  clearTimeout(walker.fiveTimer);
  walker.hand.hidden = !walker.offer;
  walker.node.classList.toggle('offers-you', walker.offer?.to === myKey);
  if (walker.offer) walker.fiveTimer = setTimeout(() => raise(walker, null), Math.max(1, walker.offer.left) * 1000);
}

/**
 * Tells the page of the high five offered to this browser, the latest when
 * several are, once each, and that there is none any more.
 */
function offerToMe(people) {
  // As this page shows them: a hand that came down here, or a high five taken, is off.
  const offers = people.filter((person) => !person.you && walkers.get(person.key)?.offer?.to === myKey);
  const latest = offers.sort((a, b) => (a.five?.at ?? 0) - (b.five?.at ?? 0)).at(-1);
  const offer = latest && walkers.get(latest.key)?.offer;
  const shown = offer ? `${latest.key} ${offer.at}` : '';
  if (shown === offerShown) return;
  offerShown = shown;
  if (!offer) {
    on.offered(null);
    return;
  }
  play('ding');
  on.offered({
    key: latest.key,
    name: walkers.get(latest.key)?.look?.name ?? '',
    at: offer.at,
    left: offer.left,
    picture: portrait(latest),
  });
}

/**
 * Tells the page of the game someone offers this browser, `table` being what
 * the poll says of the table, once each, and that there is none any more. Their
 * character is marked, for a click on it to take it up.
 */
function dareToMe(people, table) {
  const dare = table?.phase === 'waiting' && table.dare?.you && !takenDares.has(`${table.dare.by} ${table.dare.at}`) ? table.dare : null;
  const from = dare ? people.find((person) => person.key === dare.by) : undefined;
  for (const walker of walkers.values()) walker.node.classList.toggle('dares-you', walker.key === from?.key);
  const shown = dare && from ? `${dare.by} ${dare.at}` : '';
  if (shown === dareShown) return;
  dareShown = shown;
  if (!dare || !from) {
    on.dared(null);
    return;
  }
  play('ding');
  on.dared({
    key: from.key,
    name: walkers.get(from.key)?.look?.name ?? '',
    at: dare.at,
    left: dare.left,
    words: lastCrowd.dares?.find((game) => game.name === table?.game)?.dare ?? '',
    picture: portrait(from),
  });
}

/**
 * Takes up the game that the person whose key is `key` offers this browser,
 * from a click on their character or on the notice: it is no longer offered
 * here, and the page sends it.
 */
export function takeDare(key) {
  const dare = lastCrowd.table?.dare;
  if (dare && dare.by === key) takenDares.add(`${key} ${dare.at}`);
  closePicker();
  dareToMe(lastCrowd.people, lastCrowd.table);
  on.accept(key);
}

/** Whether `walker` offers this browser a game at the table that waits for it. */
function daresMe(walker) {
  return walker.node.classList.contains('dares-you');
}

/** Whether `walker` offers this browser a high five that is still open here. */
function offersMe(walker) {
  return walker.node.classList.contains('offers-you');
}

/**
 * Takes the high five that the person whose key is `key` offers this browser,
 * from a click on their character or on the notice: it is no longer offered
 * here, and the page sends it.
 */
export function takeFive(key) {
  const walker = walkers.get(key);
  if (walker?.offer) taken.add(`${key} ${walker.offer.at}`);
  if (walker) raise(walker, null);
  closePicker();
  offerToMe(lastCrowd.people);
  on.clap(key);
}

/**
 * Plays what an avatar did, { kind, value, to }:
 * - emoji: the emoji floats up, with two smaller ones in its wake;
 * - did: the same for what the server reports by itself (a vote, a track added, a pause),
 *   with a sound for some of them;
 * - move: a dance move;
 * - say: a few words in a bubble;
 * - gift: an emoji thrown to the avatar whose key is `to`;
 * - five: a high five with the avatar whose key is `to`;
 * - sound: a sound of the soundboard, heard here; its emoji floats up and its
 *   name shows in a bubble, and the page lights its pad.
 * @param walker
 * @param {{ kind: string, value: string, to?: string }} act
 */
function perform(walker, { kind, value, to }) {
  if (!walker.node.isConnected) return;
  // Someone stuck where they stand does not dance: the server refuses it too.
  if (kind === 'move' && walker.stuckAt !== null) return;
  if (kind === 'emoji') cheer(walker, [value, value, value]);
  else if (kind === 'did' && DEEDS[value]) {
    cheer(walker, DEEDS[value]);
    play(DEED_SOUNDS[value]);
    answer(value, walker.node.style.color);
  }
  else if (kind === 'move' && MOVES[value]) dance(walker, value);
  else if (kind === 'say') speak(walker, value);
  else if (kind === 'sound' && BOARD[value]) {
    const { emoji, label } = BOARD[value];
    cheer(walker, [emoji]);
    speak(walker, `${emoji} ${label}`);
    play(value);
    on.sounded(value, { key: walker.key, you: walker.key === myKey, avatar: walker.look });
  }
  else if (kind === 'gift') give(walker, value, to);
  else if (kind === 'five' && value === 'clap' && to) highFive(walker, to);
}

/** Where a character is on the screen right now: the middle of its head, measured from the bottom. */
function spot(walker) {
  const box = walker.node.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: innerHeight - box.top };
}

/** The emojis float up from the character one after the other, the first one bigger, and it jumps. */
function cheer(walker, emojis) {
  const { x, y } = spot(walker);
  emojis.forEach((emoji, i) => {
    setTimeout(() => float(emoji, x, y, walker.node.style.color, i > 0), i * 170);
  });
  animate(walker, 'hop', 550);
}

/** Plays one animation of the figure, from its start even when another was running. */
function animate(walker, name, ms) {
  const { figure } = walker;
  figure.classList.remove('hop', 'five-l', 'five-r', ...Object.keys(MOVES).map((move) => `move-${move}`));
  // Reading the layout lets the same animation start over.
  void figure.offsetWidth;
  figure.classList.add(name);
  clearTimeout(walker.moving);
  walker.moving = setTimeout(() => figure.classList.remove(name), ms);
}

function dance(walker, move) {
  animate(walker, `move-${move}`, MOVES[move]);
  if (move === 'wave') {
    const { x, y } = spot(walker);
    float('👋', x, y, walker.node.style.color, true);
  }
}

/** A few words in a bubble over the head: one of the server's sayings, or the name of a sound. Shown as plain text. */
function speak(walker, words) {
  walker.speech?.remove();
  const speech = document.createElement('span');
  speech.className = 'speech';
  speech.textContent = words;
  walker.speech = speech;
  walker.node.prepend(speech);
  // Near a side of the screen the bubble slides back in, and its tail stays over the head.
  const middle = spot(walker).x;
  const half = speech.offsetWidth / 2;
  const slide = Math.max(0, 6 - (middle - half)) - Math.max(0, middle + half - (innerWidth - 6));
  speech.style.left = `${slide}px`;
  speech.style.setProperty('--tail', `${-slide}px`);
  setTimeout(() => speech.remove(), SPEECH_MS);
}

/** Throws an emoji from one character to another, who catches it with a jump. */
function give(walker, emoji, toKey) {
  const target = walkers.get(toKey);
  const land = () => {
    if (!target?.node.isConnected) return;
    cheer(target, [emoji]);
    if (toKey === myKey) on.gifted(walker.look.name, emoji);
  };
  if (!target || lessMotion.matches) {
    if (!target) cheer(walker, [emoji]);
    land();
    return;
  }

  const from = spot(walker);
  const to = spot(target);
  const gift = document.createElement('span');
  gift.className = 'gift';
  gift.style.left = `${from.x}px`;
  gift.style.bottom = `${from.y}px`;
  gift.style.color = walker.node.style.color;
  const rising = document.createElement('span');
  rising.textContent = emoji;
  gift.append(rising);
  crowd.append(gift);

  // Across at a steady pace, and up then down on top of that: an arc.
  const across = to.x - from.x;
  const top = 90 + Math.abs(across) * 0.18;
  const duration = 650 + Math.min(700, Math.abs(across) * 0.9);
  gift.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${across}px)` }], { duration, fill: 'forwards' });
  rising.animate(
    [
      { transform: 'translate(-50%, 0) scale(0.5)', easing: 'ease-out' },
      { transform: `translate(-50%, ${-top}px) scale(1.5)`, easing: 'ease-in', offset: 0.5 },
      { transform: `translate(-50%, ${from.y - to.y}px) scale(1)` },
    ],
    { duration, fill: 'forwards' },
  ).onfinish = () => {
    gift.remove();
    land();
  };
}

/**
 * A high five between two characters: they leave their walk, come to each
 * other, clap once with a small burst, and go back to their walk. One that may
 * not move (in jail, or stuck by a mishap) waits for the other to come; with
 * reduced motion, neither moves, and both say it in a bubble.
 */
function highFive(walker, toKey) {
  const other = walkers.get(toKey);
  if (!other?.node.isConnected || other === walker) {
    cheer(walker, ['🙌']);
    return;
  }
  const pair = [walker, other];
  if (lessMotion.matches) {
    for (const one of pair) speak(one, '🙌 Tope !');
    play('slap');
    return;
  }
  const free = pair.filter((one) => !one.jailed && one.stuckAt === null);
  if (!free.length) {
    for (const one of pair) speak(one, '🙌 Tope !');
    play('slap');
    return;
  }

  // Where each one stands at this moment, mid-walk included: as fractions of
  // the floor, as `place` takes them, and in pixels from its left.
  const floor = crowd.getBoundingClientRect();
  const start = EDGE + cellWidth;
  const span = Math.max(1, crowd.clientWidth - ROOM - start - EDGE);
  const now = new Map(
    pair.map((one) => {
      const box = one.node.getBoundingClientRect();
      const left = box.left - floor.left;
      const up = Math.max(0, floor.bottom - 4 - box.bottom);
      return [one, { left, x: Math.min(1, Math.max(0, (left - start) / span)), y: Math.min(1, up / DEPTH) }];
    }),
  );
  const at = (one) => /** @type {{ left: number, x: number, y: number }} */ (now.get(one));
  const [a, b] = at(walker).left <= at(other).left ? [walker, other] : [other, walker];
  let meet;
  if (free.length === 2) meet = (at(a).left + at(b).left) / 2;
  else if (free[0] === a) meet = at(b).left - FIVE.gap / 2;
  else meet = at(a).left + FIVE.gap / 2;
  meet = Math.min(start + span - FIVE.gap / 2, Math.max(start + FIVE.gap / 2, meet));
  const targets = new Map([[a, meet - FIVE.gap / 2], [b, meet + FIVE.gap / 2]]);
  const settled = pair.find((one) => !free.includes(one));
  const y = settled ? at(settled).y : (at(a).y + at(b).y) / 2;
  const target = (one) => /** @type {number} */ (targets.get(one));
  const far = Math.max(...free.map((one) => Math.abs(target(one) - at(one).left)));
  const ms = Math.min(FIVE.most, Math.max(FIVE.least, (far / FIVE.speed) * 1000));

  // Out of their walk: a token tells this high five from one that would take over.
  const token = {};
  for (const one of free) {
    clearTimeout(one.timer);
    one.clapping = token;
    one.node.classList.add('walking');
    one.node.classList.toggle('left', target(one) < at(one).left);
    // Where it stands now, without a jump: then the walk to the other one.
    Object.assign(one, { x: at(one).x, y: at(one).y });
    place(one, 0);
    void one.node.offsetWidth;
    Object.assign(one, { x: Math.min(1, Math.max(0, (target(one) - start) / span)), y });
    place(one, ms / 1000);
  }

  setTimeout(() => {
    for (const one of free) if (one.clapping === token) one.node.classList.remove('walking');
    // One of them left the page on the way: no hand to meet.
    if (!a.node.isConnected || !b.node.isConnected) return;
    animate(a, 'five-l', 500);
    animate(b, 'five-r', 500);
    burst(a, b);
    play('slap');
  }, ms);
  setTimeout(() => {
    for (const one of free) {
      if (one.clapping !== token) continue;
      one.clapping = null;
      if (one.node.isConnected) rejoin(one);
    }
  }, ms + FIVE.hold);
}

/** The small burst where two hands meet, in the colours of both, with a pair of hands rising from it. */
function burst(a, b) {
  // Between the two figures, at the height of their hands.
  const one = a.figure.getBoundingClientRect();
  const two = b.figure.getBoundingClientRect();
  const x = (one.right + two.left) / 2;
  const y = innerHeight - (one.top + one.height * 0.4 + two.top + two.height * 0.4) / 2;
  const flash = document.createElement('span');
  flash.className = 'five-burst';
  flash.style.left = `${x}px`;
  flash.style.bottom = `${y}px`;
  flash.style.setProperty('--one', a.node.style.color);
  flash.style.setProperty('--two', b.node.style.color);
  for (let i = 0; i < 8; i += 1) {
    const ray = document.createElement('i');
    ray.style.setProperty('--turn', `${i * 45 + 22.5}deg`);
    flash.append(ray);
  }
  crowd.append(flash);
  float('🙌', x, y, '#fff', false);
  setTimeout(() => flash.remove(), 1000);
}

/** When several people send a 🔥 within a few seconds, the whole crowd jumps. */
function cheerTogether(people) {
  const latest = Math.max(0, ...people.flatMap((person) => person.acts.map((done) => done.at)));
  const onFire = people.filter((person) =>
    person.acts.some((done) => done.kind === 'emoji' && done.value === '🔥' && latest - done.at < HYPE.withinMs),
  );
  const needed = Math.min(HYPE.people, Math.max(2, people.length));
  if (onFire.length < needed || Date.now() - hypedAt < HYPE.restMs) return;
  hypedAt = Date.now();
  play('airhorn');
  answer('hype');
  for (const walker of walkers.values()) {
    setTimeout(() => dance(walker, 'jump'), 300 + Math.random() * 250);
  }
}

/**
 * One emoji that rises from a point of the screen, swaying, and fades out
 * higher up. Each takes its own path: the height, the drift, the size and
 * the time are drawn at random.
 */
function float(emoji, x, y, color, small) {
  const emote = document.createElement('span');
  emote.className = 'emote';
  emote.style.left = `${x}px`;
  emote.style.bottom = `${y}px`;
  emote.style.color = color;
  emote.style.setProperty('--rise', `${-Math.round(innerHeight * (0.3 + Math.random() * 0.3))}px`);
  emote.style.setProperty('--drift', `${Math.round((Math.random() * 2 - 1) * 70)}px`);
  emote.style.setProperty('--size', (small ? 0.55 + Math.random() * 0.25 : 1).toFixed(2));
  emote.style.animationDuration = `${(2.6 + Math.random() * 1.4).toFixed(2)}s`;
  const swaying = document.createElement('span');
  swaying.textContent = emoji;
  swaying.style.animationDelay = `${(-Math.random()).toFixed(2)}s`;
  emote.append(swaying);
  crowd.append(emote);
  setTimeout(() => emote.remove(), FLOAT_MS);
}

function leave(key, walker) {
  walkers.delete(key);
  clearTimeout(walker.timer);
  clearTimeout(walker.mishapTimer);
  clearTimeout(walker.fiveTimer);
  walker.clapping = null;
  walker.node.classList.add('leaving');
  setTimeout(() => walker.node.remove(), 400);
}

/**
 * Moves a character to its spot, `x` and `y` being fractions of the room it
 * has: the floor, but for the jail when someone is in it.
 */
function place(walker, seconds) {
  const start = EDGE + cellWidth;
  const span = Math.max(0, crowd.clientWidth - ROOM - start - EDGE);
  const up = Math.round(walker.y * DEPTH);
  walker.node.style.transitionDuration = `${seconds}s`;
  walker.node.style.transform = `translate(${start + Math.round(walker.x * span)}px, ${-up}px)`;
  // The ones lower on the screen are nearer: they pass in front.
  walker.node.style.zIndex = String(DEPTH - up);
}

/**
 * Puts a character where it is on every screen at this moment, walks it on
 * from there, and keeps doing so. With reduced motion, it only stands there.
 */
function follow(walker) {
  clearTimeout(walker.timer);
  // In jail, or on its way to a high five: what holds it there gives it back.
  if (walker.jailed || walker.clapping) return;
  if (walker.stuckAt !== null) {
    // Stuck by a mishap: where it was when it began, until it ends.
    walker.node.classList.remove('walking');
    Object.assign(walker, spotAt(walker.key, walker.stuckAt));
    place(walker, 0.4);
    return;
  }
  const now = Date.now() + clockOffset;
  if (lessMotion.matches) {
    Object.assign(walker, spotAt(walker.key, now));
    place(walker, 0);
    return;
  }
  const { from, to, start, end, next } = legAt(walker.key, now);
  const again = (at) => {
    walker.timer = setTimeout(() => follow(walker), Math.max(50, at - now));
  };
  if (now < start || now >= end) {
    walker.node.classList.remove('walking');
    Object.assign(walker, now < start ? from : to);
    place(walker, 0);
    again(now < start ? start : next);
    return;
  }
  // On its way: from where it is now, without a jump, to the end of this leg.
  Object.assign(walker, spotAt(walker.key, now));
  place(walker, 0);
  void walker.node.offsetWidth;
  walker.node.classList.add('walking');
  walker.node.classList.toggle('left', to.x < from.x);
  Object.assign(walker, to);
  place(walker, (end - now) / 1000);
  again(end);
}

/** Sets the clock the crowd walks to from the time the server gave, in ms. */
export function syncClock(serverNow) {
  if (Number.isFinite(serverNow)) clockOffset = serverNow - Date.now();
}

// A narrower window must not leave anyone outside.
addEventListener('resize', () => {
  for (const walker of walkers.values()) if (!walker.jailed) follow(walker);
});

// --- A gift for someone: a click on their character, then on what to send -------------

const picker = /** @type {HTMLDivElement} */ (document.getElementById('gift-picker'));
let pickerTimer = 0;

// Where the pointer opened it: the picker stays above that point when it grows.
let pickerAt = { x: 0, y: 0 };

function closePicker() {
  clearTimeout(pickerTimer);
  picker.hidden = true;
}

/** Puts the picker above where the pointer opened it, inside the screen; it closes by itself a while after. */
function placePicker() {
  const box = picker.getBoundingClientRect();
  picker.style.left = `${Math.min(innerWidth - box.width - 8, Math.max(8, pickerAt.x - box.width / 2))}px`;
  picker.style.top = `${Math.max(8, pickerAt.y - box.height - 18)}px`;
  clearTimeout(pickerTimer);
  pickerTimer = setTimeout(closePicker, 6000);
}

const jailButton = /** @type {HTMLButtonElement} */ (document.getElementById('jail-vote'));
const fiveButton = /** @type {HTMLButtonElement} */ (document.getElementById('five-offer'));
const dareButton = /** @type {HTMLButtonElement} */ (document.getElementById('dare-offer'));
const dareChoices = /** @type {HTMLDivElement} */ (document.getElementById('dare-choices'));

/**
 * Offers to challenge `walker` to a game: « Défier… » unfolds one choice per
 * game of the room, which opens it at the table for them alone. Off, with a
 * word, while the table is taken, while this browser's own challenge waits
 * for them, and for someone in jail: the server would refuse.
 */
function offerDare(walker, person, who) {
  const games = lastCrowd.dares ?? [];
  const table = lastCrowd.table;
  // A poll that only tells of a challenge that lapsed has no phase: the table is free.
  const mine = table?.dare?.by === myKey && table.dare.to === walker.key;
  const busy = Boolean(table?.phase) && !table?.free;
  dareButton.hidden = !games.length;
  dareButton.disabled = busy || Boolean(person?.jailed);
  dareButton.textContent = mine ? '⚔️ Ça attend…' : busy ? '⚔️ Table prise' : '⚔️ Défier…';
  dareButton.title = mine
    ? 'Ton défi attend sa réponse.'
    : busy
      ? 'Une partie est déjà sur la table : attends qu’elle finisse.'
      : person?.jailed
        ? 'En prison, pas de défi.'
        : 'Lui proposer une partie, rien qu’à vous deux.';
  dareButton.setAttribute('aria-label', `Défier ${who}`);
  dareButton.setAttribute('aria-expanded', 'false');
  picker.classList.remove('unfolded');
  picker.style.width = '';
  dareChoices.hidden = true;
  dareChoices.replaceChildren(
    ...games.map((game) => {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'dare-offer';
      choice.textContent = `Défier ${game.dare}`;
      choice.setAttribute('aria-label', `Défier ${who} ${game.dare}`);
      choice.addEventListener('click', () => {
        closePicker();
        on.dare(walker.key, game.name);
      });
      return choice;
    }),
  );
  dareButton.onclick = () => {
    const unfold = dareChoices.hidden === true;
    // As wide as it was: the games go on a line of their own under the rest.
    picker.style.width = unfold ? `${picker.getBoundingClientRect().width}px` : '';
    picker.classList.toggle('unfolded', unfold);
    dareChoices.hidden = !unfold;
    dareButton.setAttribute('aria-expanded', String(unfold));
    placePicker();
    if (unfold) /** @type {HTMLButtonElement | null} */ (dareChoices.querySelector('button'))?.focus({ preventScroll: true });
  };
}

/**
 * Opens the choice of gifts by the pointer, with a high five to offer them, a
 * game to challenge them to, and the vote to send them to jail. The admin
 * sends them there, or lets them out, without a vote; and nobody sends the
 * admin there. The character walks on: the gift will find it.
 */
function openPicker(walker, gifts, x, y) {
  const name = walker.look.name;
  const person = lastCrowd.people.find((one) => one.key === walker.key);
  const tally = person?.jail;
  const who = name || 'cet avatar';
  const freeing = leading && Boolean(person?.jailed);
  jailButton.disabled = Boolean(person?.admin) || (!leading && Boolean(person?.jailed || tally?.voted));
  if (person?.admin) {
    jailButton.textContent = '🛡️ Intouchable';
    jailButton.title = 'On n’envoie pas l’admin en prison.';
    jailButton.setAttribute('aria-label', jailButton.title);
  } else if (leading) {
    jailButton.textContent = freeing ? '🔓 Libérer' : '🚔 Prison';
    jailButton.title = freeing ? 'Le laisser sortir tout de suite.' : 'L’envoyer 10 min en prison, sans vote.';
    jailButton.setAttribute('aria-label', freeing ? `Libérer ${who}` : `Envoyer ${who} en prison`);
  } else {
    jailButton.textContent = person?.jailed ? '🚔 En prison' : `🚔 Prison${tally ? ` ${tally.votes}/${tally.needed}` : ''}`;
    jailButton.title = person?.jailed
      ? 'Déjà en prison.'
      : tally?.voted
        ? 'Tu as déjà voté.'
        : 'Voter pour l’envoyer 10 min en prison. Il faut plus de la moitié des personnes en ligne.';
    jailButton.setAttribute('aria-label', `Voter pour envoyer ${who} en prison`);
  }
  jailButton.onclick = () => {
    closePicker();
    on.jail(walker.key, freeing);
  };
  // A high five: off while this browser's own waits for them, and for someone in jail.
  const waiting = walkers.get(myKey)?.offer?.to === walker.key;
  fiveButton.disabled = waiting || Boolean(person?.jailed);
  fiveButton.textContent = waiting ? '✋ Ça attend…' : '✋ Tope-là';
  fiveButton.title = waiting ? 'Ton tope-là attend sa réponse.' : person?.jailed ? 'En prison, pas de tope-là.' : 'Lui proposer de taper dans ta main.';
  fiveButton.setAttribute('aria-label', `Proposer un tope-là à ${who}`);
  fiveButton.onclick = () => {
    closePicker();
    on.five(walker.key);
  };
  offerDare(walker, person, who);
  /** @type {HTMLSpanElement} */ (document.getElementById('gift-for')).textContent = name ? `Pour ${name}` : 'Pour cet avatar';
  /** @type {HTMLDivElement} */ (document.getElementById('gift-choices')).replaceChildren(
    ...gifts.map((emoji) => {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'react';
      choice.textContent = emoji;
      choice.setAttribute('aria-label', `Envoyer ${emoji}`);
      choice.addEventListener('click', () => {
        closePicker();
        on.give(walker.key, emoji);
      });
      return choice;
    }),
  );
  picker.hidden = false;
  pickerAt = { x, y };
  placePicker();
}

// The characters walk over the page, its buttons included: a press always goes
// to what is under them, and only where that is no control does it reach the
// character on top there, if any. Someone else's character then opens the
// choice of gifts; the click that follows the press is kept from the page.
// The spots of the scenery (spots.js) are no controls here: they lie under the
// crowd, and a character over one takes the press.
const CONTROLS = 'a[href], button, input, select, textarea, label, summary, [role="button"], [role="tab"], [contenteditable]:not([contenteditable="false"])';
const TAP_SLOP = 10; // how far a press may move and still be a tap, in pixels
const TAP_MS = 800; // and how long it may last
let press = null;
let keepClickUntil = 0;

/**
 * The character of someone else drawn on top at this point of the screen, if
 * any: the figures take the pointer for as long as the browser looks (style.css
 * lets others' figures take it, but not from someone in jail).
 */
function walkerAt(x, y) {
  const all = [...walkers.values()];
  for (const one of all) one.figure.style.pointerEvents = '';
  const hit = document.elementFromPoint(x, y);
  for (const one of all) one.figure.style.pointerEvents = 'none';
  const node = hit?.closest('.walker');
  return node ? (all.find((one) => one.node === node && one.key !== myKey) ?? null) : null;
}

/** Whether a press at this point, on `target`, is for a character rather than for the page. */
function pressedWalker(target, x, y) {
  if (!(target instanceof Element) || target.closest(CONTROLS)?.matches(':not(.scene-spot)')) return null;
  return walkerAt(x, y);
}

addEventListener(
  'pointerdown',
  (event) => {
    keepClickUntil = 0;
    press = event.isPrimary && event.button === 0 ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: performance.now() } : null;
  },
  true,
);
addEventListener('pointercancel', () => (press = null), true);
addEventListener(
  'pointerup',
  (event) => {
    const down = press;
    press = null;
    if (!down || down.id !== event.pointerId || performance.now() - down.at > TAP_MS) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > TAP_SLOP) return;
    const walker = pressedWalker(event.target, event.clientX, event.clientY);
    if (!walker) return;
    // As a click on the character itself did: it does not reach the page under it.
    keepClickUntil = performance.now() + 700;
    const gifts = lastCrowd.gifts ?? [];
    if (!gifts.length) return;
    // Someone who offers a high five to this browser: a click on them takes it.
    if (offersMe(walker)) {
      takeFive(walker.key);
      return;
    }
    // Then a game they offer it.
    if (daresMe(walker)) {
      takeDare(walker.key);
      return;
    }
    openPicker(walker, gifts, event.clientX, event.clientY);
  },
  true,
);
addEventListener(
  'click',
  (event) => {
    if (!keepClickUntil) return;
    const kept = performance.now() <= keepClickUntil;
    keepClickUntil = 0;
    if (!kept) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  },
  true,
);

// A mouse over someone else's character, where a click would reach it, shows a hand.
let hover = null;
let hoverFrame = 0;
addEventListener(
  'pointermove',
  (event) => {
    if (event.pointerType !== 'mouse') return;
    hover = event;
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      const { target, clientX: x, clientY: y } = hover;
      // The figures stay near the floor: no need to look for them higher up.
      const near = walkers.size && y > crowd.getBoundingClientRect().top - 80;
      const over = Boolean(near && pressedWalker(target, x, y));
      document.documentElement.style.cursor = over ? 'pointer' : '';
    });
  },
  { capture: true, passive: true },
);
document.documentElement.addEventListener('mouseleave', () => (document.documentElement.style.cursor = ''));

document.addEventListener('click', (event) => {
  if (!picker.hidden && !picker.contains(/** @type {Node} */ (event.target))) closePicker();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closePicker();
});

// --- Choosing one's look ---------------------------------------------------------
// The editor, « Mon avatar », is drawn in Svelte (ui/avatar/), fetched the first time
// it opens. What it offers, how a look is drawn and how it is saved are this file's:
// the editor reaches them through `avatarEditor`.

// What the editor offers, as the server last had it: the choices of each field in
// the order they came, [{ value, reserved, name }], `reserved` being as in
// `addChoice` below; the line that counts the items found, and the one of the
// chips held, { hidden, text }. Replaced, never changed, when something of it does.
/** @typedef {{ value: number, reserved: string, name: string }} Choice */
/** @type {{ choices: Record<string, Choice[]>, found: { hidden: boolean, text: string }, purse: { hidden: boolean, text: string } }} */
let offer = {
  choices: Object.fromEntries(Object.keys(LISTS).map((field) => [field, []])),
  found: { hidden: true, text: '' },
  purse: { hidden: true, text: '' },
};
// What the editor offers of the items won, as the ids it shows: redone only when that changes.
let offeredWon = null;
// What the editor does when the offer changes: `lost` lists the fields whose choice may be out of reach now.
/** @type {(lost: string[]) => void} */
let offerHeard = () => {};

/**
 * Adds a choice to `choices`, the choices of each field: `value` is its number
 * in `field`. `reserved` is '', 'vip' for the code holders', 'admin' for the
 * admin's, 'host' for the host's crown, 'won' or 'rare' for an item this
 * browser found.
 */
function addChoice(choices, field, value, reserved) {
  choices[field] = [...choices[field], { value, reserved, name: entry(field, value).name }];
}

/**
 * Puts what the editor offers in step with what the server says of this
 * browser, `vip`, `admin`, `host` and `owned` being set already. The reserved
 * choices come the first time the server says this browser holds a code, the
 * admin's the first time it is the admin; the accessory « Couronne » while it
 * is the host. The items won it owns come with the other choices of their
 * list, and go when it no longer owns them: the ones it has not found are not
 * named, one line counts them, when there are some. `chips` is what its purse
 * holds, null without one.
 */
function offerChoices(chips) {
  const choices = { ...offer.choices };
  const has = (reserved) => Object.values(choices).some((list) => list.some((one) => one.reserved === reserved));
  const lost = new Set();
  let { found, purse } = offer;
  let changed = false;
  if (vip && !has('vip')) {
    for (const [field, list] of Object.entries(RESERVED_LISTS)) for (const index of list.keys()) addChoice(choices, field, RESERVED + index, 'vip');
    changed = true;
  }
  if (vip && admin && !has('admin')) {
    for (const [field, list] of Object.entries(ADMIN_LISTS)) for (const index of list.keys()) addChoice(choices, field, ADMIN_ONLY + index, 'admin');
    changed = true;
  }
  if (has('host') !== host) {
    if (host) addChoice(choices, 'extra', HOST_EXTRA, 'host');
    else choices.extra = choices.extra.filter((one) => one.reserved !== 'host');
    lost.add('extra');
  }
  const mineNow = WON_ITEMS.filter((item) => owned.has(item.id));
  const shown = mineNow.map((item) => item.id).join(' ');
  if (shown !== offeredWon) {
    offeredWon = shown;
    for (const field of Object.keys(choices)) choices[field] = choices[field].filter((one) => one.reserved !== 'won' && one.reserved !== 'rare');
    for (const item of mineNow) addChoice(choices, item.list, item.n, item.rare ? 'rare' : 'won');
    // Every item counts but the bonus ones (won.js), which come on top.
    // Only a few items carry `bonus`: the type read from the list knows nothing of it.
    const counted = WON_ITEMS.filter((item) => !(/** @type {{ bonus?: boolean }} */ (item).bonus));
    const count = counted.filter((item) => owned.has(item.id)).length;
    found = { hidden: !counted.length, text: `${count} ${count > 1 ? 'trouvés' : 'trouvé'} sur ${counted.length}` };
    for (const field of Object.keys(LISTS)) lost.add(field);
  }
  const held = Number.isSafeInteger(chips) && chips >= 0;
  const text = held ? `${chips.toLocaleString('fr-FR')} ${chips > 1 ? 'jetons' : 'jeton'}` : purse.text;
  if (purse.hidden !== !held || purse.text !== text) purse = { hidden: !held, text };
  if (!changed && !lost.size && found === offer.found && purse === offer.purse) return;
  offer = { choices, found, purse };
  offerHeard([...lost]);
}

// The choices open to all; the crown and the items won come once the server says whose they are.
for (const field of Object.keys(LISTS)) for (let n = 0; n < OPEN[field]; n += 1) addChoice(offer.choices, field, n, '');

/** Wears `look` from now on: kept in this browser, drawn at once, and sent with the next poll, which goes now. */
function wearLook(look) {
  mine = tidy(look);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(mine));
  } catch {
    // Storage is blocked: the look then only lasts for this page view.
  }
  renderCrowd(lastCrowd.people, lastCrowd);
  on.changed();
}

/**
 * What the editor needs of this file. `offers()` is what it offers (`offer`
 * above), and `listen(heard)` has `heard(lost)` called whenever that changes;
 * `look()` is the look this browser wears, to start from; `mayWear(field, n)`
 * whether it may wear a choice; `entry(field, n)` what a number stands for;
 * `colorOf(look)` the colour a look is drawn in, { value, effect };
 * `drawing(look)` its drawing, as markup; and `save(look)` wears a look made
 * there.
 */
export const avatarEditor = {
  offers: () => offer,
  listen(heard) {
    offerHeard = heard;
  },
  look: () => ({ ...myLook() }),
  mayWear,
  entry,
  colorOf,
  drawing,
  save: wearLook,
};

/**
 * Wires the gifts and the page. `handlers` is what the page does:
 * changed() once a new look has been saved, give(key, emoji) when a gift has
 * been picked for someone, gifted(name, emoji) when one arrives for this
 * browser, jail(key, free) when this browser votes to send someone to jail,
 * or, as the admin, sends them there or lets them out (`free`),
 * sounded(name, person) when the sound `name` that `person` played is heard,
 * five(key) when this browser offers someone a high five, clap(key) when it
 * takes the one they offer, offered(offer) when the high five offered to
 * this browser changes: { key, name, at, left, picture }, or null for none;
 * dare(key, game) when this browser challenges someone to the game `game`,
 * accept(key) when it takes up the challenge of someone, and dared(dare)
 * when the game offered to this browser changes: the same as an offer, with
 * the `words` of the game, or null for none.
 */
export function setUpAvatars(handlers) {
  on = { ...on, ...handlers };
}
