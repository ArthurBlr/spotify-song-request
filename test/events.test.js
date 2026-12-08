import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { openStream, openStreams, resetEvents, stir } from '../lib/events.js';

beforeEach(resetEvents);

/** Reads what a stream has to say right now: the text that came, or null when nothing did. */
function listen(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = null;
  return {
    async now() {
      pending ??= reader.read();
      const got = await Promise.race([pending, new Promise((done) => setImmediate(() => done(null)))]);
      if (!got) return null;
      pending = null;
      return got.done ? '' : decoder.decode(got.value);
    },
    close: () => reader.cancel(),
  };
}

test('a stream opens with a line at once, then says only that something changed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  const stream = listen(openStream('a', '10.0.0.1'));
  assert.equal(await stream.now(), 'retry: 10000\n: open\n\n');
  assert.equal(await stream.now(), null);

  // A burst of things done together: one line.
  for (let i = 0; i < 5; i += 1) stir();
  t.mock.timers.tick(0);
  assert.equal(await stream.now(), 'data: change\n\n');
  assert.equal(await stream.now(), null);

  // Right after, the next one waits its turn, and the ones meanwhile go with it.
  t.mock.timers.tick(50);
  stir();
  stir();
  t.mock.timers.tick(100);
  assert.equal(await stream.now(), null);
  t.mock.timers.tick(50);
  assert.equal(await stream.now(), 'data: change\n\n');
  assert.equal(await stream.now(), null);
});

test('a quiet stream still gets a line every 25 seconds, so that proxies keep it open', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const stream = listen(openStream('a', '10.0.0.1'));
  await stream.now();
  t.mock.timers.tick(24_999);
  assert.equal(await stream.now(), null);
  t.mock.timers.tick(1);
  assert.equal(await stream.now(), ': still here\n\n');
});

test('three streams per visitor and sixty per address at most; a closed one is forgotten', async () => {
  const mine = [1, 2, 3].map(() => listen(openStream('a', '10.0.0.1')));
  assert.equal(openStream('a', '10.0.0.2'), null);
  assert.equal(openStreams(), 3);
  await mine[0].close();
  assert.equal(openStreams(), 2);
  assert.ok(openStream('a', '10.0.0.1'));

  for (let i = 0; i < 57; i += 1) assert.ok(openStream(`v${i}`, '10.0.0.1'), `stream ${i}`);
  assert.equal(openStream('w', '10.0.0.1'), null);
  assert.ok(openStream('w', '10.0.0.9'));

  // Nothing is sent to nobody, and nothing waits once all are closed.
  resetEvents();
  stir();
  assert.equal(openStreams(), 0);
});
