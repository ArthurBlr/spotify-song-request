// The robots that box in the ring of the pit (lib/eggs/pit.js): one bet per
// owner and per round, on one robot or the other; the round of a track ends
// as its bets close, a little before its end, or when the track changes; the
// round of the silence lasts two minutes. One toss for everyone: the gloves
// for a first win, cheers after, a black eye for a bet on the loser. The time
// and the dice are given here, and the track that plays goes through
// lib/lineup.js.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
process.env.COOLDOWN_SECONDS = '0';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const pit = await import('../lib/eggs/pit.js');
const { POST: route } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { mishapKind } = await import('../public/mishaps.js');
const { mishapOf, resetMishaps, stuckFor } = await import('../lib/mishaps.js');
const { enqueue, LEAD_IN_MS, putOn, resetLineup, setPaused, takeOff } = await import('../lib/lineup.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { journalOf, resetRoom } = await import('../lib/room.js');
const { grant, has, itemOf, resetWardrobe } = await import('../lib/wardrobe.js');

const { CHANCES, CLOSE_MS, GLOVES, IDLE_ROUND_MS, ROBOTS, SHINER_MS, STALE_MS, press, resetPit } = pit;
const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
// The coin: under one half the brute wins, the stilt otherwise.
const BRUTE = () => 0.1;
const STILT = () => 0.9;
const bet = (who, robot, now, random = BRUTE) => press({ finder: who, body: { robot }, now, random });
const peek = (who, now, random = BRUTE) => press({ finder: who, body: { peek: true }, now, random });
const LENGTH = 200_000;

/** Puts track `uri` on at `now`, in place of whatever played: it starts LEAD_IN_MS later and lasts LENGTH. */
function playing(uri, now) {
  takeOff();
  enqueue({ uri, track: { name: uri, durationMs: LENGTH }, by: 'x', avatar: null }, now);
  putOn(null, now);
}
// When the bets of a track put on at `now` close.
const closing = (now) => now + LEAD_IN_MS + LENGTH - CLOSE_MS;

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetMishaps();
  resetWardrobe();
  resetLineup();
  resetPit();
});

test('the pit is an egg on both sides, the gloves an accessory, and a black eye a mishap that lets one walk', () => {
  assert.equal(eggOf('pit').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'pit'));
  assert.deepEqual(itemOf(GLOVES), { id: 'extra-gloves', list: 'extra', n: 320, name: 'Gants de boxe', rare: false });
  assert.equal(mishapKind('shiner').stuck, false);
  assert.deepEqual(ROBOTS, ['brute', 'stilt']);
  assert.deepEqual(CHANCES, { brute: 0.5 });
  assert.equal(IDLE_ROUND_MS, 120_000);
  assert.equal(SHINER_MS, 120_000);
});

test('one bet per owner and per round, which cannot be changed', () => {
  playing('t1', 0);
  const anne = finder('anne');
  assert.deepEqual(bet(anne, 'stilt', 10_000), { outcome: 'bet', robot: 'stilt', seconds: (closing(0) - 10_000) / 1000 });
  assert.deepEqual(bet(anne, 'brute', 11_000), { outcome: 'already', robot: 'stilt', seconds: (closing(0) - 11_000) / 1000 });
  assert.deepEqual(peek(anne, 12_000), { outcome: 'waiting', robot: 'stilt', seconds: (closing(0) - 12_000) / 1000 });
  assert.deepEqual(peek(finder('bob'), 12_000), { outcome: 'none' });
  assert.deepEqual(bet(anne, 'referee', 12_000), {});
  assert.deepEqual(journalOf(null), []);
});

test('the round of a track ends as its bets close: one toss for all, gloves for the winners, a black eye for the losers', () => {
  playing('t1', 0);
  const [anne, bob, carl] = [finder('anne'), finder('bob'), finder('carl')];
  bet(anne, 'brute', 10_000);
  bet(bob, 'stilt', 20_000);
  bet(carl, 'brute', 30_000);
  const end = closing(0);
  assert.equal(peek(anne, end - 1).outcome, 'waiting');
  // The coin falls once, at the first press past the end: the brute wins, whatever the dice say later.
  assert.deepEqual(peek(anne, end, BRUTE), { outcome: 'result', robot: 'brute', winner: 'brute', prize: 'gloves', found: GLOVES });
  assert.deepEqual(peek(bob, end + 1000, STILT), { outcome: 'result', robot: 'stilt', winner: 'brute', prize: 'shiner' });
  assert.deepEqual(bet(carl, 'stilt', end + 2000, STILT), { outcome: 'result', robot: 'brute', winner: 'brute', prize: 'gloves', found: GLOVES });
  assert.equal(has('v:anne', GLOVES), true);
  assert.equal(has('v:bob', GLOVES), false);
  // Told once only.
  assert.equal(peek(anne, end + 3000).outcome, 'none');
  // Bob's black eye, for everyone, for two minutes, and he may walk and dance.
  assert.deepEqual(mishapOf('bob', end + 1), { kind: 'shiner', at: end, until: end + SHINER_MS, stuck: false });
  assert.equal(stuckFor('bob', end + 1), null);
  assert.equal(mishapOf('bob', end + SHINER_MS), null);
  assert.deepEqual(
    journalOf(null).map((line) => line.text).sort(),
    ['a déniché : Gants de boxe', 'a déniché : Gants de boxe', 'a misé sur le mauvais robot'],
  );
});

test('the other way round: the stilt wins, and the bettors on the brute take the black eye', () => {
  playing('t1', 0);
  bet(finder('anne'), 'brute', 10_000);
  bet(finder('bob'), 'stilt', 10_000);
  assert.equal(peek(finder('anne'), closing(0), STILT).prize, 'shiner');
  assert.deepEqual(peek(finder('bob'), closing(0), BRUTE), { outcome: 'result', robot: 'stilt', winner: 'stilt', prize: 'gloves', found: GLOVES });
  assert.equal(mishapOf('anne', closing(0)).kind, 'shiner');
});

test('a winner who has the gloves already gets a cheer, and the journal says nothing', () => {
  grant('v:anne', GLOVES, 0);
  playing('t1', 0);
  bet(finder('anne'), 'brute', 10_000);
  assert.deepEqual(peek(finder('anne'), closing(0)), { outcome: 'result', robot: 'brute', winner: 'brute', prize: 'cheer' });
  assert.deepEqual(journalOf(null), []);
});

test('once the bets of a track are closed, the next track takes them', () => {
  playing('t1', 0);
  assert.deepEqual(bet(finder('anne'), 'brute', closing(0)), { outcome: 'closed' });
  assert.deepEqual(bet(finder('anne'), 'brute', closing(0) + CLOSE_MS - 1), { outcome: 'closed' });
  playing('t2', closing(0) + CLOSE_MS);
  assert.equal(bet(finder('anne'), 'brute', closing(0) + CLOSE_MS + 1).outcome, 'bet');
});

test('a track that changes before its end ends the round there', () => {
  playing('t1', 0);
  bet(finder('anne'), 'stilt', 10_000);
  playing('t2', 50_000);
  assert.deepEqual(peek(finder('anne'), 50_001, BRUTE), { outcome: 'result', robot: 'stilt', winner: 'brute', prize: 'shiner' });
  assert.equal(mishapOf('anne', 50_002).kind, 'shiner');
  // The same track put on again is another round.
  bet(finder('bob'), 'stilt', 60_000);
  playing('t2', 70_000);
  assert.equal(peek(finder('bob'), 70_001).outcome, 'result');
});

test('while a track is paused, the round waits, and its end is not a matter of time', () => {
  playing('t1', 0);
  bet(finder('anne'), 'brute', 10_000);
  setPaused(true, 20_000);
  assert.deepEqual(peek(finder('anne'), closing(0) + 60_000), { outcome: 'waiting', robot: 'brute', seconds: null });
  setPaused(false, closing(0) + 60_000);
  // It had played 18 s of its length when it stopped; it goes on from there.
  assert.equal(peek(finder('anne'), closing(0) + 60_001).seconds, Math.ceil((LENGTH - 18_001 - CLOSE_MS) / 1000));
});

test('on silence, a round lasts two minutes from its first bet, or until a track starts', () => {
  const anne = finder('anne');
  assert.deepEqual(bet(anne, 'brute', 1_000), { outcome: 'bet', robot: 'brute', seconds: 120 });
  assert.deepEqual(bet(finder('bob'), 'stilt', 61_000), { outcome: 'bet', robot: 'stilt', seconds: 60 });
  assert.deepEqual(peek(anne, 1_000 + IDLE_ROUND_MS - 1), { outcome: 'waiting', robot: 'brute', seconds: 1 });
  assert.equal(peek(anne, 1_000 + IDLE_ROUND_MS).prize, 'gloves');
  assert.equal(peek(finder('bob'), 1_000 + IDLE_ROUND_MS).prize, 'shiner');
  // A new round of silence starts with the next bet; a track ends it at once.
  bet(anne, 'stilt', 200_000);
  playing('t1', 210_000);
  assert.deepEqual(peek(anne, 210_001), { outcome: 'result', robot: 'stilt', winner: 'brute', prize: 'shiner' });
});

test('a round settled long after it closed hands out no black eye, but its result is told', () => {
  bet(finder('bob'), 'stilt', 0);
  const late = IDLE_ROUND_MS + STALE_MS;
  assert.deepEqual(peek(finder('bob'), late), { outcome: 'result', robot: 'stilt', winner: 'brute', prize: 'shiner' });
  assert.equal(mishapOf('bob', late + 1), null);
  assert.deepEqual(journalOf(null), []);
});

test('nothing for a guest, nor for a request without a visitor', async () => {
  assert.deepEqual(bet(finder('gus', { guest: true }), 'brute', 0), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, body: { robot: 'brute' }, now: 0, random: BRUTE }), {});
  assert.deepEqual(peek(finder('anne'), IDLE_ROUND_MS), { outcome: 'none' });

  setMode('invite');
  const res = await route(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.3' },
      body: JSON.stringify({ egg: 'pit', robot: 'brute' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
});
