// @ts-check
// The loudness of the sounds of the board (public/loudness.js): as a meter of
// the standard would read it, and brought to the same level for all.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evenOut, loudness } from '../public/loudness.js';

const RATE = 48_000;
const TARGET = -8;
const CEILING = 0.79;

/** A tone of `frequency`, as loud as `level(seconds)` says. */
const tone = (seconds, level, { frequency = 997, rate = RATE } = {}) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => level(i / rate) * Math.sin((2 * Math.PI * frequency * i) / rate));
const peak = (data) => data.reduce((most, one) => Math.max(most, Math.abs(one)), 0);
const near = (value, wanted, within, what) => assert.ok(Math.abs(value - wanted) <= within, `${what}: ${value}, not ${wanted}`);

test('the loudness reads as the standard says, whatever the rate of the file', () => {
  // The reference of BS.1770: a full tone at 997 Hz in one channel is -3.01 LUFS.
  near(loudness([tone(2, () => 1)], RATE), -3.01, 0.05, 'at 48 kHz');
  near(loudness([tone(2, () => 1, { rate: 44_100 })], 44_100), -3.01, 0.05, 'at 44.1 kHz');
  near(loudness([tone(2, () => 0.1), tone(2, () => 0.1)], RATE), -20, 0.05, 'in two channels');
  // The ear hears the bass less.
  assert.ok(loudness([tone(2, () => 1, { frequency: 40 })], RATE) < -7);
});

test('silences do not make a sound less loud, and silence has no loudness', () => {
  const all = loudness([tone(1, () => 0.5)], RATE);
  near(loudness([tone(5, (at) => (at < 1 ? 0.5 : 0))], RATE), all, 1, 'with four seconds of silence after it');
  assert.equal(loudness([new Float32Array(RATE)], RATE), -Infinity);
  assert.equal(loudness([], RATE), -Infinity);
});

test('a loud sound and a quiet one come out as loud, under the ceiling', () => {
  for (const level of [0.08, 0.3, 1]) {
    const channels = [tone(2, () => level)];
    evenOut(channels, RATE, TARGET, CEILING);
    near(loudness(channels, RATE), TARGET, 0.6, `from ${level}`);
    assert.ok(peak(channels[0]) <= CEILING + 1e-6);
  }
});

test('one click in a quiet sound does not keep it quiet', () => {
  const channels = [tone(2, (at) => (at > 1 && at < 1.002 ? 1 : 0.1))];
  evenOut(channels, RATE, TARGET, CEILING);
  near(loudness(channels, RATE), TARGET, 1, 'with a click ten times as strong');
  assert.ok(peak(channels[0]) <= CEILING + 1e-6);
});

test('both channels are turned down together, and a faint sound is not raised without end', () => {
  const left = tone(1, (at) => (at > 0.5 ? 1 : 0.2));
  const right = left.map((one) => one / 2);
  evenOut([left, right], RATE, TARGET, CEILING);
  for (let i = 0; i < left.length; i += 500) near(right[i], left[i] / 2, 1e-4, `sample ${i}`);

  const faint = [tone(1, () => 0.001)];
  evenOut(faint, RATE, TARGET, CEILING);
  near(peak(faint[0]), 0.008, 1e-4, 'the faint one');
  const silent = [new Float32Array(1000)];
  evenOut(silent, RATE, TARGET, CEILING);
  assert.equal(peak(silent[0]), 0);
});
