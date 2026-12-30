// @ts-check
// How loud a sound is to the ear, and how to bring them all to the same level.
//
// Two files whose highest peaks match can be far apart to the ear: a voice with one click
// in it is all quiet but for the click. So a sound is measured the way radio and streaming
// services measure theirs (ITU-R BS.1770): the bass counts for less, the treble for a
// little more, and the silences do not count. It is then raised to the level asked for, and
// its peaks are held under a ceiling, or they would crackle.
//
// Nothing here knows of the browser: it all works on plain arrays of samples.

const BLOCK_S = 0.4;
const STEP_S = 0.1;
// Quieter than this is silence, and so is what is this far under the average of the rest.
const SILENCE_LUFS = -70;
const GATE_LU = 10;
// The most a sound is raised: past this, what comes up is mostly its background noise.
const MOST_GAIN = 8;
const PASSES = 3;
// The limiter turns down this long before a peak, and takes this long to come back up.
const AHEAD_S = 0.004;
const RELEASE_S = 0.08;

const lufs = (power) => -0.691 + 10 * Math.log10(power);
const power = (level) => 10 ** ((level + 0.691) / 10);

/**
 * The two filters of the standard, [b0, b1, b2, a1, a2] each: a shelf that lifts the treble,
 * as a head does, then one that cuts the bass.
 * @param {number} rate samples per second
 */
function weighting(rate) {
  const shelfK = Math.tan((Math.PI * 1681.974450955533) / rate);
  const shelfQ = 0.7071752369554196;
  const high = 10 ** (3.999843853973347 / 20);
  const band = high ** 0.4996667741545416;
  const shelf = 1 + shelfK / shelfQ + shelfK * shelfK;
  const cutK = Math.tan((Math.PI * 38.13547087602444) / rate);
  const cutQ = 0.5003270373238773;
  const cut = 1 + cutK / cutQ + cutK * cutK;
  return [
    [
      (high + (band * shelfK) / shelfQ + shelfK * shelfK) / shelf,
      (2 * (shelfK * shelfK - high)) / shelf,
      (high - (band * shelfK) / shelfQ + shelfK * shelfK) / shelf,
      (2 * (shelfK * shelfK - 1)) / shelf,
      (1 - shelfK / shelfQ + shelfK * shelfK) / shelf,
    ],
    [1, -2, 1, (2 * (cutK * cutK - 1)) / cut, (1 - cutK / cutQ + cutK * cutK) / cut],
  ];
}

/**
 * How loud a sound is, in LUFS: -9 or so for a song of today, less for a quieter one.
 * -Infinity for silence.
 * @param {Float32Array[]} channels
 * @param {number} rate samples per second
 */
export function loudness(channels, rate) {
  const length = channels[0]?.length ?? 0;
  const step = Math.round(STEP_S * rate);
  // The power of each tenth of a second, all channels together.
  const steps = new Float64Array(Math.ceil(length / step));
  const [[b0, b1, b2, a1, a2], [c0, c1, c2, d1, d2]] = weighting(rate);
  for (const data of channels) {
    let [x1, x2, y1, y2, z1, z2] = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < length; i += 1) {
      const x = data[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      const z = c0 * y + c1 * y1 + c2 * y2 - d1 * z1 - d2 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      z2 = z1;
      z1 = z;
      steps[Math.floor(i / step)] += z * z;
    }
  }
  // Blocks of 0.4 s, one every 0.1 s. A sound shorter than that is one block, the rest of it silent.
  const across = Math.round(BLOCK_S / STEP_S);
  const blocks = [];
  for (let i = 0; i === 0 || i + across <= steps.length; i += 1) {
    let sum = 0;
    for (let j = i; j < Math.min(i + across, steps.length); j += 1) sum += steps[j];
    blocks.push(sum / (across * step));
  }
  const mean = (list) => list.reduce((sum, one) => sum + one, 0) / list.length;
  const heard = blocks.filter((one) => one > power(SILENCE_LUFS));
  if (!heard.length) return -Infinity;
  const gate = mean(heard) * 10 ** (-GATE_LU / 10);
  return lufs(mean(heard.filter((one) => one > gate)));
}

/**
 * Brings a sound to `target` LUFS, in place, no sample of it going over `ceiling`. A sound
 * that is all peaks stays a little under the target; silence is left alone.
 * @param {Float32Array[]} channels
 * @param {number} rate samples per second
 * @param {number} target
 * @param {number} ceiling
 */
export function evenOut(channels, rate, target, ceiling) {
  let left = MOST_GAIN;
  // Holding the peaks takes some of the loudness back: what is missing is asked for again.
  for (let pass = 0; pass < PASSES; pass += 1) {
    const missing = target - loudness(channels, rate);
    if (missing === Infinity || (pass && missing < 0.5)) return;
    const gain = Math.min(left, 10 ** (missing / 20));
    raise(channels, rate, gain, ceiling);
    left /= Math.max(1, gain);
  }
}

/**
 * Multiplies a sound by `gain`, in place, less around the peaks that would go over `ceiling`.
 * @param {Float32Array[]} channels
 * @param {number} rate samples per second
 * @param {number} gain
 * @param {number} ceiling
 */
function raise(channels, rate, gain, ceiling) {
  const length = channels[0].length;
  // What each sample is multiplied by, the same in all channels so that the sound stays where it is.
  const most = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let peak = 0;
    for (const data of channels) peak = Math.max(peak, Math.abs(data[i]));
    most[i] = peak * gain > ceiling ? ceiling / peak : gain;
  }
  // Backwards, it goes down ahead of each peak; forwards, it comes back up after.
  const down = Math.exp(-1 / (AHEAD_S * rate));
  const up = Math.exp(-1 / (RELEASE_S * rate));
  for (let i = length - 2; i >= 0; i -= 1) most[i] = Math.min(most[i], gain - (gain - most[i + 1]) * down);
  for (let i = 1; i < length; i += 1) most[i] = Math.min(most[i], gain - (gain - most[i - 1]) * up);
  for (const data of channels) for (let i = 0; i < length; i += 1) data[i] *= most[i];
}
