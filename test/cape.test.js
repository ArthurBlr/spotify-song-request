// The cape (lib/wardrobe.js foundAll, CAPE): whoever has found everything
// there is to find gets it, once, right after the item that completes the
// set, whatever handed that item out, with its own line in the journal.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';

const { WON, WON_ITEMS } = await import('../public/won.js');
const { CATALOGUE } = await import('../lib/secret-shop.js');
const { journalOf, markPresent, resetRoom } = await import('../lib/room.js');
const wardrobe = await import('../lib/wardrobe.js');
const { award, CAPE, dumpWardrobe, foundAll, grant, has, itemOf, keepWorn, KEEP_WORN_UNTIL, resetWardrobe, restoreWardrobe, settleOwner } = wardrobe;

const finder = (name, more = {}) => ({ visitorId: name, personId: null, admin: false, guest: false, ...more });
const bought = new Set(CATALOGUE.map((entry) => entry.id));
/** The ids of the real registry there are to find. */
const TO_FIND = WON_ITEMS.filter((item) => item.id !== CAPE && !item.bonus && !bought.has(item.id)).map((item) => item.id);
const capeLines = (who = 'someone') => journalOf(who).filter((line) => line.text.startsWith('a tout déniché'));

beforeEach(() => {
  resetRoom();
  resetWardrobe();
});

test('the cape is a rare accessory of its own, drawn behind the body; the golden crab is a bonus', () => {
  const cape = WON_ITEMS.find((item) => item.id === CAPE);
  assert.deepEqual(itemOf(CAPE), { id: 'extra-cape', list: 'extra', n: 325, name: 'Cape', rare: true });
  assert.ok(cape.back && cape.pixels.back && cape.pixels.wind);
  assert.equal(cape.shape, '');
  assert.equal(cape.pixels.back.length, cape.pixels.wind.length);
  assert.ok(cape.pixels.back.every((row) => row.length === 16) && cape.pixels.wind.every((row) => row.length === 16));
  assert.equal(WON_ITEMS.find((item) => item.id === 'clawd-gold').bonus, true);
  assert.ok(TO_FIND.length > 5 && !TO_FIND.includes('clawd-gold') && !TO_FIND.includes('color-jackpot'));
});

test('foundAll: every item to find, and only those; never for nobody', () => {
  for (const id of TO_FIND.slice(0, -1)) grant('v:ada', id, 1);
  assert.equal(foundAll('v:ada'), false);
  assert.equal(foundAll('v:nobody'), false);
  assert.equal(foundAll(null), false);
  // Neither the bonus ones, nor those of the catalogue, nor the cape make up for the last one.
  for (const id of ['clawd-gold', ...bought]) grant('v:ada', id, 2);
  assert.equal(foundAll('v:ada'), false);
  assert.equal(has('v:ada', CAPE), false);
  resetWardrobe();
  for (const id of TO_FIND) grant('v:bob', id, 1);
  assert.equal(foundAll('v:bob'), true);
});

test('foundAll is never true for a set with nothing to find', () => {
  resetWardrobe([
    { id: CAPE, list: 'extra', n: 325, name: 'Cape', rare: true },
    { id: 'test-bonus', list: 'body', n: 390, name: 'Bonus', bonus: true },
  ]);
  grant('v:ada', 'test-bonus', 1);
  assert.equal(foundAll('v:ada'), false);
  assert.equal(has('v:ada', CAPE), false);
});

test('the find that completes the set brings the cape, after its own line, and only once', () => {
  markPresent('ada', 0);
  const last = TO_FIND.at(-1);
  for (const id of TO_FIND.slice(0, -1)) grant('v:ada', id, 1);
  assert.equal(has('v:ada', CAPE), false);
  assert.equal(award(finder('ada'), last, 10).outcome, 'found');
  assert.equal(has('v:ada', CAPE), true);
  const [newest, before] = journalOf('someone');
  assert.equal(newest.text, 'a tout déniché et repart avec la cape (rare)');
  assert.equal(newest.who.key, before.who.key);
  assert.match(before.text, /^a déniché : /);
  // Never twice: more finds, more requests, nothing more.
  award(finder('ada'), 'clawd-gold', 20);
  settleOwner('ada', null, 30);
  assert.equal(capeLines().length, 1);
});

test('the cape follows whatever completes the set: a gift of the server, the keeping of a look', () => {
  // keepWorn, for someone who wore one of the first choices: the cape at once, its line under them.
  const worn = WON_ITEMS.find((item) => TO_FIND.includes(item.id) && item.n < WON && item.list === 'body');
  markPresent('zoe', 0);
  settleOwner('zoe', null, 0);
  for (const id of TO_FIND) if (id !== worn.id) grant('v:zoe', id, 1);
  assert.deepEqual(keepWorn('v:zoe', { body: worn.n }, KEEP_WORN_UNTIL - 1), [worn.id]);
  assert.equal(has('v:zoe', CAPE), true);
  assert.equal(capeLines().length, 1);
  // A plain grant does the same.
  for (const id of TO_FIND.slice(0, -1)) grant('v:max', id, 1);
  assert.equal(grant('v:max', TO_FIND.at(-1), 2), true);
  assert.equal(has('v:max', CAPE), true);
  assert.equal(grant('v:max', CAPE, 3), false);
  assert.equal(capeLines().length, 2);
});

test('a person whose two browsers complete the set together gets the cape when they meet', () => {
  markPresent('phone', 0);
  const half = Math.floor(TO_FIND.length / 2);
  for (const id of TO_FIND.slice(0, half)) grant('p:jordan', id, 1);
  for (const id of TO_FIND.slice(half)) grant('v:phone', id, 1);
  assert.equal(has('p:jordan', CAPE), false);
  assert.equal(has('v:phone', CAPE), false);
  assert.equal(settleOwner('phone', 'jordan', 10), 'p:jordan');
  assert.equal(has('p:jordan', CAPE), true);
  const [line] = capeLines('phone');
  assert.equal(line.who.you, true);
});

test('someone who had it all in a snapshot gets the cape at their next request', () => {
  for (const id of TO_FIND) grant('v:old', id, 1);
  const data = dumpWardrobe();
  // The snapshot of a server without the cape: take it out.
  data.owners = data.owners.map(([owner, seen, finds]) => [owner, seen, finds.filter(([id]) => id !== CAPE)]);
  resetWardrobe();
  resetRoom();
  assert.equal(restoreWardrobe(JSON.parse(JSON.stringify(data))), true);
  assert.equal(has('v:old', CAPE), false);
  settleOwner('old', null, 50);
  assert.equal(has('v:old', CAPE), true);
  assert.equal(capeLines().length, 1);
});

test('nothing for a guest: the last find is refused, and so the cape', () => {
  for (const id of TO_FIND.slice(0, -1)) grant('v:gus', id, 1);
  assert.equal(award(finder('gus', { guest: true }), TO_FIND.at(-1), 10).outcome, 'nobody');
  assert.equal(has('v:gus', CAPE), false);
  assert.equal(capeLines().length, 0);
});

test('a registry without the cape hands none out', () => {
  resetWardrobe([{ id: 'test-hat', list: 'extra', n: 390, name: 'Chapeau de test' }]);
  grant('v:ada', 'test-hat', 1);
  assert.equal(foundAll('v:ada'), true);
  assert.equal(has('v:ada', CAPE), false);
  assert.equal(capeLines().length, 0);
});
