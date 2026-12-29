// Sounds on the soundboard, for the tests that play some: the admin's are the only ones there are.

import { addSound } from '../lib/board.js';

const NAMES = ['airhorn', 'boing', 'buzzer', 'ding', 'gong', 'tada'];

/** Puts six sounds on the board. Returns their ids by name: they come from the bytes, so they are the same each time. */
export function fillBoard() {
  /** @type {Record<string, string>} */
  const ids = {};
  for (const name of NAMES) {
    const data = Buffer.from(`RIFF....WAVE ${name}`).toString('base64');
    const { sound, error } = addSound({ label: name, emoji: '🔔', data, durationMs: 500 });
    if (!sound) throw new Error(error);
    ids[name] = sound.id;
  }
  return ids;
}
