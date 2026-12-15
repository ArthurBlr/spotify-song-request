// @ts-check
// The pages that have the room open each keep a stream of server-sent events
// from here: a line each time something happens in the room that the others
// should see or hear at once, such as a sound, a reaction or a request. The
// line says nothing but that: the page then asks /api/queue as it always
// does, and what it learns goes through the checks of that route. Polling
// stays, for the pages that have no stream.
//
// Like the rest of the room, the streams live in the memory of one server.

// At most one event this often: a burst of things done at once makes one.
const GAP_MS = 200;
// A comment line this often keeps proxies from closing a stream that is quiet.
const HEARTBEAT_MS = 25_000;
// A browser that loses its stream asks again after this long.
const RETRY_MS = 10_000;
// Streams open at once: a few tabs per browser, and a whole office behind one address.
const PER_VISITOR = 3;
const PER_ADDRESS = 60;

const encoder = new TextEncoder();
const streams = new Set(); // { id, address, controller }
let lastSent = -Infinity;
/** @type {NodeJS.Timeout | null} */
let pending = null;
/** @type {NodeJS.Timeout | null} */
let heartbeat = null;

function write(stream, text) {
  try {
    stream.controller.enqueue(encoder.encode(text));
  } catch {
    // The browser left without the stream being cancelled.
    forget(stream);
  }
}

function forget(stream) {
  streams.delete(stream);
  if (!streams.size) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}

/**
 * A stream of events for visitor `id`, who calls from `address`: the body of
 * the answer. Null when they, or their address, have as many open as allowed.
 * The stream is forgotten as soon as it is cancelled, which the server does
 * when the browser goes.
 */
export function openStream(id, address) {
  let mine = 0;
  let here = 0;
  for (const stream of streams) {
    if (stream.id === id) mine += 1;
    if (stream.address === address) here += 1;
  }
  if (mine >= PER_VISITOR || here >= PER_ADDRESS) return null;

  let stream;
  return new ReadableStream({
    start(controller) {
      stream = { id, address, controller };
      streams.add(stream);
      // A first line at once, so that proxies pass the answer on without waiting for more.
      write(stream, `retry: ${RETRY_MS}\n: open\n\n`);
      heartbeat ??= setInterval(() => {
        for (const one of streams) write(one, ': still here\n\n');
      }, HEARTBEAT_MS).unref();
    },
    cancel() {
      forget(stream);
    },
  });
}

/** Something happened in the room: every stream gets one line, soon, however many things happen together. */
export function stir(now = Date.now()) {
  if (pending || !streams.size) return;
  pending = setTimeout(
    () => {
      pending = null;
      lastSent = Date.now();
      for (const stream of streams) write(stream, 'data: change\n\n');
    },
    Math.max(0, lastSent + GAP_MS - now),
  );
}

/** How many streams are open. */
export function openStreams() {
  return streams.size;
}

/** Closes every stream. Tests start from here. */
export function resetEvents() {
  for (const stream of streams) {
    try {
      stream.controller.close();
    } catch {
      // Already closed.
    }
  }
  streams.clear();
  clearInterval(heartbeat);
  heartbeat = null;
  clearTimeout(pending);
  pending = null;
  lastSent = -Infinity;
}
