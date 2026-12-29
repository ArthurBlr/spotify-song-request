import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import {
  act,
  APART_MS,
  cleanAvatar,
  closeVote,
  comeBack,
  crown,
  HOST_EXTRA,
  jailedFor,
  journalOf,
  markPresent,
  note,
  onNote,
  personOf,
  playSound,
  presentCount,
  presentPeople,
  resetRoom,
  roomOf,
  skipTally,
  soundWait,
  stayApart,
  voteToJail,
  voteToSkip,
  wear,
} from '../lib/room.js';
import { fillBoard } from './pads.js';
import { OPEN } from '../public/won.js';

beforeEach(resetRoom);

// The sounds of the board, by name.
const pads = fillBoard();

test('a browser that stopped polling is no longer present', () => {
  markPresent('a', 0);
  markPresent('b', 10_000);
  assert.equal(presentCount(30_000), 2);
  assert.equal(presentCount(45_000), 1);
  markPresent('a', 46_000);
  assert.equal(presentCount(46_000), 2);
});

test('a skip needs more than half of the people present', () => {
  for (const [people, needed] of [[1, 1], [2, 2], [3, 2], [4, 3], [5, 3], [10, 6]]) {
    resetRoom();
    for (let i = 0; i < people; i += 1) markPresent(`v${i}`, 0);
    assert.equal(skipTally('track', 'v0', 0).needed, needed, `${people} present`);
  }
});

test('the vote of someone who left stops counting', () => {
  for (const id of ['a', 'b', 'c']) markPresent(id, 0);
  assert.deepEqual(voteToSkip('track', 'a', 0), { votes: 1, needed: 2, voted: true });

  markPresent('b', 30_000);
  markPresent('c', 30_000);
  assert.deepEqual(skipTally('track', 'b', 45_000), { votes: 0, needed: 2, voted: false });

  // Back on the page: the vote counts again.
  markPresent('a', 50_000);
  assert.equal(skipTally('track', 'b', 50_000).votes, 1);
});

test('votes do not carry over to the next track', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  voteToSkip('first', 'a', 0);
  assert.deepEqual(skipTally('second', 'a', 1_000), { votes: 0, needed: 2, voted: false });
});

test('a skipped track takes its votes with it', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  voteToSkip('track', 'a', 0);
  closeVote();
  assert.deepEqual(skipTally('track', 'b', 1_000), { votes: 0, needed: 2, voted: false });
  // Nothing plays: nothing to vote on.
  assert.equal(skipTally(null, 'a', 1_000), null);
  assert.equal(voteToSkip(null, 'a', 1_000), null);
});

test('an avatar is a short name and three choices, whatever was sent', () => {
  assert.deepEqual(cleanAvatar({ name: 'Zoé', style: 1, color: 2, body: 1, extra: 1 }), {
    name: 'Zoé',
    style: 1,
    color: 2,
    body: 1,
    extra: 1,
  });
  assert.equal(cleanAvatar({ name: ' à  la\tligne\n' }).name, 'à la ligne');
  // Sixteen characters as people count them, an emoji being one.
  assert.equal(cleanAvatar({ name: '🎧'.repeat(20) }).name, '🎧'.repeat(16));
  // Nothing that could reverse the reading order of what follows.
  assert.equal(cleanAvatar({ name: 'abc\u202Edef' }).name, 'abcdef');
  assert.deepEqual(cleanAvatar({ name: 42, color: 1.5, body: 32, extra: '3' }), {
    name: '',
    style: 0,
    color: 0,
    body: 0,
    extra: 0,
  });
  for (const junk of [null, undefined, 'text', 7]) assert.equal(cleanAvatar(junk), null);

  // From 100 on, a choice is reserved: kept for a visitor who holds a code, dropped for the others.
  const special = { name: '', style: 0, color: 101, body: 100, extra: 131 };
  assert.deepEqual(cleanAvatar(special, { vip: true }), special);
  assert.deepEqual(cleanAvatar(special), { name: '', style: 0, color: 0, body: 0, extra: 0 });
  assert.equal(cleanAvatar({ color: 132 }, { vip: true }).color, 0);
  assert.equal(cleanAvatar({ color: 50 }, { vip: true }).color, 0);
});

test('only the first choices of each list are open to all: the others are won, kept for their owners', () => {
  assert.deepEqual(OPEN, { style: 2, color: 3, body: 2, extra: 2 });
  const first = { name: '', style: 0, color: 0, body: 0, extra: 0 };
  for (const [field, n] of Object.entries(OPEN)) {
    assert.equal(cleanAvatar({ ...first, [field]: n - 1 })[field], n - 1, field);
    // The next one was open to all once, and is won now: the first choice for anyone who does not own it.
    assert.equal(cleanAvatar({ ...first, [field]: n })[field], 0, field);
    assert.equal(cleanAvatar({ ...first, [field]: n }, { vip: true, admin: true, host: true })[field], 0, field);
    assert.equal(cleanAvatar({ ...first, [field]: n }, { won: { [field]: [n] } })[field], n, field);
  }
  const worn = { name: 'Zoé', style: 1, color: 7, body: 4, extra: 6 };
  assert.deepEqual(cleanAvatar(worn), { ...worn, color: 0, body: 0, extra: 0 });
  assert.deepEqual(cleanAvatar(worn, { won: { color: [7], body: [4], extra: [6] } }), worn);
});

test('from 200 on, a choice is the admin’s: a code holder does not get it, the admin gets both', () => {
  const boss = { name: '', style: 0, color: 100, body: 200, extra: 0 };
  assert.deepEqual(cleanAvatar(boss), { ...boss, color: 0, body: 0 });
  assert.deepEqual(cleanAvatar(boss, { vip: true }), { ...boss, body: 0 });
  assert.deepEqual(cleanAvatar(boss, { admin: true }), boss);
  assert.equal(cleanAvatar({ body: 232 }, { vip: true, admin: true }).body, 0);
});

test('the accessory « Couronne » is the host’s: anyone else, admin or code holder, gets the first one', () => {
  const crowned = { name: '', style: 0, color: 0, body: 0, extra: HOST_EXTRA };
  assert.equal(HOST_EXTRA, 4);
  assert.equal(cleanAvatar(crowned).extra, 0);
  assert.equal(cleanAvatar(crowned, { vip: true, admin: true }).extra, 0);
  assert.deepEqual(cleanAvatar(crowned, { vip: true, admin: true, host: true }), crowned);
  // The same number in another list says nothing of the crown.
  assert.equal(cleanAvatar({ body: HOST_EXTRA }, { host: true }).body, 0);
  assert.equal(cleanAvatar({ body: HOST_EXTRA }, { won: { body: [HOST_EXTRA] } }).body, HOST_EXTRA);
});

test('only the host wears the crown over the head, for everyone to see', () => {
  for (const id of ['host', 'admin', 'vip', 'plain']) markPresent(id, 0);
  wear('host', null, true, true);
  crown('host', true);
  wear('admin', null, true, true);
  crown('admin', false);
  wear('vip', null, true, false);
  wear('plain', null);
  const seen = presentPeople('plain', 1_000).map(({ vip, admin, host }) => ({ vip, admin, host }));
  assert.deepEqual(seen, [
    { vip: true, admin: true, host: true },
    { vip: true, admin: true, host: undefined },
    { vip: true, admin: undefined, host: undefined },
    { vip: false, admin: undefined, host: undefined },
  ]);
  // No longer the host (its code was taken off the list): no crown.
  crown('host', false);
  assert.equal(presentPeople('plain', 1_000)[0].host, undefined);
  // Someone who is not on the page is not crowned.
  crown('gone', true);
  assert.equal(presentPeople('plain', 1_000).length, 4);
});

test('people are listed with their avatar for as long as they stay', () => {
  const look = cleanAvatar({ name: 'A', color: 1 });
  markPresent('a', 0);
  wear('a', look);
  markPresent('b', 10_000);
  wear('gone', look); // not on the page: nothing to remember

  const people = presentPeople('b', 20_000);
  assert.deepEqual(
    people.map(({ you, avatar }) => ({ you, avatar })),
    [
      { you: false, avatar: look },
      { you: true, avatar: null },
    ],
  );
  assert.notEqual(people[0].key, people[1].key);
  assert.equal(presentPeople('b', 21_000)[0].key, people[0].key);

  // "a" stopped polling: gone from the list, and their avatar with them.
  assert.equal(presentPeople('b', 45_000).length, 1);
  markPresent('a', 46_000);
  assert.equal(presentPeople('b', 46_000).find((person) => !person.you).avatar, null);
});

test('no more than thirty people are drawn, the latest ones', () => {
  for (let i = 0; i < 35; i += 1) markPresent(`v${i}`, i);
  const people = presentPeople('v34', 100);
  assert.equal(people.length, 30);
  assert.equal(people.at(-1).you, true);
  assert.equal(presentCount(100), 35);
});

test('what an avatar did is handed out long enough for every page to get it, then dropped', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  assert.equal(act('a', 'emoji', '🔥', { now: 1_000 }), true);
  assert.equal(act('a', 'emoji', '<script>', { now: 1_000 }), false);
  assert.equal(act('a', 'constructor', 'name', { now: 1_000 }), false);
  assert.equal(act('nobody', 'emoji', '🔥', { now: 1_000 }), false);

  const done = (now) => presentPeople('b', now).find((person) => !person.you).acts;
  assert.deepEqual(done(2_000), [{ at: 1_000, kind: 'emoji', value: '🔥' }]);
  // A page polls every 15 seconds at its slowest.
  assert.equal(done(17_000).length, 1);
  assert.deepEqual(done(21_000), []);

  // Several in a row are all kept, in order, each with its own time.
  act('a', 'emoji', '👏', { now: 22_000 });
  act('a', 'move', 'spin', { now: 22_000 });
  act('a', 'say', 'Encore !', { now: 22_000 });
  assert.deepEqual(done(23_000), [
    { at: 22_000, kind: 'emoji', value: '👏' },
    { at: 22_001, kind: 'move', value: 'spin' },
    { at: 22_002, kind: 'say', value: 'Encore !' },
  ]);

  // No more than five are kept: the oldest go first.
  for (let i = 0; i < 6; i += 1) act('a', 'emoji', '🔥', { now: 30_000 + i });
  assert.equal(done(30_010).length, 5);

  // Gone with the person who did them.
  markPresent('b', 60_000);
  markPresent('a', 71_000);
  assert.deepEqual(done(71_000), []);
});

test('a gift goes to someone else who is here', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  const [a, b] = presentPeople('b', 0);
  assert.equal(act('a', 'gift', '👏', { to: b.key, now: 1_000 }), true);
  assert.deepEqual(presentPeople('b', 2_000)[0].acts, [{ at: 1_000, kind: 'gift', value: '👏', to: b.key }]);
  assert.equal(act('a', 'gift', '👏', { to: a.key, now: 1_000 }), false);
  assert.equal(act('a', 'gift', '👏', { to: 'elsewhere', now: 1_000 }), false);
  assert.equal(act('a', 'gift', '🔥', { to: b.key, now: 1_000 }), false);
});

test('a sound is for someone on the page, who then waits twenty seconds before the next one', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  assert.deepEqual(playSound('a', pads.gong, { now: 1_000 }), { outcome: 'played', wait: { seconds: 20, why: 'mine' } });
  // Everyone gets it, as anything else an avatar does.
  assert.deepEqual(presentPeople('b', 2_000)[0].acts, [{ at: 1_000, kind: 'sound', value: pads.gong }]);
  assert.deepEqual(playSound('a', pads.tada, { now: 20_999 }), { outcome: 'wait', wait: { seconds: 1, why: 'mine' } });
  assert.equal(playSound('a', pads.tada, { now: 21_000 }).outcome, 'played');
  // The others have their own wait, not this one.
  assert.equal(soundWait('b', false, 21_000), null);

  for (const name of ['fart', 'constructor', 'toString', '']) assert.equal(playSound('b', name, { now: 22_000 }).outcome, 'unknown');
  assert.equal(playSound('nobody', pads.gong, { now: 22_000 }).outcome, 'unknown');
  // Neither counts, nor shows: the first sound is too old to be handed out.
  assert.deepEqual(presentPeople('b', 22_000)[0].acts.map(({ value }) => value), [pads.tada]);

  // Who holds a code does not wait.
  assert.deepEqual(playSound('b', pads.gong, { vip: true, now: 23_000 }), { outcome: 'played', wait: null });
  assert.equal(playSound('b', pads.boing, { vip: true, now: 23_000 }).outcome, 'played');
});

test('the room hears four sounds at most in thirty seconds', () => {
  for (const id of ['a', 'b', 'c', 'd', 'e']) markPresent(id, 0);
  ['a', 'b', 'c', 'd'].forEach((id, i) => {
    playSound(id, pads.tada, { now: i * 1_000 });
  });
  assert.deepEqual(soundWait('e', false, 3_000), { seconds: 27, why: 'room' });
  assert.deepEqual(soundWait('e', true, 3_000), { seconds: 27, why: 'room' });
  // Held back twice, the longer wait is the one that counts.
  assert.deepEqual(soundWait('d', false, 3_000), { seconds: 27, why: 'room' });
  assert.deepEqual(soundWait('d', false, 25_000), { seconds: 5, why: 'room' });

  assert.equal(playSound('e', pads.gong, { now: 29_999 }).outcome, 'wait');
  // The first one is thirty seconds old: its place is free.
  assert.deepEqual(playSound('e', pads.gong, { now: 30_000 }), { outcome: 'played', wait: { seconds: 20, why: 'mine' } });
  assert.deepEqual(soundWait('a', false, 30_000), { seconds: 1, why: 'room' });
  assert.equal(soundWait('a', false, 31_000), null);
});

test('someone is named with the avatar they wear, or the one they had once they have left', () => {
  markPresent('a', 0);
  wear('a', cleanAvatar({ name: 'Ada' }));
  markPresent('b', 0);
  const ada = personOf('a', 'b');
  assert.deepEqual(ada, { key: ada.key, name: 'Ada', you: false, avatar: cleanAvatar({ name: 'Ada' }) });
  assert.equal(personOf('a', 'a').you, true);

  // "a" is gone from the page: the avatar given along stands for them.
  markPresent('b', 50_000);
  presentCount(50_000);
  assert.equal(personOf('a', 'b').name, '');
  assert.equal(personOf('a', 'b', cleanAvatar({ name: 'Ada' })).name, 'Ada');
});

test('it takes more than half of those who may vote, and two votes at least, to send someone to jail', () => {
  const key = (id) => personOf(id, null).key;
  for (const id of ['a', 'b']) markPresent(id, 0);
  // Two people: one cannot send the other away alone.
  assert.deepEqual(voteToJail('a', key('b'), 0).tally, { votes: 1, needed: 2, voted: true });
  assert.equal(jailedFor('b', 0), 0);

  for (const id of ['c', 'd']) markPresent(id, 0);
  assert.deepEqual(voteToJail('c', key('b'), 1_000).tally, { votes: 2, needed: 3, voted: true });
  const sent = voteToJail('d', key('b'), 2_000);
  assert.equal(sent.outcome, 'sent');
  assert.equal(jailedFor('b', 2_000), 600);
  assert.equal(voteToJail('a', key('b'), 3_000).outcome, 'jailed');
  assert.equal(voteToJail('a', key('a'), 3_000).outcome, 'self');
  assert.equal(voteToJail('a', 'nobody', 3_000).outcome, 'unknown');

  // In jail, their vote no longer counts, nor do they count among those who vote.
  assert.deepEqual(skipTally('track', 'a', 3_000), { votes: 0, needed: 2, voted: false });
  voteToSkip('track', 'b', 3_000);
  assert.equal(skipTally('track', 'a', 3_000).votes, 0);
  const seen = presentPeople('a', 3_000).find((person) => person.key === key('b'));
  assert.equal(seen.jailed, 599);
  assert.equal(seen.jail, null);

  // Ten minutes later, they are free.
  for (const id of ['a', 'b', 'c', 'd']) markPresent(id, 602_000);
  assert.equal(jailedFor('b', 602_000), 0);
});

test('a vote to send someone to jail lasts five minutes', () => {
  const key = (id) => personOf(id, null).key;
  for (const id of ['a', 'b', 'c']) markPresent(id, 0);
  voteToJail('a', key('c'), 0);
  for (const id of ['a', 'b', 'c']) markPresent(id, 299_000);
  assert.equal(presentPeople('b', 299_000).find((person) => person.key === key('c')).jail.votes, 1);
  for (const id of ['a', 'b', 'c']) markPresent(id, 301_000);
  assert.equal(presentPeople('b', 301_000).find((person) => person.key === key('c')).jail, null);
  assert.equal(voteToJail('b', key('c'), 301_000).outcome, 'counted');
});

test('the journal keeps the last thirty lines, the latest first, with who did each', () => {
  markPresent('a', 0);
  wear('a', cleanAvatar({ name: 'Ada' }));
  const heard = [];
  onNote((line) => heard.push(line));
  note('a', 'a monté le volume à 40 %', 1_000);
  note(null, '« Titre » a été passé', 2_000);
  assert.deepEqual(
    journalOf('a').map(({ at, who, text }) => [at, who?.name ?? null, who?.you ?? null, text]),
    [
      [2_000, null, null, '« Titre » a été passé'],
      [1_000, 'Ada', true, 'a monté le volume à 40 %'],
    ],
  );
  assert.deepEqual(heard.map(({ name, text }) => [name, text]), [
    ['Ada', 'a monté le volume à 40 %'],
    ['', '« Titre » a été passé'],
  ]);

  // The name is the one they had at the time.
  wear('a', cleanAvatar({ name: 'Bea' }));
  assert.equal(journalOf('a')[1].who.name, 'Ada');

  for (let i = 0; i < 40; i += 1) note('a', `ligne ${i}`, 3_000 + i);
  const lines = journalOf('a');
  assert.equal(lines.length, 30);
  assert.equal(lines[0].text, 'ligne 39');
});

test('people in a room apart see each other and nobody else, and the main room does not see them', () => {
  for (const id of ['a', 'b', 'c', 'd']) markPresent(id, 0);
  const seenBy = (id, now = 1_000) => presentPeople(id, now).map((person) => person.key).sort();
  const keys = (...ids) => ids.map((id) => presentPeople(id, 1_000).find((person) => person.you).key).sort();
  const everyone = seenBy('a');
  assert.equal(everyone.length, 4);

  assert.equal(stayApart('c', 'cellar', 1_000), true);
  assert.equal(stayApart('d', 'cellar', 1_000), true);
  assert.equal(roomOf('c', 1_000), 'cellar');
  assert.equal(roomOf('a', 1_000), null);
  assert.deepEqual(seenBy('a'), keys('a', 'b'));
  assert.deepEqual(seenBy('c'), keys('c', 'd'));
  // Another room apart is apart from that one too.
  assert.equal(stayApart('b', 'attic', 1_000), true);
  assert.deepEqual(seenBy('b'), keys('b'));
  assert.deepEqual(seenBy('a'), keys('a'));
  // Everyone still counts as present: the music is the same for all.
  assert.equal(presentCount(1_000), 4);

  comeBack('d', 1_000);
  assert.equal(roomOf('d', 1_000), null);
  assert.deepEqual(seenBy('a'), keys('a', 'd'));
  assert.deepEqual(seenBy('c'), keys('c'));
});

test('a room apart is left once the browser stops saying it is there; nobody is there without the page open', () => {
  markPresent('a', 0);
  markPresent('b', 0);
  assert.equal(stayApart('b', 'cellar', 0), true);
  assert.equal(stayApart('nobody', 'cellar', 0), false);
  assert.equal(stayApart('a', '', 0), false);
  assert.equal(roomOf('nobody', 0), null);

  markPresent('a', 30_000);
  markPresent('b', 30_000);
  assert.equal(roomOf('b', APART_MS - 1), 'cellar');
  assert.equal(presentPeople('a', 60_000).length, 1);
  // Saying it again keeps them there.
  assert.equal(stayApart('b', 'cellar', 60_000), true);
  assert.equal(roomOf('b', APART_MS + 1), 'cellar');
  markPresent('a', 60_000 + APART_MS);
  markPresent('b', 60_000 + APART_MS);
  assert.equal(roomOf('b', 60_000 + APART_MS), null);
  assert.equal(presentPeople('a', 60_000 + APART_MS).length, 2);
});

test('a gift goes to someone in the same room only', () => {
  for (const id of ['a', 'b', 'c']) markPresent(id, 0);
  const keyOfB = presentPeople('b', 0).find((person) => person.you).key;
  const keyOfC = presentPeople('c', 0).find((person) => person.you).key;
  stayApart('c', 'cellar', 0);
  assert.equal(act('a', 'gift', '👏', { to: keyOfB, now: 1 }), true);
  assert.equal(act('a', 'gift', '👏', { to: keyOfC, now: 2 }), false);
  stayApart('a', 'cellar', 3);
  assert.equal(act('a', 'gift', '👏', { to: keyOfC, now: 4 }), true);
  assert.equal(act('a', 'gift', '👏', { to: keyOfB, now: 5 }), false);
});
