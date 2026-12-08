import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspect } from '../lib/mp4.js';

function box(name, ...parts) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length);
  header.write(name, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

/** The `mvhd` box: a version, two dates, a time scale and a duration. */
function mvhd(scale, units, long = false) {
  const body = Buffer.alloc(long ? 32 : 20);
  body[0] = long ? 1 : 0;
  if (long) {
    body.writeUInt32BE(scale, 20);
    body.writeBigUInt64BE(BigInt(units), 24);
  } else {
    body.writeUInt32BE(scale, 12);
    body.writeUInt32BE(units, 16);
  }
  return box('mvhd', body);
}

const ftyp = box('ftyp', Buffer.from('isom'));
const mdat = box('mdat', Buffer.alloc(64, 7));

test('a whole file says how long it lasts', () => {
  const file = Buffer.concat([ftyp, box('moov', mvhd(1000, 201_340)), mdat]);
  assert.deepEqual(inspect(file), { whole: true, durationMs: 201_340 });
  // In the units of the file, whatever they are, and with the long form of the box.
  assert.equal(inspect(Buffer.concat([ftyp, box('moov', mvhd(44_100, 44_100 * 90)), mdat])).durationMs, 90_000);
  assert.equal(inspect(Buffer.concat([ftyp, box('moov', mvhd(600, 600 * 75, true)), mdat])).durationMs, 75_000);
  // The description may come after the sound.
  assert.deepEqual(inspect(Buffer.concat([ftyp, mdat, box('moov', mvhd(1000, 5_000))])), { whole: true, durationMs: 5_000 });
});

test('a file that was cut short is not whole', () => {
  const file = Buffer.concat([ftyp, box('moov', mvhd(1000, 201_340)), mdat]);
  for (const length of [0, 5, ftyp.length, file.length - mdat.length, file.length - 1]) {
    assert.equal(inspect(file.subarray(0, length)).whole, false, `${length} bytes`);
  }
  // Cut in the sound, it still says how long it should have lasted.
  assert.equal(inspect(file.subarray(0, file.length - 1)).durationMs, 201_340);
  // More bytes than the boxes hold.
  assert.equal(inspect(Buffer.concat([file, Buffer.from('trailing')])).whole, false);
});

test('what is not an MP4 with its sound is not whole', () => {
  assert.equal(inspect(Buffer.from('<html>Sign in to confirm you are not a bot</html>')).whole, false);
  assert.equal(inspect(Buffer.concat([ftyp, box('moov', mvhd(1000, 5_000))])).whole, false);
  assert.deepEqual(inspect(Buffer.concat([ftyp, mdat])), { whole: false, durationMs: null });
  // A length nobody wrote down.
  assert.equal(inspect(Buffer.concat([ftyp, box('moov', mvhd(0, 0)), mdat])).durationMs, null);
});
