// The cook's question and the back room it opens (api/secret.js, lib/secret.js):
// the handlers are called as the server calls them, with no network.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { GET as queue, POST as post } from '../api/queue.js';
import { GET as ask, POST as reply } from '../api/secret.js';
import { resetEvents } from '../lib/events.js';
import { resetLineup } from '../lib/lineup.js';
import { resetRoom } from '../lib/room.js';
import { AWAY_MS, hashOf, PASS_MS, QUESTION_MS, QUESTIONS, resetSecret, TRIES, wordsOf } from '../lib/secret.js';

const ORIGIN = 'https://songs.example';
const CODE = 'sésame 42';
let run = 0;

function call(path, { method = 'GET', code = CODE, headers = {}, body, type = 'application/json' } = {}) {
  return new Request(ORIGIN + path, {
    method,
    headers: {
      host: 'songs.example',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'songs.example',
      'x-forwarded-for': `10.9.0.${run}`,
      ...(code === null ? {} : { 'x-access-code': encodeURIComponent(code) }),
      ...(body === undefined ? {} : { 'content-type': type }),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** One visitor's browser: it keeps the cookies the server hands out and sends them back. */
function browser() {
  const jar = new Map();
  return async (handler, path, options = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await handler(call(path, { ...options, headers: { ...options.headers, ...(cookie && { cookie }) } }));
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1));
    }
    return res;
  };
}

// Everything the server answered in a test, as text: no answer may ever be in it.
let told = [];

/** What the cook has for this browser. */
async function comes(open) {
  const res = await open(ask, '/api/secret');
  const text = await res.text();
  told.push(text);
  return { status: res.status, ...JSON.parse(text) };
}

/** This browser answers the cook. */
async function answers(open, answer) {
  const res = await open(reply, '/api/secret', { method: 'POST', body: { answer } });
  const text = await res.text();
  told.push(text);
  return { status: res.status, ...JSON.parse(text) };
}

// The questions of the tests, with answers of their own: the cook's real answer is
// in no test. He keeps hashes; the words are here for the tests to type them.
const ANSWERS = {
  'Quel instrument tient dans la poche ?': ['ocarina', 'ocarinas'],
  'Quelle est la couleur du néon ?': ['fuchsia'],
};
const QUIZ = Object.entries(ANSWERS).map(([question, words]) => ({ question, hashes: words.map(hashOf) }));

/** The words the cook takes for the question he asked. */
function answersTo(question) {
  assert.ok(ANSWERS[question], `a question of the tests: ${question}`);
  return ANSWERS[question];
}

function stopClock(t, now = Date.now()) {
  t.mock.timers.enable({ apis: ['Date'], now });
  return t.mock.timers;
}

beforeEach(() => {
  run += 1;
  told = [];
  process.env.LAVALINK_URL = 'http://lavalink.test:2333/';
  process.env.LAVALINK_PASSWORD = 'lava-pass';
  process.env.ACCESS_CODE = CODE;
  resetRoom();
  resetLineup();
  resetEvents();
  resetSecret(QUIZ);
});

test('the cook asks one question, and keeps to it when the browser comes back', async () => {
  const open = browser();
  const first = await comes(open);
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first).sort(), ['line', 'question', 'status', 'tries']);
  assert.equal(first.tries, TRIES);
  assert.ok(ANSWERS[first.question]);
  assert.match(first.line, /nouilles/);
  // Opening the dialogue again does not draw another one.
  for (let i = 0; i < 8; i += 1) assert.equal((await comes(open)).question, first.question);
});

test('out of the tests he has one question, and keeps its answer as hashes only', async () => {
  resetSecret();
  assert.equal(QUESTIONS.length, 1);
  for (const entry of QUESTIONS) {
    assert.deepEqual(Object.keys(entry).sort(), ['hashes', 'question']);
    assert.ok(entry.hashes.length > 0);
    for (const hash of entry.hashes) assert.match(hash, /^[0-9a-f]{64}$/);
  }
  const open = browser();
  const asked = await comes(open);
  assert.equal(asked.question, 'Quel est le métier de Léo ?');
  // Not the words of the question, nor what one would guess of a cook's friend.
  for (const guess of ['Quel est le métier de Léo ?', 'cuisinier']) {
    assert.equal((await answers(open, guess)).right, false, guess);
  }
  assert.equal((await comes(open)).tries, 1);
  // After the third wrong one and the wait, the same question again: he has no other.
  resetSecret();
  assert.equal((await comes(open)).question, asked.question);
});

test('a right answer opens the back room to that browser, for twelve hours', async (t) => {
  const clock = stopClock(t);
  const open = browser();
  const { question } = await comes(open);
  const right = await answers(open, answersTo(question)[0]);
  assert.equal(right.status, 200);
  assert.equal(right.right, true);
  assert.equal(right.open, PASS_MS / 1000);
  assert.equal(right.question, undefined);
  assert.match(right.line, /rideau/);

  // From then on the cook lets them straight in, with a word.
  const back = await comes(open);
  assert.deepEqual(Object.keys(back).sort(), ['line', 'open', 'status']);
  assert.equal(back.open, PASS_MS / 1000);
  assert.match(back.line, /Encore toi/);
  clock.tick(PASS_MS - 60_000);
  assert.equal((await comes(open)).open, 60);
  // Twelve hours later, he asks again.
  clock.tick(60_000);
  const later = await comes(open);
  assert.equal(later.open, undefined);
  assert.equal(later.tries, TRIES);
  assert.ok(later.question);
});

test('the back room is open to the browser that answered, and to no other', async () => {
  const [alice, bob] = [browser(), browser()];
  const { question } = await comes(alice);
  assert.equal((await answers(alice, answersTo(question)[0])).right, true);
  assert.ok((await comes(alice)).open > 0);

  // Bob, at the same address, gets the question and no way in.
  const forBob = await comes(bob);
  assert.equal(forBob.open, undefined);
  assert.ok(forBob.question);
  assert.equal(forBob.tries, TRIES);
  // Nor does a browser that shows no cookie at all.
  const stranger = await comes(browser());
  assert.equal(stranger.open, undefined);
  assert.ok(stranger.question);

  // Nothing of it shows to the room: not in what a poll says, not in the journal.
  const poll = await (await bob(queue, '/api/queue')).json();
  assert.deepEqual(poll.journal, []);
  assert.doesNotMatch(JSON.stringify(poll), /secret|cuistot|rideau/i);
  const mine = await (await alice(queue, '/api/queue')).json();
  // Alice's own poll has one thing more, for her map: how long the back room stays open to her.
  assert.ok(mine.backRoom > 0);
  assert.deepEqual(Object.keys(mine).filter((key) => key !== 'backRoom').sort(), Object.keys(poll).sort());
});

test('an answer is taken whatever its case, accents, punctuation or article, alone or in a short sentence', async () => {
  assert.deepEqual(wordsOf('  C’est l’ÉCHO !! '), ['c', 'est', 'l', 'echo']);
  assert.deepEqual(wordsOf("un   Verre… à-pied"), ['un', 'verre', 'a', 'pied']);
  assert.deepEqual(wordsOf('Sœurs'), ['soeurs']);
  assert.deepEqual(wordsOf(null), []);
  assert.deepEqual(wordsOf('… ?!'), []);
  assert.equal(hashOf(' Ocarina. '), hashOf('ocarina'));
  assert.equal(hashOf('FUCHSIA'), hashOf('fuchsia'));
  assert.notEqual(hashOf('ocarina'), hashOf('ocarinas'));

  resetSecret([QUIZ[0]]);
  const takes = async (text) => {
    // Another address each time: new browsers are capped per address.
    run += 1;
    const heard = await answers(browser(), text);
    assert.equal(heard.status, 200, text);
    return heard.right;
  };
  for (const loose of ['ocarina', 'OCARINA', ' Ocarina ! ', 'ôcàrïnä', 'un ocarina', 'l’ocarina', "L'OCARINA.", 'des ocarinas', 'les Ocarinas ?', 'C’est un ocarina', 'il joue de l’ocarina, voyons', '« ocarina »', 'ocarina,ocarina']) {
    assert.equal(await takes(loose), true, loose);
  }
  // Nothing else is right: not a word that holds it, not half of it, not another question's answer.
  for (const wrong of ['ocarinaa', 'ocarin', 'ocarinass', 'supocarina', 'oca rina', 'o.c.a.r.i.n.a', 'fuchsia', 'flûte', 'un instrument', 'Quel instrument tient dans la poche ?']) {
    assert.equal(await takes(wrong), false, wrong);
  }
});

test('a wrong answer costs a try; three, and the cook turns away for five minutes', async (t) => {
  const clock = stopClock(t);
  const open = browser();
  const { question } = await comes(open);

  const first = await answers(open, 'une nouille');
  assert.equal(first.status, 200);
  assert.equal(first.right, false);
  assert.equal(first.tries, 2);
  assert.equal(first.question, question);
  assert.match(first.line, /2 essais/);
  // Coming back shows the same question and what is left of the tries.
  assert.deepEqual([(await comes(open)).question, (await comes(open)).tries], [question, 2]);

  const second = await answers(open, 'deux nouilles');
  assert.equal(second.tries, 1);
  assert.match(second.line, /Dernier essai/);

  const third = await answers(open, 'trois nouilles');
  assert.equal(third.right, false);
  assert.equal(third.wait, AWAY_MS / 1000);
  assert.equal(third.question, undefined);
  assert.equal(third.tries, undefined);
  assert.match(third.line, /5 min/);

  // While he has his back turned: no question, and even the right answer is not heard.
  clock.tick(61_000);
  const turned = await comes(open);
  assert.deepEqual(Object.keys(turned).sort(), ['line', 'status', 'wait']);
  assert.equal(turned.wait, 239);
  assert.match(turned.line, /4 min/);
  const deaf = await answers(open, answersTo(question)[0]);
  assert.equal(deaf.right, undefined);
  assert.equal(deaf.wait, 239);
  assert.equal((await comes(open)).open, undefined);

  // Under a minute, he counts in seconds.
  clock.tick(AWAY_MS - 61_000 - 30_000);
  assert.match((await comes(open)).line, /30 s/);

  // Then he asks again, three tries: another question, since the tests give him two.
  clock.tick(30_000);
  const again = await comes(open);
  assert.equal(again.tries, TRIES);
  assert.ok(again.question);
  assert.notEqual(again.question, question);
  assert.equal((await answers(open, answersTo(again.question)[0])).right, true);
});

test('with one question, the same one comes back after the wait', async (t) => {
  const clock = stopClock(t);
  resetSecret([QUIZ[1]]);
  const open = browser();
  const { question } = await comes(open);
  for (let i = 0; i < TRIES; i += 1) await answers(open, 'une nouille');
  assert.equal((await comes(open)).wait, AWAY_MS / 1000);
  clock.tick(AWAY_MS);
  const again = await comes(open);
  assert.equal(again.question, question);
  assert.equal(again.tries, TRIES);
  assert.equal((await answers(open, 'Fuchsia !')).right, true);
});

test('one browser’s wrong answers are its own', async () => {
  const [alice, bob] = [browser(), browser()];
  await comes(alice);
  for (let i = 0; i < TRIES; i += 1) await answers(alice, 'une nouille');
  assert.ok((await comes(alice)).wait > 0);
  const forBob = await comes(bob);
  assert.equal(forBob.tries, TRIES);
  assert.equal(forBob.wait, undefined);
});

test('a question left alone for a while is drawn again, with its three tries', async (t) => {
  const clock = stopClock(t);
  const open = browser();
  const { question } = await comes(open);
  await answers(open, 'une nouille');
  clock.tick(QUESTION_MS - 1000);
  assert.deepEqual([(await comes(open)).question, (await comes(open)).tries], [question, 2]);
  clock.tick(1000);
  const fresh = await comes(open);
  assert.notEqual(fresh.question, question);
  assert.equal(fresh.tries, TRIES);
});

test('someone in jail gets no question, and no answer heard', async () => {
  const [alice, bob, chloe] = [browser(), browser(), browser()];
  const wearing = (name) => ({ headers: { 'x-avatar': encodeURIComponent(JSON.stringify({ name })) } });
  await alice(queue, '/api/queue', wearing('Alice'));
  await bob(queue, '/api/queue', wearing('Bob'));
  const { people } = await (await chloe(queue, '/api/queue', wearing('Chloé'))).json();
  const bobKey = people.find((person) => person.avatar?.name === 'Bob').key;
  const { question } = await comes(bob);
  for (const voter of [alice, chloe]) await voter(post, '/api/queue', { method: 'POST', body: { jail: bobKey } });

  const jailed = await comes(bob);
  assert.equal(jailed.status, 403);
  assert.equal(jailed.error, 'jailed');
  assert.match(jailed.message, /plonge.*10 min/);
  assert.equal(jailed.question, undefined);
  const unheard = await answers(bob, answersTo(question)[0]);
  assert.equal(unheard.status, 403);
  assert.equal(unheard.right, undefined);
  // The others still talk to the cook.
  assert.equal((await comes(alice)).status, 200);
});

test('the cook wants the access code, a JSON body and a few words', async () => {
  const open = browser();
  assert.equal((await ask(call('/api/secret', { code: null }))).status, 401);
  assert.equal((await reply(call('/api/secret', { method: 'POST', code: 'wrong', body: { answer: 'x' } }))).status, 401);
  const { question } = await comes(open);

  const form = await open(reply, '/api/secret', { method: 'POST', body: 'answer=ocarina', type: 'application/x-www-form-urlencoded' });
  assert.equal(form.status, 415);
  for (const body of [{}, { answer: '' }, { answer: '   ' }, { answer: 42 }, { answer: ['ocarina'] }, { answer: `ocarina ${'a'.repeat(80)}` }, 'not json']) {
    const res = await open(reply, '/api/secret', { method: 'POST', body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  // None of that cost a try.
  const still = await comes(open);
  assert.equal(still.tries, TRIES);
  assert.equal(still.question, question);
});

test('an address that keeps answering is asked to come back later', async () => {
  // Fresh browsers each time, as someone who clears their cookies to get three more tries.
  let refused = null;
  let heard = 0;
  for (let i = 0; i < 40 && !refused; i += 1) {
    const res = await answers(browser(), 'une nouille');
    if (res.status === 429) refused = res;
    else heard += 1;
  }
  // New browsers are capped per address (30 in ten minutes), and so are the answers.
  assert.ok(refused, 'refused before the fortieth');
  assert.equal(refused.error, 'rate_limited');
  assert.ok(heard <= 30);

  // One browser that insists: thirty answers heard at most, right or not.
  run += 1;
  const open = browser();
  await comes(open);
  const statuses = [];
  for (let i = 0; i < 32; i += 1) statuses.push((await answers(open, 'une nouille')).status);
  assert.deepEqual(statuses.slice(0, 30), Array(30).fill(200));
  assert.deepEqual(statuses.slice(30), [429, 429]);
  assert.match(told.at(-1), /retryAfter/);
});

test('no answer ever leaves the server, nor its hash', async (t) => {
  const clock = stopClock(t);
  // Both questions, through wrong answers, three strikes, the wait, and a right answer.
  const seen = new Set();
  for (let i = 0; i < 200 && (seen.size < QUIZ.length || i < 6); i += 1) {
    run += 1;
    const open = browser();
    const { question } = await comes(open);
    seen.add(question);
    await answers(open, 'une nouille');
    await comes(open);
    if (i % 2) {
      await answers(open, 'deux nouilles');
      await answers(open, 'trois nouilles');
      await comes(open);
      clock.tick(AWAY_MS);
      const next = await comes(open);
      seen.add(next.question);
      await answers(open, `C’est ${answersTo(next.question)[0]}, non ?`);
    } else {
      await answers(open, answersTo(question)[0]);
    }
    await comes(open);
  }
  assert.equal(seen.size, QUIZ.length, 'every question was asked');

  const everything = wordsOf(told.join(' '));
  for (const { hashes } of [...QUIZ, ...QUESTIONS]) {
    for (const hash of hashes) assert.ok(!everything.includes(hash), 'a hash is in what the server said');
  }
  for (const [question, words] of Object.entries(ANSWERS)) {
    for (const word of words) {
      assert.ok(!everything.includes(word), `« ${word} » is in what the server said`);
      assert.ok(!wordsOf(question).includes(word), `« ${word} » is in its question`);
    }
  }
  // What the server says holds none of the words the real question takes, either.
  const real = QUESTIONS.flatMap(({ hashes }) => hashes);
  assert.ok(!everything.some((word) => real.includes(hashOf(word))), 'the real answer is in what the server said');
  assert.doesNotMatch(told.join(' '), /"(answers?|hash(es)?)"/);
});

test('the back room is a room apart: down there one sees who is down there, and upstairs does not see them', async (t) => {
  const clock = stopClock(t);
  const [alice, bob, carol] = [browser(), browser(), browser()];
  const says = async (open, below) => {
    const res = await open(reply, '/api/secret', { method: 'POST', body: { below } });
    const text = await res.text();
    told.push(text);
    return { status: res.status, ...JSON.parse(text) };
  };
  const sees = async (open) => (await (await open(queue, '/api/queue')).json()).people;
  for (const open of [alice, bob, carol]) await sees(open);
  assert.equal((await sees(alice)).length, 3);

  // The back room is not open to Alice yet: she is nowhere but upstairs.
  const early = await says(alice, true);
  assert.equal(early.status, 403);
  assert.equal(early.error, 'closed');
  assert.equal((await sees(bob)).length, 3);

  for (const open of [alice, bob]) {
    const { question } = await comes(open);
    assert.equal((await answers(open, answersTo(question)[0])).right, true);
  }
  // Open to her, she is upstairs until her page says it went down.
  assert.equal((await sees(carol)).length, 3);
  assert.deepEqual(await says(alice, true), { status: 200, below: true });
  assert.deepEqual((await sees(alice)).map((person) => person.you), [true]);
  assert.equal((await sees(bob)).length, 2);
  assert.equal((await sees(carol)).length, 2);

  // Bob joins her: they see each other, and Carol is alone upstairs.
  assert.deepEqual(await says(bob, true), { status: 200, below: true });
  assert.equal((await sees(alice)).length, 2);
  assert.equal((await sees(bob)).length, 2);
  assert.deepEqual((await sees(carol)).map((person) => person.you), [true]);
  // Everyone still listens: the count is the room's.
  assert.equal((await (await carol(queue, '/api/queue')).json()).present, 3);

  // Alice goes back up; Bob's page stops saying where it is, and he is back upstairs after a while.
  assert.deepEqual(await says(alice, false), { status: 200, below: false });
  assert.equal((await sees(carol)).length, 2);
  assert.deepEqual((await sees(bob)).map((person) => person.you), [true]);
  for (let passed = 0; passed < 100_000; passed += 20_000) {
    clock.tick(20_000);
    for (const open of [alice, bob, carol]) await sees(open);
  }
  assert.equal((await sees(carol)).length, 3);
  assert.equal((await sees(bob)).length, 3);
});

// --- Its door on the map ---------------------------------------------------------------
// The poll tells a browser the back room is open to, and it alone, for its map
// to show the door; going through it is the way down the page already takes
// (POST /api/secret { below: true }), which the server checks.

/** What a poll says to this browser. */
async function polls(open) {
  const res = await open(queue, '/api/queue');
  const text = await res.text();
  told.push(text);
  return JSON.parse(text);
}

/** This browser says it goes down, or back up. */
async function goes(open, below) {
  const res = await open(reply, '/api/secret', { method: 'POST', body: { below } });
  return { status: res.status, ...(await res.json()) };
}

/** Opens the back room to this browser, as a visitor does: the cook's question, and its answer. */
async function unlock(open) {
  const { question } = await comes(open);
  assert.equal((await answers(open, answersTo(question)[0])).right, true);
}

test('the door is on the map of the browser the back room is open to, and of no other', async (t) => {
  const clock = stopClock(t);
  const [alice, bob] = [browser(), browser()];
  assert.equal((await polls(alice)).backRoom, undefined);
  await unlock(alice);
  assert.equal((await polls(alice)).backRoom, PASS_MS / 1000);
  clock.tick(60_000);
  assert.equal((await polls(alice)).backRoom, PASS_MS / 1000 - 60);
  // Bob, who only asked the cook, and a browser that never did, have no door.
  await comes(bob);
  assert.equal((await polls(bob)).backRoom, undefined);
  assert.equal((await polls(browser())).backRoom, undefined);
});

test('without the unlock, the door is refused as the way down always was', async () => {
  const open = browser();
  await comes(open);
  const refused = await goes(open, true);
  assert.equal(refused.status, 403);
  assert.equal(refused.error, 'closed');
  // Still upstairs, among the others.
  const other = browser();
  await polls(open);
  assert.equal((await polls(other)).people.length, 2);
});

test('with it, the door takes this browser alone down, and others who have it meet it there', async () => {
  const [alice, bob, carol] = [browser(), browser(), browser()];
  for (const open of [alice, bob, carol]) await polls(open);
  for (const open of [alice, bob]) await unlock(open);
  assert.deepEqual(await goes(alice, true), { status: 200, below: true });
  // The room stays where it is: only Alice left it.
  assert.equal((await polls(carol)).people.length, 2);
  assert.deepEqual(await goes(bob, true), { status: 200, below: true });
  assert.equal((await polls(alice)).people.length, 2);
  assert.deepEqual((await polls(carol)).people.map((person) => person.you), [true]);
  // And back up.
  assert.deepEqual(await goes(alice, false), { status: 200, below: false });
  assert.equal((await polls(carol)).people.length, 2);
});

test('once the back room closes, the door leaves the map and is refused', async (t) => {
  const clock = stopClock(t);
  const open = browser();
  await polls(open);
  await unlock(open);
  assert.deepEqual(await goes(open, true), { status: 200, below: true });
  clock.tick(PASS_MS - 1000);
  assert.equal((await polls(open)).backRoom, 1);
  clock.tick(1000);
  assert.equal((await polls(open)).backRoom, undefined);
  const refused = await goes(open, true);
  assert.equal(refused.status, 403);
  assert.equal(refused.error, 'closed');
});

test('what the others receive does not change when someone gets the door, nor when they go through it', async (t) => {
  stopClock(t);
  const [alice, bob] = [browser(), browser()];
  await polls(alice);
  await polls(bob);
  const before = await polls(bob);

  await unlock(alice);
  await polls(alice);
  // To Bob, nothing at all has changed.
  assert.deepEqual(await polls(bob), before);

  // Alice goes down: Bob no longer sees her, as with the way down from the counter, and nothing else.
  assert.equal((await goes(alice, true)).status, 200);
  await polls(alice);
  const after = await polls(bob);
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort());
  assert.equal(after.backRoom, undefined);
  assert.deepEqual(after.journal, before.journal);
  assert.deepEqual(after.chat, before.chat);
  assert.equal(after.present, before.present);
  assert.deepEqual(after.people, before.people.filter((person) => person.you));
  assert.doesNotMatch(JSON.stringify(after), /backRoom|secret|cuistot|rideau|below/i);
});
