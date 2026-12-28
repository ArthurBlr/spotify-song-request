import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspect, soundOnly } from '../lib/mp4.js';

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

// --- Leaving the pictures out -------------------------------------------------

const words = (...numbers) => {
  const bytes = Buffer.alloc(numbers.length * 4);
  for (const [i, number] of numbers.entries()) bytes.writeUInt32BE(number, i * 4);
  return bytes;
};

/** A track: `offsets` is where its pieces are, `runs` the [first piece, samples in each] of stsc, `sizes` the samples. */
function trak(kind, { offsets, runs, sizes, wide = false }) {
  const table = wide
    ? box('co64', words(0, offsets.length, ...offsets.flatMap((offset) => [0, offset])))
    : box('stco', words(0, offsets.length, ...offsets));
  const same = typeof sizes === 'number' ? sizes : 0;
  const count = same ? offsets.length * runs[0][1] : sizes.length;
  return box(
    'trak',
    box('tkhd', Buffer.alloc(20)),
    box(
      'mdia',
      box('hdlr', words(0, 0), Buffer.from(kind), Buffer.alloc(13)),
      box(
        'minf',
        box(
          'stbl',
          box('stsd', Buffer.from(`how to read ${kind}`)),
          box('stsc', words(0, runs.length, ...runs.flatMap(([first, held]) => [first, held, 1]))),
          box('stsz', words(0, same, count, ...(same ? [] : sizes))),
          table,
        ),
      ),
    ),
  );
}

// Three pieces of sound between pieces of pictures: two samples in each of the first two, one in the last.
const SOUND = ['one-', 'two', 'three', 'four--', 'five'];
const PICTURES = ['PICTURE-A', 'PICTURE-B', 'PICTURE-C'];
const MEDIA = Buffer.from([PICTURES[0], SOUND[0], SOUND[1], PICTURES[1], SOUND[2], SOUND[3], PICTURES[2], SOUND[4]].join(''));

/** A video with its sound, `mdat` after `moov` as YouTube makes them, or before it. */
function video({ wide = false, first = 'moov', kinds = ['vide', 'soun'], samples = SOUND.map((one) => one.length) } = {}) {
  const make = (at) => {
    const where = (text) => at + MEDIA.indexOf(text);
    const tracks = {
      vide: trak('vide', { offsets: PICTURES.map(where), runs: [[1, 1]], sizes: PICTURES[0].length }),
      soun: trak('soun', { offsets: [where(SOUND[0]), where(SOUND[2]), where(SOUND[4])], runs: [[1, 2], [3, 1]], sizes: samples, wide }),
    };
    return box('moov', mvhd(1000, 201_340), ...kinds.map((kind) => tracks[kind]), box('udta', Buffer.from('notes')));
  };
  const media = box('mdat', MEDIA);
  if (first === 'mdat') return Buffer.concat([ftyp, media, make(ftyp.length + 8)]);
  return Buffer.concat([ftyp, make(ftyp.length + make(0).length + 8), media]);
}

/** What a player reads as the sound: the samples, one after the other, found through the tables. */
function read(file, wide = false) {
  const table = file.indexOf(wide ? 'co64' : 'stco') + 4;
  return [2, 2, 1].map((held, i) => {
    const from = wide ? Number(file.readBigUInt64BE(table + 8 + i * 8)) : file.readUInt32BE(table + 8 + i * 4);
    const length = SOUND.slice(i * 2, i * 2 + held).join('').length;
    return file.toString('latin1', from, from + length);
  });
}

test('the pictures of a video are left out, and the sound is the same', () => {
  for (const options of [{}, { wide: true }, { first: 'mdat' }, { kinds: ['soun', 'vide'] }]) {
    const file = video(options);
    const sound = soundOnly(file);
    assert.ok(sound, JSON.stringify(options));
    assert.deepEqual(read(sound, options.wide), ['one-two', 'threefour--', 'five'], JSON.stringify(options));
    assert.deepEqual(inspect(sound), { whole: true, durationMs: 201_340 });
    assert.equal(sound.includes('PICTURE'), false);
    assert.equal(sound.includes('how to read vide'), false);
    // The rest of the description stays.
    assert.ok(sound.includes('how to read soun') && sound.includes('notes'));
    assert.ok(sound.length < file.length);
    // Nothing more to leave out.
    assert.equal(soundOnly(sound), null);
  }
});

test('a file with nothing to leave out, or not laid out as expected, is left as it came', () => {
  assert.equal(soundOnly(video({ kinds: ['soun'] })), null);
  assert.equal(soundOnly(video({ kinds: ['vide'] })), null);
  assert.equal(soundOnly(video({ kinds: ['vide', 'soun', 'soun'] })), null);
  // In fragments, the tables are elsewhere.
  assert.equal(soundOnly(Buffer.concat([video(), box('moof', Buffer.alloc(16))])), null);
  // Fewer samples than the pieces hold, more than they hold, and one longer than the file.
  assert.equal(soundOnly(video({ samples: [4, 3, 5] })), null);
  assert.equal(soundOnly(video({ samples: [4, 3, 5, 6, 4, 9] })), null);
  assert.equal(soundOnly(video({ samples: [4, 3, 5, 6, 40_000] })), null);
  for (const bytes of [Buffer.alloc(0), Buffer.from('<html>no</html>'), ftyp, Buffer.concat([ftyp, box('moov', mvhd(1000, 5_000)), mdat])]) {
    assert.equal(soundOnly(bytes), null);
  }
  // Cut anywhere, it is refused or read, never an error.
  const file = video();
  for (let length = 0; length < file.length; length += 1) assert.equal(soundOnly(file.subarray(0, length)), null, `${length} bytes`);
});
