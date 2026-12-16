// @ts-check
// What the store keeps of the room across restarts (lib/store.js): one key
// per module, sr:<name>, each read back on start in this order.
//
// Kept: the queue and the track that is on, where the room is in the scenery
// (lineup), the playlists and the one in the background (playlists), the
// journal, the chat, the jail and the votes (room), who may enter the back
// room (secret), and the people with a personal link, the mode of the room
// and their counts (people: written only once the admin used it), and who owns
// which avatar item won (wardrobe: written only once someone found one), and
// the chips of the table downstairs (purse: written only once someone sat), and
// the sounds the admin added to the soundboard (board: written only once one was). The
// history of what people did is a list of its own, sr:activity (lib/people.js).
//
// Not kept: who is here and their avatars (each browser sends its own again
// at its next poll), what the avatars do and the sounds of the soundboard
// (they last 20 seconds), the waits between two sounds, the limits per
// address, the sound of the tracks (fetched again from Lavalink, as for any
// track), the covers, the streams of events, and the table of the games
// (lib/games.js: a game would not outlast a restart, its clock runs out).

import { dumpBoard, restoreBoard } from './board.js';
import { dumpLineup, restoreLineup } from './lineup.js';
import { dumpPeople, restorePeople } from './people.js';
import { dumpPlaylists, restorePlaylists } from './playlists.js';
import { dumpRoom, restoreRoom } from './room.js';
import { dumpSecret, restoreSecret } from './secret.js';
import { dumpPurse, restorePurse } from './secret-table.js';
import { dumpWardrobe, restoreWardrobe } from './wardrobe.js';

export const SNAPSHOTS = {
  playlists: { dump: dumpPlaylists, restore: restorePlaylists },
  // Written every few seconds too while a track plays, so that after a crash,
  // with no last write, the track goes on a few seconds at most before where it was.
  lineup: { dump: dumpLineup, restore: restoreLineup, refreshMs: 5000 },
  room: { dump: dumpRoom, restore: restoreRoom },
  secret: { dump: dumpSecret, restore: restoreSecret },
  people: { dump: dumpPeople, restore: restorePeople },
  wardrobe: { dump: dumpWardrobe, restore: restoreWardrobe },
  purse: { dump: dumpPurse, restore: restorePurse },
  board: { dump: dumpBoard, restore: restoreBoard },
};
