// @ts-check
// Just enough of the MP4 format to tell whether a download is whole, and how
// long what it holds lasts. A file is a row of boxes, each starting with its
// size and a four-letter name; `moov` describes the sound and `mdat` holds it.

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
    yield { name: bytes.toString('latin1', at + 4, at + 8), start: at + header, end: at + size };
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
