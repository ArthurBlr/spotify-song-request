// @ts-check
// Just enough of the MP4 format to tell whether a download is whole, how long
// what it holds lasts, and to leave out the pictures that come with a sound. A
// file is a row of boxes, each starting with its size and a four-letter name;
// `moov` describes the sound and `mdat` holds it.

function* boxes(bytes, from, to) {
  let at = from;
  while (at + 8 <= to) {
    let size = bytes.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      // A size that does not fit in four bytes follows the name, in eight.
      if (at + 16 > to) return;
      size = Number(bytes.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = to - at; // "to the end of the file"
    }
    if (size < header) return;
    yield { name: bytes.toString('latin1', at + 4, at + 8), at, start: at + header, end: at + size };
    at += size;
  }
}

/** How long the file says it lasts, from the `mvhd` box inside `moov`. */
function lengthOf(bytes, moov) {
  for (const box of boxes(bytes, moov.start, Math.min(moov.end, bytes.length))) {
    if (box.name !== 'mvhd') continue;
    // One byte of version, three of flags, two dates, then a time scale and a duration.
    const long = bytes[box.start] === 1;
    const at = box.start + 4 + (long ? 16 : 8);
    if (at + (long ? 12 : 8) > bytes.length) return null;
    const scale = bytes.readUInt32BE(at);
    const units = long ? Number(bytes.readBigUInt64BE(at + 4)) : bytes.readUInt32BE(at + 4);
    return scale > 0 && units > 0 ? Math.round((units / scale) * 1000) : null;
  }
  return null;
}

/**
 * Looks at a downloaded MP4: { whole, durationMs }. `whole` is true when its
 * boxes fill the bytes exactly, with a description and the sound among them;
 * `durationMs` is null when the file does not say.
 */
export function inspect(bytes) {
  let end = 0;
  /** @type {{ name: string, start: number, end: number } | null} */
  let moov = null;
  let media = false;
  for (const box of boxes(bytes, 0, bytes.length)) {
    if (box.name === 'moov') moov = box;
    if (box.name === 'mdat') media = true;
    end = box.end;
  }
  return {
    whole: end === bytes.length && Boolean(moov) && media,
    durationMs: moov ? lengthOf(bytes, moov) : null,
  };
}

/** The boxes directly inside `box`, by name: the first of each, and `trak` apart, as there are several. */
function inside(bytes, box) {
  /** @type {Record<string, { name: string, at: number, start: number, end: number }>} */
  const first = {};
  const tracks = [];
  for (const one of boxes(bytes, box.start, box.end)) {
    if (one.end > box.end) throw new RangeError(`${one.name} goes past its box`);
    if (one.name === 'trak') tracks.push(one);
    first[one.name] ??= one;
  }
  return { first, tracks };
}

/** What a track holds, 'soun' or 'vide', and the box with the tables of where. */
function trackOf(bytes, trak) {
  const { mdia } = inside(bytes, trak).first;
  const { hdlr, minf } = inside(bytes, mdia).first;
  return { kind: bytes.toString('latin1', hdlr.start + 8, hdlr.start + 12), tables: inside(bytes, minf).first.stbl };
}

/**
 * Where the pieces of a track are in the file, [{ from, to }], and the table
 * that says so: `at` is where its first entry stands, and `wide` whether each
 * one takes eight bytes. A piece is a run of samples: `stco` (or `co64`) says
 * where each begins, `stsc` how many samples it holds, `stsz` how long each is.
 */
function piecesOf(bytes, stbl) {
  const { stsz, stsc, stco, co64 } = inside(bytes, stbl).first;
  const offsets = stco ?? co64;
  const wide = !stco;
  const count = bytes.readUInt32BE(offsets.start + 4);
  const at = offsets.start + 8;
  if (at + count * (wide ? 8 : 4) > offsets.end) throw new RangeError('a table of pieces cut short');

  const same = bytes.readUInt32BE(stsz.start + 4);
  const samples = bytes.readUInt32BE(stsz.start + 8);
  const runs = bytes.readUInt32BE(stsc.start + 4);
  const pieces = [];
  let run = 0;
  let sample = 0;
  for (let i = 0; i < count; i += 1) {
    // A run holds from the piece it names, counted from 1, until the next run.
    while (run + 1 < runs && bytes.readUInt32BE(stsc.start + 8 + (run + 1) * 12) <= i + 1) run += 1;
    const held = bytes.readUInt32BE(stsc.start + 8 + run * 12 + 4);
    if (sample + held > samples) throw new RangeError('more samples than the file has');
    const from = wide ? Number(bytes.readBigUInt64BE(at + i * 8)) : bytes.readUInt32BE(at + i * 4);
    let to = from;
    for (const end = sample + held; sample < end; sample += 1) to += same || bytes.readUInt32BE(stsz.start + 12 + sample * 4);
    if (to > bytes.length) throw new RangeError('a piece past the end of the file');
    pieces.push({ from, to });
  }
  if (!pieces.length || sample !== samples) throw new RangeError('samples in no piece');
  return { pieces, at, wide };
}

function boxOf(name, size) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + size);
  header.write(name, 4, 'latin1');
  return header;
}

/**
 * The same MP4 with its sound alone: what YouTube gives often has the pictures
 * of the video too, which nobody sees here and everybody would download. The
 * sound itself is copied as it is, not encoded again. Null when there is
 * nothing to leave out, or when the file is not laid out as expected: it is
 * then to be played as it came.
 */
export function soundOnly(bytes) {
  try {
    const { first } = inside(bytes, { start: 0, end: bytes.length });
    const { ftyp, moov, moof } = first;
    const { tracks } = inside(bytes, moov);
    const known = tracks.map((trak) => ({ trak, ...trackOf(bytes, trak) }));
    const sounds = known.filter(({ kind }) => kind === 'soun');
    if (moof || sounds.length !== 1 || !known.some(({ kind }) => kind === 'vide')) return null;

    const [{ trak: sound, tables }] = sounds;
    const { pieces, at, wide } = piecesOf(bytes, tables);

    // The description without the other tracks, then the pieces of the sound in a row.
    const kept = [];
    let tableAt = 0;
    let size = 0;
    for (const box of boxes(bytes, moov.start, moov.end)) {
      if (box.name === 'trak' && box.at !== sound.at) continue;
      if (box.at === sound.at) tableAt = size + (at - box.at);
      kept.push(bytes.subarray(box.at, box.end));
      size += box.end - box.at;
    }
    const description = Buffer.concat(kept);
    const start = bytes.subarray(ftyp.at, ftyp.end);
    let next = start.length + 8 + description.length + 8;
    let held = 0;
    for (const [i, { from, to }] of pieces.entries()) {
      if (wide) description.writeBigUInt64BE(BigInt(next), tableAt + i * 8);
      else description.writeUInt32BE(next, tableAt + i * 4);
      next += to - from;
      held += to - from;
    }
    return Buffer.concat([start, boxOf('moov', description.length), description, boxOf('mdat', held), ...pieces.map(({ from, to }) => bytes.subarray(from, to))]);
  } catch (err) {
    // A box that is missing or says something else than its bytes.
    if (err instanceof RangeError || err instanceof TypeError) return null;
    throw err;
  }
}
