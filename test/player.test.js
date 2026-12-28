// @ts-check
// The player of the page (public/player.js), with browsers' players that only
// note what they are asked: which address each sound is read at.

import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

const players = [];
class FakeAudio extends EventTarget {
  dataset = {};
  volume = 1;
  paused = true;
  seeking = false;
  currentTime = 0;
  duration = Number.NaN;
  /** @type {string | null} */
  address = null;
  /** @type {string[]} */
  asked = [];

  constructor() {
    super();
    players.push(this);
  }
  set src(address) {
    this.address = address;
    this.asked.push(address);
  }
  getAttribute() {
    return this.address;
  }
  hasAttribute() {
    return this.address !== null;
  }
  removeAttribute() {
    this.address = null;
  }
  load() {}
  pause() {
    this.paused = true;
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
}

test('the track fetched ahead is played from the address it was fetched at, though a newer one is given', async () => {
  mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  Object.assign(globalThis, { Audio: FakeAudio, localStorage: { getItem: () => null, setItem() {} } });
  // By an address made here: the page has a type check of its own, with a browser's timers.
  const { toggleListening, tune } = await import(new URL('../public/player.js', import.meta.url).href);
  const [deck, spare] = players;
  const on = { ms: 1000, paused: false };

  toggleListening();
  tune({ uri: 'a', stream: '/a?13h' }, on, null);
  deck.dispatchEvent(new Event('playing'));
  tune({ uri: 'a', stream: '/a?13h' }, on, { uri: 'b', stream: '/b?13h' });
  assert.deepEqual(spare.asked, ['/b?13h']);

  // The hour has passed when it starts, and the one after is ready already.
  tune({ uri: 'b', stream: '/b?14h' }, on, { uri: 'c', stream: '/c?14h' });
  assert.deepEqual(deck.asked, ['/a?13h', '/b?13h']);
  assert.deepEqual(spare.asked, ['/b?13h', '/c?14h']);

  // It could not be read there: the address of the moment, then.
  tune({ uri: 'c', stream: '/c?20h' }, on, null);
  assert.equal(deck.address, '/c?14h');
  deck.dispatchEvent(new Event('error'));
  tune({ uri: 'c', stream: '/c?20h' }, on, null);
  assert.equal(deck.address, '/c?20h');
  mock.timers.reset();
});
