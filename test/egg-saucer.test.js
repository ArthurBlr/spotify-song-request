// The saucer that crashed on the moon (lib/eggs/saucer.js): the knocks
// counted per owner, the third one drawn on the server's dice (the tractor
// beam, or the alien), the rest after it, and nothing for a guest. The dice
// and the time are given here.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const saucer = await import('../lib/eggs/saucer.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { mishapKind } = await import('../public/mishaps.js');
const { mishapOf, resetMishaps, stuckFor } = await import('../lib/mishaps.js');
const { setMode, resetPeople } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');
const { bless } = await import('../lib/luck.js');

const { ALIEN, BEAM_MS, CHANCES, FORGET_MS, KNOCKS, REST_MS, SAME_KNOCK_MS, press, resetSaucer } = saucer;
const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
// The dice of the third knock: the alien, or the beam.
const ALIEN_DIE = () => 0.01;
const BEAM_DIE = () => 0.5;

/** Knocks three times for `who`, from `at`, a second apart: what the third one is told. */
function third(who, at, random) {
  press({ finder: who, now: at, random });
  press({ finder: who, now: at + 1000, random });
  return press({ finder: who, now: at + 2000, random });
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetMishaps();
  resetWardrobe();
  resetSaucer();
});

test('the saucer is an egg on both sides, the alien a rare body, and the beam a mishap that keeps one still', () => {
  assert.equal(eggOf('saucer').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'saucer'));
  assert.deepEqual(itemOf(ALIEN), { id: 'body-alien', list: 'body', n: 320, name: 'Alien', rare: true });
  assert.equal(mishapKind('beam').stuck, true);
  assert.deepEqual(CHANCES, { alien: 0.05 });
  assert.equal(KNOCKS, 3);
  assert.equal(FORGET_MS, 120_000);
  assert.equal(SAME_KNOCK_MS, 250);
  assert.equal(REST_MS, 90_000);
  assert.equal(BEAM_MS, 60_000);
});

test('the first two knocks only sound hollow; two too close count as one', () => {
  const anne = finder('anne');
  assert.deepEqual(press({ finder: anne, now: 1_000, random: ALIEN_DIE }), { outcome: 'toc', knocks: 1 });
  assert.deepEqual(press({ finder: anne, now: 1_249, random: ALIEN_DIE }), { outcome: 'toc', knocks: 1 });
  assert.deepEqual(press({ finder: anne, now: 1_250, random: ALIEN_DIE }), { outcome: 'toc', knocks: 2 });
  assert.deepEqual(press({ finder: anne, now: 1_400, random: ALIEN_DIE }), { outcome: 'toc', knocks: 2 });
  assert.equal(has('v:anne', ALIEN), false);
  assert.deepEqual(journalOf(null), []);
});

test('knocks are forgotten after two minutes without one, and counted per owner', () => {
  const anne = finder('anne');
  press({ finder: anne, now: 0, random: BEAM_DIE });
  assert.deepEqual(press({ finder: anne, now: 119_999, random: BEAM_DIE }), { outcome: 'toc', knocks: 2 });
  assert.deepEqual(press({ finder: anne, now: 239_999, random: BEAM_DIE }), { outcome: 'toc', knocks: 1 });
  // Someone else's knocks do not add up with hers.
  assert.deepEqual(press({ finder: finder('bob'), now: 240_000, random: BEAM_DIE }), { outcome: 'toc', knocks: 1 });
  assert.equal(mishapOf('anne', 240_000), null);
});

test('mostly, the third knock brings the beam: the knocker floats for a minute, for everyone, with one line', () => {
  const anne = finder('anne');
  const now = Date.now();
  assert.deepEqual(third(anne, now, BEAM_DIE), { outcome: 'beam', seconds: 60 });
  assert.deepEqual(mishapOf('anne', now + 2_001), { kind: 'beam', at: now + 2_000, until: now + 2_000 + BEAM_MS, stuck: true });
  assert.match(stuckFor('anne', now + 2_001).why, /rayon tracteur/);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['s’est fait aspirer par un rayon tracteur']);
  assert.equal(has('v:anne', ALIEN), false);

  // While it lasts, knocks are refused with the seconds left; after it, the saucer rests, silent.
  assert.deepEqual(press({ finder: anne, now: now + 32_000, random: ALIEN_DIE }), { outcome: 'beamed', seconds: 30 });
  assert.deepEqual(press({ finder: anne, now: now + 62_000, random: ALIEN_DIE }), { outcome: 'rest' });
  assert.equal(journalOf(null).length, 1);
});

test('after it answered, the saucer is silent for that owner for 90 seconds, then counts from one again', () => {
  const anne = finder('anne');
  third(anne, 0, ALIEN_DIE);
  assert.deepEqual(press({ finder: anne, now: 2_000 + REST_MS - 1, random: ALIEN_DIE }), { outcome: 'rest' });
  // Someone else is not kept waiting.
  assert.deepEqual(press({ finder: finder('bob'), now: 3_000, random: ALIEN_DIE }), { outcome: 'toc', knocks: 1 });
  assert.deepEqual(press({ finder: anne, now: 2_000 + REST_MS, random: ALIEN_DIE }), { outcome: 'toc', knocks: 1 });
});

test('now and then the hatch hands over the alien; someone who has it gets a wave of antennae', () => {
  const anne = finder('anne');
  assert.deepEqual(third(anne, 0, ALIEN_DIE), { outcome: 'alien', found: 'body-alien' });
  assert.equal(has('v:anne', ALIEN), true);
  assert.equal(mishapOf('anne', 3_000), null);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Alien (rare)']);
  assert.deepEqual(third(anne, 2_000 + REST_MS, ALIEN_DIE), { outcome: 'wave' });
  assert.equal(journalOf(null).length, 1);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  const guest = finder('gus', { guest: true });
  assert.deepEqual(third(guest, 0, ALIEN_DIE), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, now: 0, random: ALIEN_DIE }), {});
  assert.equal(has('v:gus', ALIEN), false);
  assert.equal(mishapOf('gus', 3_000), null);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.1' },
      body: JSON.stringify({ egg: 'saucer' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});

test('luck doubles the chance of the alien, for whoever made an offering only', () => {
  bless('v:anne', 0);
  assert.equal(third(finder('anne'), 0, () => 0.08).outcome, 'alien');
  assert.equal(third(finder('bob'), 0, () => 0.08).outcome, 'beam');
});
