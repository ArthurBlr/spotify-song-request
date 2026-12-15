// @ts-check
// The sixteen places of the scenery behind the page, in the order the room
// goes round them with the tracks: the same names, in the same order, as in
// public/scenery.js, which draws them. The server only needs their names, to
// know a place the map asks for, and how the journal says that someone took
// everyone there.

export const PLACES = [
  ['grid', 'sur la voie rapide'],
  ['laundry', 'à la laverie'],
  ['sea', 'sur la jetée'],
  ['pit', 'au ring des robots'],
  ['street', 'au carrefour'],
  ['gamehall', 'à la salle de jeux'],
  ['roof', 'à la piscine du toit'],
  ['noodles', 'au comptoir de nouilles'],
  ['space', 'sur la lune'],
  ['metro', 'dans le métro'],
  ['desert', 'au drive-in du désert'],
  ['radio', 'à la radio pirate'],
  ['garage', 'à l’atelier'],
  ['ski', 'sur les pistes de ski'],
  ['greenhouse', 'à la serre'],
  ['temple', 'au temple'],
];

// After a trip on the map, nobody takes the room anywhere else for this long,
// so that the map does not become a game of ping-pong. The admin does not wait.
export const TRIP_WAIT_MS = 2 * 60_000;

/** The index of the place named `name`, or -1 when there is no such place. */
export function placeIndex(name) {
  return PLACES.findIndex(([id]) => id === name);
}
