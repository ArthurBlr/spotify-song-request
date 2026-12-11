// The tuner on the console of the pirate radio, on the server's side: its
// needle moves one step down or up the band at each press, and somewhere on
// the band hides a station, on a step that changes every day.
//
// The needle of each owner is kept here, never by the page: it starts in the
// middle of the band and is forgotten after FORGET_MS without a press. At both
// ends it stops. A press is { move: 'down' | 'up' }, and the page is told where
// the needle stands and how close it is to the station: { step, level }, with
// `level` one of LEVELS, and { edge: true } when the needle was at the end
// already. On the station's step it is { level: 'station', said }, a jingle,
// and the antennas are handed out (lib/wardrobe.js award, which the journal
// tells the room); someone who has them already still hears the station.
//
// The station's step is the same for everyone on a day of Paris, and changes
// at midnight: it is drawn from the date and the app's secret, so that nobody
// can read it in the code, and it is never sent before the needle is on it.

import { createHmac } from 'node:crypto';
import { getConfig } from '../config.js';
import { award } from '../wardrobe.js';

export const id = 'dial';

// How many steps the band has, and where the needle starts: in the middle.
export const STEPS = 24;
export const START = 12;
// How close the needle must be to hear something: a voice behind the static
// within VOICE_WITHIN steps, almost there within NEAR_WITHIN.
export const VOICE_WITHIN = 4;
export const NEAR_WITHIN = 1;
// A needle is forgotten after ten minutes without a press.
export const FORGET_MS = 10 * 60_000;
export const ANTENNAS = 'extra-antennas';

// From the farthest to the station itself.
export const LEVELS = ['static', 'voice', 'near', 'station'];

// What the station says when it comes in: one of these at each press.
export const JINGLES = [
  'Ici Radio Fantôme : vingt-quatre heures sur vingt-quatre, sans licence et sans regrets.',
  'Vous écoutez Fréquence Rouille, la seule radio qui émet d’un toit qui fuit.',
  'Radio Smog, en direct d’au-dessus des nuages. Enfin, du smog.',
  'Ici Ondes Libres : si vous nous entendez, la patrouille ne nous a pas encore trouvés.',
  'Pirate FM, la radio que votre propriétaire préfère ne pas connaître.',
  'Radio Clandestine, bonsoir. Demain on change de fréquence : bonne chance pour nous retrouver.',
  'Canal Grésil : la seule station qui passe entre deux parasites.',
  'Zone 9 Libre : pas de pub, pas de patron, pas d’autorisation.',
];

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });

// The needle of each owner, and when it last moved.
const needles = new Map(); // owner -> { step, at }
// Needles kept at most: past that, the oldest go.
const NEEDLES_MAX = 5000;

/** Forgets every needle: for the tests. */
export function resetDial() {
  needles.clear();
}

/** The day of Paris at `now`, as 2026-12-10: the station moves when it changes. */
export function dayOf(now) {
  return DAY.format(new Date(now));
}

/**
 * The step where the station is on the day of `now`: drawn from that day and
 * the app's secret, never the step the needle starts on.
 */
export function stationOn(now, secret = getConfig().secret) {
  const digest = createHmac('sha256', secret).update(`dial ${dayOf(now)}`).digest();
  const step = digest.readUInt32BE(0) % (STEPS - 1);
  return step >= START ? step + 1 : step;
}

/** How close `step` is to `station`, as one of LEVELS. */
export function levelOf(step, station) {
  const away = Math.abs(step - station);
  if (away === 0) return 'station';
  if (away <= NEAR_WITHIN) return 'near';
  if (away <= VOICE_WITHIN) return 'voice';
  return 'static';
}

/** One press on the tuner by `finder`: where the needle goes, and what comes through. */
export function press({ finder, body, now = Date.now(), random = Math.random }) {
  const owner = finder?.owner;
  if (!owner || finder.guest) return {};
  const move = body?.move === 'down' ? -1 : body?.move === 'up' ? 1 : 0;
  if (!move) return {};
  const last = needles.get(owner);
  const from = last && now - last.at < FORGET_MS ? last.step : START;
  const step = Math.min(STEPS - 1, Math.max(0, from + move));
  needles.delete(owner);
  needles.set(owner, { step, at: now });
  while (needles.size > NEEDLES_MAX) needles.delete(needles.keys().next().value);

  const told = { step, level: levelOf(step, stationOn(now)) };
  if (step === from) told.edge = true;
  if (told.level !== 'station') return told;
  told.said = JINGLES[Math.min(JINGLES.length - 1, Math.floor(random() * JINGLES.length))];
  if (award(finder, ANTENNAS, now).outcome === 'found') told.found = ANTENNAS;
  return told;
}
