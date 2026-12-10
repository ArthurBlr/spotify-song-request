// The tuner of the pirate radio (lib/eggs/dial.js): a needle per owner that
// moves one step at a time and stops at both ends, how close it is to the
// station of the day, the station that moves at midnight in Paris and cannot
// be read without the secret, and the antennas handed out on it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

process.env.LAVALINK_URL = 'http://lavalink.test';
process.env.LAVALINK_PASSWORD = 'secret';
process.env.SECRET = 'a-secret-for-the-tests-0123456789';
delete process.env.ACCESS_CODE;
delete process.env.ADMIN_CODE_HASHES;

const dial = await import('../lib/eggs/dial.js');
const { POST: pressRoute } = await import('../api/egg.js');
const { eggOf, resetEggs } = await import('../lib/eggs.js');
const { EGGS: PAGE_EGGS } = await import('../public/eggs.js');
const { resetPeople, setMode } = await import('../lib/people.js');
const { grant, has, itemOf, owns, resetWardrobe } = await import('../lib/wardrobe.js');
const { journalOf, resetRoom } = await import('../lib/room.js');

const { ANTENNAS, FORGET_MS, JINGLES, LEVELS, START, STEPS, dayOf, levelOf, press, resetDial, stationOn } = dial;

const finder = (name, more = {}) => ({ visitorId: name, personId: null, owner: `v:${name}`, admin: false, guest: false, ...more });
// Noon in Paris, a winter day: Paris is an hour ahead of UTC.
const NOW = Date.parse('2026-12-10T11:00:00Z');
const STATION = stationOn(NOW);

/** Presses the tuner `times` times towards `move` for `who`, a second apart, and gives the last answer. */
function turn(who, move, times, { now = NOW, random = () => 0 } = {}) {
  let told = {};
  for (let i = 0; i < times; i += 1) told = press({ finder: who, body: { move }, now: now + i * 1000, random });
  return told;
}

/** Takes `who`'s needle from the middle to `step`. */
function tuneTo(who, step, options) {
  return step < START ? turn(who, 'down', START - step, options) : turn(who, 'up', step - START, options);
}

beforeEach(() => {
  resetEggs();
  resetRoom();
  resetPeople();
  resetWardrobe();
  resetDial();
});

test('the tuner is an egg on both sides, and hands out the antennas of the wardrobe', () => {
  assert.equal(eggOf('dial').press, press);
  assert.ok(PAGE_EGGS.some((egg) => egg.id === 'dial'));
  assert.equal(STEPS, 24);
  assert.equal(START, 12);
  assert.equal(FORGET_MS, 600_000);
  assert.equal(ANTENNAS, 'extra-antennas');
  assert.equal(itemOf(ANTENNAS).name, 'Antennes');
  assert.deepEqual(LEVELS, ['static', 'voice', 'near', 'station']);
});

test('the needle starts in the middle, moves one step at a time, and stops at both ends', () => {
  const anne = finder('anne');
  assert.equal(press({ finder: anne, body: { move: 'down' }, now: NOW }).step, START - 1);
  assert.equal(press({ finder: anne, body: { move: 'up' }, now: NOW + 1 }).step, START);
  assert.equal(press({ finder: anne, body: { move: 'up' }, now: NOW + 2 }).step, START + 1);
  // Down to the bottom of the band, and once more: it stays there and says so.
  resetDial();
  const bottom = turn(anne, 'down', START);
  assert.equal(bottom.step, 0);
  assert.equal(bottom.edge, undefined);
  const stuck = press({ finder: anne, body: { move: 'down' }, now: NOW + 60_000 });
  assert.equal(stuck.step, 0);
  assert.equal(stuck.edge, true);
  // Up to the top, past it.
  const top = turn(anne, 'up', STEPS + 5, { now: NOW + 120_000 });
  assert.equal(top.step, STEPS - 1);
  assert.equal(top.edge, true);
});

test('each owner has their own needle, forgotten after ten minutes without a press', () => {
  turn(finder('anne'), 'down', 3);
  assert.equal(press({ finder: finder('bob'), body: { move: 'up' }, now: NOW + 5000 }).step, START + 1);
  // Just under ten minutes after her last press, the needle of Anne is where she left it.
  assert.equal(press({ finder: finder('anne'), body: { move: 'down' }, now: NOW + 2000 + FORGET_MS - 1 }).step, START - 4);
  // Ten minutes later, it is back in the middle.
  assert.equal(press({ finder: finder('anne'), body: { move: 'up' }, now: NOW + 2000 + 2 * FORGET_MS }).step, START + 1);
});

test('a press that moves nothing the page may send gets nothing, and changes nothing', () => {
  for (const body of [{}, { move: 'left' }, { move: 3 }, { step: STATION }, null]) {
    assert.deepEqual(press({ finder: finder('anne'), body, now: NOW }), {});
  }
  assert.equal(press({ finder: finder('anne'), body: { move: 'up' }, now: NOW }).step, START + 1);
});

test('how close the needle is: static, a voice, almost there, the station', () => {
  assert.equal(levelOf(10, 10), 'station');
  assert.equal(levelOf(9, 10), 'near');
  assert.equal(levelOf(11, 10), 'near');
  assert.equal(levelOf(12, 10), 'voice');
  assert.equal(levelOf(6, 10), 'voice');
  assert.equal(levelOf(14, 10), 'voice');
  assert.equal(levelOf(5, 10), 'static');
  assert.equal(levelOf(15, 10), 'static');
  // Along the whole band, as the server answers a press.
  for (let step = 0; step < STEPS; step += 1) {
    resetDial();
    resetWardrobe();
    if (step === START) continue;
    const told = tuneTo(finder('anne'), step);
    assert.equal(told.step, step);
    assert.equal(told.level, levelOf(step, STATION), `step ${step}`);
    // Off the station, nothing tells where it is.
    if (step !== STATION) assert.deepEqual(Object.keys(told).sort(), ['level', 'step']);
  }
});

test('the station is the same all day in Paris, moves at its midnight, and never sits where the needle starts', () => {
  assert.equal(dayOf(NOW), '2026-12-10');
  // Midnight in Paris is 23:00 UTC in winter, 22:00 in summer.
  assert.equal(dayOf(Date.parse('2026-12-10T22:59:59Z')), '2026-12-10');
  assert.equal(dayOf(Date.parse('2026-12-10T23:00:00Z')), '2026-12-11');
  assert.equal(dayOf(Date.parse('2026-07-01T21:59:59Z')), '2026-07-01');
  assert.equal(dayOf(Date.parse('2026-07-01T22:00:00Z')), '2026-07-02');
  assert.equal(stationOn(Date.parse('2026-12-09T23:00:00Z')), STATION);
  assert.equal(stationOn(Date.parse('2026-12-10T22:59:59Z')), STATION);

  const days = Array.from({ length: 60 }, (_, i) => Date.parse('2026-12-01T11:00:00Z') + i * 86_400_000);
  const stations = days.map((day) => stationOn(day));
  assert.ok(stations.every((step) => Number.isInteger(step) && step >= 0 && step < STEPS && step !== START));
  assert.ok(new Set(stations).size >= 10, 'the station moves from day to day');
  // Another secret, other stations: the code alone does not say where it is.
  const others = days.map((day) => stationOn(day, 'another-secret-0123456789abcdef'));
  assert.ok(others.some((step, i) => step !== stations[i]));
  // The page knows nothing of it.
  const page = readFileSync(new URL('../public/eggs/dial.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /secret|hmac|stationOn/i);
});

test('on the station: a jingle, and the antennas; whoever has them still hears it', () => {
  assert.ok(JINGLES.length >= 6);
  assert.equal(new Set(JINGLES).size, JINGLES.length);
  const anne = finder('anne');
  const told = tuneTo(anne, STATION, { random: () => 0.99 });
  assert.deepEqual(told, { step: STATION, level: 'station', said: JINGLES.at(-1), found: ANTENNAS });
  assert.equal(has('v:anne', ANTENNAS), true);
  assert.deepEqual(journalOf(null).map((line) => line.text), ['a déniché : Antennes']);

  // Off and back on: the station again, another jingle, nothing more to find.
  const away = STATION === 0 ? 'up' : 'down';
  const back = away === 'up' ? 'down' : 'up';
  press({ finder: anne, body: { move: away }, now: NOW + 100_000 });
  const again = press({ finder: anne, body: { move: back }, now: NOW + 101_000, random: () => 0 });
  assert.deepEqual(again, { step: STATION, level: 'station', said: JINGLES[0] });
  assert.equal(journalOf(null).length, 1);

  // Someone who had the antennas from elsewhere hears the station too.
  grant('v:bob', ANTENNAS, NOW);
  const bob = tuneTo(finder('bob'), STATION, { random: () => 0.5 });
  assert.deepEqual(bob, { step: STATION, level: 'station', said: JINGLES[Math.floor(0.5 * JINGLES.length)] });
  assert.equal(journalOf(null).length, 1);
});

test('the station of another day is elsewhere for a needle on today’s', () => {
  const tomorrow = NOW + 86_400_000;
  const later = stationOn(tomorrow);
  const told = tuneTo(finder('carl'), later, { now: tomorrow });
  assert.equal(told.level, 'station');
  assert.equal(told.step, later);
  // Today's step, the next day, is not the station, unless it fell on the same one.
  if (later !== STATION) assert.notEqual(tuneTo(finder('dana'), STATION, { now: tomorrow }).level, 'station');
});

test('nothing for a guest, nor for a request without a visitor, and the route refuses guests', async () => {
  assert.deepEqual(press({ finder: finder('gus', { guest: true }), body: { move: 'up' }, now: NOW }), {});
  assert.deepEqual(press({ finder: { visitorId: null, owner: null }, body: { move: 'up' }, now: NOW }), {});
  assert.deepEqual(press({ finder: null, body: { move: 'up' }, now: NOW }), {});
  // A guest moved no needle: once let in, it starts from the middle.
  assert.equal(press({ finder: finder('gus'), body: { move: 'up' }, now: NOW }).step, START + 1);
  assert.deepEqual(owns('v:gus'), []);

  setMode('invite');
  const res = await pressRoute(
    new Request('http://localhost/api/egg', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.9.0.1' },
      body: JSON.stringify({ egg: 'dial', move: 'up' }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'guest');
  assert.deepEqual(journalOf(null), []);
});
