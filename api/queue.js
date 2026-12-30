// @ts-check
// GET  /api/queue                     -> { playing, progress, requester, next, playlists, loading, stuck, cooldown,
//                                         present, people, can, soundWait, skip, pause, journal, chat, jailed,
//                                         vip, turn, now }
//   `playing` is the track that is on, with the address of its sound in `stream`, and `progress`
//   how far into it the music is: every browser plays that, at that point. `next` is the queue,
//   in the order it will play: each track carries who asked for it, and the first one its
//   `stream` once its sound is here, for the browsers to get it ahead. `loading` says that the
//   sound of the first track is on its way while nothing plays, and `stuck` why it does not
//   come. `requester` is who asked for the track that is playing. `can` lists what an avatar may
//   be made to do, the sounds of the soundboard, and the games one may offer someone from their
//   character, `dare`: [{ name, dare }], `dare` being the words that follow « défier ». `soundWait` is how long this browser has to
//   wait before playing one, { seconds, why }, or null. `journal` is who did what, the latest
//   first. `chat` is what people wrote for the room, { messages, ids }: the messages written after
//   the one whose id the page gives as ?since=<id> (all of them without it), oldest first, and the
//   ids of every message kept, for the page to drop those taken out since.
//   `jailed` is the seconds this browser still has to spend in jail. `vip` is whether this
//   browser holds a code. `owns` lists the ids of the avatar items it won (lib/wardrobe.js),
//   kept for its person when it came with a link: it is there only once it found one. `chips`
//   is the count of the purse it holds (lib/secret-table.js), there only for who has one. `backRoom` is the seconds
//   the back room stays open to this browser (lib/secret.js), there only for a browser it is open to: the
//   map shows it its door. `admin` is there, true, for the browser that runs the page; when one
//   has just shown an admin code that did not count, `adminRefused` says why: 'wrong', or 'wait'
//   after too many wrong ones. Neither is there for anyone else, nor is `backup`, which tells the
//   admin whether the room is kept across restarts: 'active', 'waiting' while Redis cannot be
//   written to, or 'off' when none is set (lib/store.js). `host` is there, true, for the admin of
//   the first admin code, the owner of the page: the crown, over the head and as an accessory, is
//   theirs alone, and `people` marks them `host`. `turn` counts the tracks that
//   have started: the page changes its scenery each time it goes up. `trip` is there once
//   someone has taken the room somewhere with the map:
//   { place, stop, trips, wait }, the place where the room is, the count of places it has been
//   through (the page shows place `stop` modulo their number), how many trips the map made, and
//   the seconds before the next one may leave. The `image` of a track is the address of its cover on this server (/api/cover).
//   `game` is there while a game is on the table of the room (lib/games.js stampOf):
//   { v, game, phase, turn, seat?, dare?, free?, lapsed? }, `v` going up at each change of the
//   table, `seat` there for a browser that sits at it, `dare` while the game waits for one person,
//   { by, to, at, left, you? }, `free` once it is over and this browser may open the next one,
//   `lapsed` for a while for the two of a challenge that was not taken, { at, words }, and then
//   it may come alone. The game itself is at /api/game.
//   `playlists` are the playlists people brought, the latest first: { id, name, source, count,
//   image, by, on }, `on` for those that play in the background. The tracks they lined up, six
//   at most, wait behind the requests: they have no requester, and the name of the playlist in
//   `playlist`.
//   Personal links (lib/people.js): `me` is there, { name }, for a browser that came in with the
//   link of a person, `name` being the first name the admin gave them; the page shows the code
//   of a link once, in x-key, and `linkRefused` says why it did not count ('wrong', 'wait',
//   'revoked', 'later'), `linkLost` why the link this browser came in with no longer does
//   ('revoked', 'gone'). In the mode « sur invitation », `guest` is there, true, for a browser
//   with neither a link, nor a VIP code, nor the admin's cookie: it sees and hears, and does nothing; it is not
//   among `people` nor counted in `present`, and `guests` counts them apart, when there are
//   some. The admin gets the `mode`, 'open' or 'invite', and the first name, `real`, of whoever
//   came in with a link, next to their pseudo in `people`, `journal` and `chat`. None of these
//   is there for anyone else: with the mode open, a browser without a link gets what it always did.
// POST /api/queue { add: <uri> }      -> queues a track, or moves it to the head when it already waits
// POST /api/queue { remove: <uri> }   -> takes a waiting track out of the queue
// POST /api/queue { skip: <uri> }     -> this browser's vote to skip the track that is playing
// POST /api/queue { pause: true }     -> pauses the music for everyone; false starts it again
// POST /api/queue { playlist: <link> } -> reads a playlist or an album from its link, and keeps it
// POST /api/queue { launch: <id> }    -> makes a playlist the music in the background, alone: its tracks
//                                        play whenever no request waits. null stops all that plays there
// POST /api/queue { mix: <id> }       -> mixes a playlist with those that play in the background
// POST /api/queue { unmix: <id> }     -> takes a playlist out of those: the others go on
// POST /api/queue { drop: <id> }      -> takes a playlist away: code holders only
// POST /api/queue { jail: <key> }     -> this browser's vote to send someone present to jail
// POST /api/queue { sound: "b-…" }    -> a sound of the soundboard, for everyone to hear. Each person
//                                        waits between two, code holders apart, and the room hears
//                                        a few at most in a short while: see lib/room.js
// POST /api/queue { travel: "temple" } -> takes the whole room to a place of the scenery, from the map.
//                                        Then nobody travels for two minutes, except the admin
// POST /api/queue { chat: "Salut !" } -> a message in the chat, for everyone to read: one line of
//                                        200 characters at most, from someone whose avatar has a name
// POST /api/queue { erase: <id> }     -> takes a message out of the chat: the admin only
// The admin only (anyone else is answered as if these fields were not there):
// POST /api/queue { pass: <uri> }     -> skips the track that is playing at once, without a vote
// POST /api/queue { bump: <uri> }     -> moves any waiting track to the head of the queue
// POST /api/queue { clear: true }     -> takes every request out of the queue
// POST /api/queue { arrest: <key> }   -> sends someone present to jail at once, without a vote
// POST /api/queue { release: <key> }  -> lets someone out of jail
// POST /api/queue { react: "🔥" }     -> this browser's avatar does it, for everyone to see. Also
//                                        { move: "spin" }, { say: "Encore !" }, and
//                                        { gift: "👏", to: <key> } for someone else present. A move is
//                                        refused, 409 `stuck`, while a mishap keeps the avatar where it
//                                        stands (lib/mishaps.js)
// POST /api/queue { five: <key> }     -> offers a high five to someone else present, for 20 s: one at a
//                                        time, and a rest between two to the same person. To someone who
//                                        offers one to this browser, it is taken at once
// POST /api/queue { clap: <key> }     -> takes the high five someone offers this browser: the two clap,
//                                        on every page. 409 `five_lapsed` once it is no longer open
// In the mode « sur invitation », every POST of a guest is answered 403 `guest`.

import { failureOf, fetchAhead, isFetching, keepOnly, soundOf } from '../lib/audio.js';
import { boardIds, boardSounds, isBoardSound } from '../lib/board.js';
import { getConfig, missingSettings } from '../lib/config.js';
import { copyStatus } from '../lib/copies.js';
import { coverUrl, playlistCoverUrl } from '../lib/covers.js';
import { countGift } from '../lib/generous.js';
import { dareList, seen as seenAtTable, settle as settleTable, stampOf } from '../lib/games.js';
import {
  adminOf,
  checkAccess,
  cooldownCookie,
  cooldownRemaining,
  identify,
  linkOf,
  rateLimit,
  soundUrl,
  vipOf,
} from '../lib/guard.js';
import { clientIp, fail, json } from '../lib/http.js';
import { describeFailure, getTrack, playerFailure, TRACK_URI } from '../lib/lavalink.js';
import {
  endIfOver,
  enqueue,
  goTo,
  onAir,
  promote,
  putOn,
  queued,
  setPaused,
  takeOff,
  turns,
  upNext,
  whereabouts,
  withdraw,
  withdrawBackground,
  withdrawRequests,
} from '../lib/lineup.js';
import { stuckFor } from '../lib/mishaps.js';
import { placeIndex, PLACES, TRIP_WAIT_MS } from '../lib/places.js';
import { drawNext, forget, giveBack, heard, inBackground, isDrawing, isResting, isSilent, keep, launch, mix, played, playlists, remember, stop, unheard, unmix, variety } from '../lib/playlists.js';
import {
  bind,
  count as countFor,
  currentMode,
  DIRECTORY,
  GUEST_MESSAGE,
  guestCount,
  inviteOnly,
  personIdOf,
  realNames,
  record,
  visit,
} from '../lib/people.js';
import {
  act,
  CHAT_MAX,
  chatOf,
  cleanAvatar,
  closeVote,
  crown,
  eraseMessage,
  FIVE_MS,
  GIFTS,
  JAIL_MS,
  jailedFor,
  journalOf,
  leave,
  markPresent,
  MOVES,
  note,
  offerFive,
  personOf,
  playSound,
  postMessage,
  presentCount,
  presentPeople,
  REACTIONS,
  SAYINGS,
  sendToJail,
  setFree,
  skipTally,
  soundWait,
  takeFive,
  voteToJail,
  voteToSkip,
  wear,
} from '../lib/room.js';
import { passLeft } from '../lib/secret.js';
import { chipsOf, holdsPurse, settlePurse } from '../lib/secret-table.js';
import { PlaylistError, readPlaylist } from '../lib/sources.js';
import { status as backupStatus } from '../lib/store.js';
import { keepWorn, owns, settleOwner, wonNumbers } from '../lib/wardrobe.js';

const JOURNAL_SHOWN = 20;
// A sound that did not come is asked for again after this long.
const RETRY_MS = 10_000;
// A track YouTube refuses this many times in a row leaves the queue.
const TRIES = 2;
// The playlists in the background show this many of their tracks to come in the queue.
const AHEAD = 6;

/**
 * Moves the music on: takes off the track that has ended, puts the next one
 * on once its sound is here, and fetches the sound of the one after. When no
 * request waits, the playlists in the background give the next one. The page
 * calls it at every visit, and `npm start` every second.
 */
function step(now = Date.now()) {
  endIfOver(now);

  // A track YouTube will not give does not hold up the ones behind it.
  for (let next = upNext(); next; next = upNext()) {
    const failure = failureOf(next.uri);
    if (failure?.error.code !== 'unplayable' || failure.count < TRIES) break;
    withdraw(next.uri);
    console.error(`Dropped ${next.uri}: ${failure.error.message}`);
    // What a playlist lined up goes without a word: another of its tracks follows.
    if (next.playlist) unheard(now);
    else note(null, `« ${next.track.name} » n’a pas pu être lu : YouTube le refuse`);
  }

  if (!onAir(now) && upNext()) {
    const sound = soundOf(upNext().uri);
    const on = sound ? putOn(sound.durationMs, now) : null;
    if (on) heard();
    if (on?.playlist) played();
    // Someone's request counts as well: the playlists do not play it again right after.
    else if (on) remember({ ...on.track, uri: on.uri });
  }
  feed(now);

  const next = upNext();
  keepOnly([onAir(now)?.uri, next?.uri].filter(Boolean));
  if (!next || soundOf(next.uri) || isFetching(next.uri)) return;
  const failure = failureOf(next.uri);
  if (failure && now - failure.at < RETRY_MS) return;
  // A request is tried at once, whatever became of the tracks of the playlist.
  if (next.playlist && isResting(now)) return;
  fetchAhead(next.uri).then((here) => {
    const failed = here ? null : failureOf(next.uri);
    if (failed?.count === 1) console.error(`No sound for ${next.uri} (${failed.error.code}): ${failed.error.message}`);
    step();
  });
}

/**
 * Lines up the tracks to come of the playlists that play in the background,
 * one at a time until a few wait: they show in the queue, behind the
 * requests, and the sound of the first is fetched while the track before it
 * plays.
 */
function feed(now) {
  if (!inBackground().length) return;
  // Short playlists cannot line up more tracks than they have besides the one that plays.
  const wanted = Math.max(1, variety(AHEAD + 1) - 1);
  if (queued().filter((one) => one.playlist).length >= wanted) return;
  // Lined up the moment it is found: a step that comes in between would draw one too many.
  void drawNext(now, (request) => {
    // Refused when the track plays or waits already: the next visit draws another.
    if (enqueue({ ...request, by: null, avatar: null }) === 'added') step();
  });
}

/** Keeps the music going while no page is on screen: `npm start` calls it every second. */
export function tick() {
  if (missingSettings(getConfig()).length) return;
  step();
  // A player whose time is up loses now, not at the next visit: every page hears of it.
  settleTable();
}

/** Why the sound of the next track does not come, as the page says it; null when it does, or none waits. */
function stuckMessage() {
  const next = upNext();
  if (next?.playlist && isSilent()) return 'Le lecteur de musique ne donne aucun son pour l’instant : la playlist réessaie toutes les deux minutes.';
  const failure = next ? failureOf(next.uri) : null;
  return failure ? describeFailure(failure.error).message : null;
}

/** The look a browser sends along with every poll, in a header, as it sent it: null when there is none. */
function sentLook(request) {
  const sent = request.headers.get('x-avatar');
  if (!sent || sent.length > 600) return null;
  try {
    return JSON.parse(decodeURIComponent(sent));
  } catch {
    return null;
  }
}

/**
 * The avatar a browser sends along with every poll, made safe. It is kept in
 * the browser: the server only passes it on, so it survives a restart.
 * `allowed` is { vip, admin, host, won }, what this browser may wear beyond
 * the open choices (lib/room.js cleanAvatar).
 */
function sentAvatar(request, allowed) {
  return cleanAvatar(sentLook(request), allowed);
}

/**
 * The numbers of the items `owner` may wear (lib/wardrobe.js). The first look
 * they send gives them first what they wore of the choices that were open to
 * all (keepWorn).
 */
function wonBy(request, owner) {
  keepWorn(owner, sentLook(request));
  return wonNumbers(owner);
}

/** Hands a visitor the cookies they are due, whatever the answer is. */
function withCookie(response, ...cookies) {
  for (const cookie of cookies) {
    if (cookie) response.headers.append('set-cookie', cookie);
  }
  return response;
}

/**
 * Writes down in the journal what a visitor did: `text` follows their name.
 * What the admin does carries the mark of the admin, for everyone to see.
 */
function log(visitor, text) {
  if (visitor.id) note(visitor.id, text, Date.now(), Boolean(visitor.admin));
  else note(null, `Quelqu’un ${text}`);
}

/**
 * Writes down in the admin's history what a visitor did (lib/people.js):
 * `kind`, and the few words that go with it, such as a title.
 */
function trace(visitor, kind, /** @type {object | null} */ detail = null) {
  const name = visitor.id ? (personOf(visitor.id, visitor.id).avatar?.name ?? '') : '';
  record(kind, { person: visitor.person ?? null, admin: Boolean(visitor.admin), name, detail });
}

/** The same, for someone else present: `id` is their visitor id. */
function traceOther(id, kind, /** @type {object | null} */ detail = null) {
  record(kind, { person: personIdOf(id), name: personOf(id, id).avatar?.name ?? '', detail });
}

/** The words of a track for the history. */
function aboutTrack(track) {
  return { title: track.name, artist: track.artists ?? '' };
}

const WINDOW_MS = 10 * 60_000;

/**
 * Counts one more `action` of a visitor against its limit, `limit` per
 * address in ten minutes: 0 when it may go on. The admin is counted apart,
 * per browser and with ten times as many: at a host a whole office shares
 * one address, and the others must not use up the admin's share. The limit
 * itself stays, for it protects the server.
 */
function overLimit(request, visitor, action, limit) {
  return visitor.admin
    ? rateLimit(`${action}:admin:${visitor.id}`, limit * 10, WINDOW_MS)
    : rateLimit(`${action}:${clientIp(request)}`, limit, WINDOW_MS);
}

/** The name of someone for the journal. */
function nameOf(id, avatar) {
  return personOf(id, null, avatar).name || 'un anonyme';
}

function minutes(seconds) {
  return `${Math.ceil(seconds / 60)} min`;
}

/** The seconds before the map may take the room somewhere again: 0 when it may now. */
function tripWait(now = Date.now()) {
  const at = whereabouts()?.at;
  // Never null once the room has made a trip, which `whereabouts` needs.
  return at === undefined ? 0 : Math.max(0, Math.ceil((/** @type {number} */ (at) + TRIP_WAIT_MS - now) / 1000));
}

/** Where the map has taken the room, as /api/queue says it; null as long as nobody used it. */
function tripSeen() {
  const where = whereabouts();
  if (!where) return null;
  const [place] = PLACES[where.stop % PLACES.length];
  return { place, stop: where.stop, trips: where.trips, wait: tripWait() };
}

/** The id of the latest message the page has, from ?since=<id>: 0 when it has none. */
function chatSince(request) {
  const since = Number(new URL(request.url).searchParams.get('since'));
  return Number.isSafeInteger(since) && since > 0 ? since : 0;
}

export function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  const visitor = identify(request, cfg);
  const { admin, host, cookie: adminCookie, refused } = adminOf(request, cfg, visitor.id);
  const shown = vipOf(request, cfg, visitor.id);
  // The admin holds every code.
  const vip = shown.vip || admin;
  // A personal link, shown once or held in a cookie (lib/people.js).
  const link = linkOf(request, cfg, visitor.id, request.headers.get('x-key'), DIRECTORY);
  if (link.person) bind(visitor.id, link.person);
  // In the mode « sur invitation », whoever has neither a link, nor a VIP code (it counts as an
  // invitation), nor the admin's cookie only watches.
  const guest = !vip && !link.person && inviteOnly();
  // What this browser found, kept for its person when it came with a link (lib/wardrobe.js).
  const owner = settleOwner(visitor.id, link.person?.id ?? null);
  const allowed = { vip, admin, host, won: wonBy(request, owner) };
  // A page that is not on screen still asks, to follow the music: it does
  // not count as someone present.
  const away = request.headers.get('x-away') === '1';
  if (guest) {
    leave(visitor.id);
  } else if (!away) {
    markPresent(visitor.id);
    wear(visitor.id, sentAvatar(request, allowed), vip, admin);
    crown(visitor.id, host);
  }
  if (visitor.id) {
    const pseudo = guest ? (sentAvatar(request, allowed)?.name ?? '') : (personOf(visitor.id, visitor.id).avatar?.name ?? '');
    visit(visitor.id, { person: link.person, admin, guest, away, name: pseudo });
  }
  // A player whose page still asks, even from the background, has not left the table.
  if (!guest) seenAtTable(visitor.id);
  step();
  // The admin reads the first name of whoever came in with a link, next to their pseudo.
  const names = admin ? realNames() : null;
  const named = (who) => (names?.has(who?.key) ? { ...who, real: names.get(who.key) } : who);
  const guests = inviteOnly() ? guestCount() : 0;
  const playing = onAir();
  const requesterOf = (request) => (request?.by ? personOf(request.by, visitor.id, request.avatar) : null);
  // A browser reads the cover of a track from this server, not from YouTube (lib/covers.js).
  const shownTrack = (/** @type {{ uri: string, track: any, playlist?: { name: string } }} */ { uri, track, playlist }) => ({
    ...track,
    ...(track.image && { image: coverUrl(uri) }),
    ...(playlist && { playlist: playlist.name }),
  });
  const background = inBackground();
  const trip = tripSeen();
  const found = owns(owner);
  const purse = settlePurse(visitor.id, link.person?.id ?? null);
  // A guest gets no way down (api/secret.js): no door either.
  const backRoom = guest || !visitor.id ? 0 : passLeft(visitor.id);
  const game = stampOf(visitor.id);
  return withCookie(
    json({
      playing: playing ? { ...shownTrack(playing), stream: soundUrl(playing.uri, cfg) } : null,
      progress: playing ? { ms: playing.ms, paused: playing.paused } : null,
      requester: requesterOf(playing),
      next: queued().map((request, index) => ({
        ...shownTrack(request),
        requester: requesterOf(request),
        // The browsers fetch the sound of the next track while this one plays.
        ...(index === 0 && soundOf(request.uri) && { stream: soundUrl(request.uri, cfg) }),
      })),
      playlists: playlists().map((list) => ({
        id: list.id,
        name: list.name,
        source: list.source,
        count: list.tracks.length,
        image: list.image ? playlistCoverUrl(list.id) : null,
        by: list.by ? personOf(list.by, visitor.id, list.avatar) : null,
        on: background.includes(list),
      })),
      loading: !playing && (Boolean(upNext()) || isDrawing()) && !stuckMessage(),
      stuck: stuckMessage(),
      cooldown: cooldownRemaining(request, cfg),
      present: presentCount(),
      people: names ? presentPeople(visitor.id).map(named) : presentPeople(visitor.id),
      can: { react: REACTIONS, move: MOVES, say: SAYINGS, give: GIFTS, sound: boardIds(), dare: dareList() },
      // The sounds the admin added, in the order of the board: their files are at /api/board?id=….
      ...(boardIds().length && { board: boardSounds() }),
      soundWait: visitor.id ? soundWait(visitor.id, vip) : null,
      skip: skipTally(playing?.uri, visitor.id),
      pause: playing ? { paused: playing.paused } : null,
      journal: journalOf(visitor.id)
        .slice(0, JOURNAL_SHOWN)
        .map((line) => (names && line.who ? { ...line, who: named(line.who) } : line)),
      chat: names ? namedChat(chatOf(visitor.id, chatSince(request)), named) : chatOf(visitor.id, chatSince(request)),
      jailed: visitor.id ? jailedFor(visitor.id) : 0,
      vip,
      // Only once this browser has found something: the items it may wear on top of the others.
      ...(found.length && { owns: found }),
      // Only for who has a purse: what is in it.
      ...(holdsPurse(purse) && { chips: chipsOf(purse) }),
      // Only for a browser the back room is open to: the others get what they always did.
      ...(backRoom > 0 && { backRoom }),
      // Only for the admin, or a browser that just showed an admin code: the others get what they always did.
      ...(admin && { admin: true, backup: backupStatus().state, copy: copyStatus(), mode: currentMode() }),
      // Only for the host, the owner of the page: the crown is theirs to wear.
      ...(host && { host: true }),
      ...(refused && { adminRefused: refused }),
      // Only for a browser that came in with a personal link, or tried to; and, in the mode
      // « sur invitation », for the guests and about them. With the mode open, a browser
      // without a link gets none of them.
      ...(link.person && { me: { name: link.person.name } }),
      ...(link.refused && { linkRefused: link.refused }),
      ...(link.lost && !link.person && { linkLost: link.lost }),
      ...(guest && { guest: true }),
      ...(guests > 0 && { guests }),
      turn: turns(),
      // Only once someone has used the map: until then, the page answers as it always did.
      ...(trip && { trip }),
      // Only while a game is on the table: a few numbers, the game itself is at /api/game.
      ...(game && { game }),
      // The clock the avatars walk to, for them to be at the same spot on every screen.
      now: Date.now(),
    }),
    visitor.cookie,
    shown.cookie,
    adminCookie,
    link.cookie,
  );
}

/** The chat as the admin reads it: `named` adds the first name of whoever wrote with a link. */
function namedChat(chat, named) {
  return { ...chat, messages: chat.messages.map((message) => ({ ...message, who: named(message.who) })) };
}

export async function POST(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  // Requiring JSON keeps other websites from posting here through a plain form.
  if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
    return fail(415, 'bad_request', 'Requête invalide.');
  }
  const body = await request.json().catch(() => null);
  const visitor = identify(request, cfg);
  // Each action of the admin is checked here, from the cookie: never on the word of the page.
  const boss = adminOf(request, cfg, visitor.id);
  visitor.admin = boss.admin;
  visitor.host = boss.host;
  // The same for a personal link: from its cookie only, at every action.
  const link = linkOf(request, cfg, visitor.id, null, DIRECTORY);
  visitor.person = link.person?.id ?? null;
  if (link.person) bind(visitor.id, link.person);
  const send = (response) => withCookie(response, visitor.cookie);

  // In the mode « sur invitation », a guest watches and listens, and does nothing else. A VIP
  // code counts as an invitation.
  if (!visitor.admin && !visitor.person && inviteOnly() && !vipOf(request, cfg, visitor.id).vip) {
    return send(fail(403, 'guest', GUEST_MESSAGE));
  }

  // In jail: they see the page, and do nothing on it. The admin is never there.
  const jailed = visitor.id && !visitor.admin ? jailedFor(visitor.id) : 0;
  if (jailed) {
    return send(fail(403, 'jailed', `Tu es en prison : encore ${minutes(jailed)} sans rien toucher.`, { jailed }));
  }

  if (body?.add !== undefined) return send(await addTrack(request, cfg, visitor, body.add));
  if (body?.remove !== undefined) return send(removeTrack(request, visitor, body.remove));
  if (body?.pause !== undefined) return send(pauseOrPlay(request, visitor, body.pause));
  if (body?.playlist !== undefined) return send(await addPlaylist(request, visitor, body.playlist));
  if (body?.launch !== undefined) return send(launchOrStop(request, visitor, body.launch));
  if (body?.mix !== undefined) return send(mixIn(request, visitor, body.mix));
  if (body?.unmix !== undefined) return send(takeOut(request, visitor, body.unmix));
  if (body?.drop !== undefined) return send(dropPlaylist(request, cfg, visitor, body.drop));
  if (body?.jail !== undefined) return send(jailVote(visitor, body.jail));
  if (body?.sound !== undefined) return send(soundOff(request, cfg, visitor, body.sound));
  if (body?.travel !== undefined) return send(travel(request, visitor, body.travel));
  if (body?.chat !== undefined) return send(writeMessage(request, cfg, visitor, body.chat));
  if (body?.erase !== undefined) return send(unwrite(visitor, body.erase));
  if (body?.five !== undefined) return send(highFive(visitor, body.five, false));
  if (body?.clap !== undefined) return send(highFive(visitor, body.clap, true));
  // Taken for the admin only: anyone else goes on as if these were not there.
  for (const [field, run] of Object.entries(visitor.admin ? ADMIN_ACTIONS : {})) {
    if (body?.[field] === undefined) continue;
    if (rateLimit(`admin:${visitor.id}`, 300, WINDOW_MS)) {
      return send(fail(429, 'rate_limited', 'Doucement, chef : réessaie dans quelques minutes.'));
    }
    markPresent(visitor.id);
    return send(run(visitor, body[field]));
  }
  for (const [field, kind] of [['react', 'emoji'], ['move', 'move'], ['say', 'say'], ['gift', 'gift']]) {
    if (body?.[field] !== undefined) return send(showOff(visitor, kind, body[field], body.to));
  }
  const uri = typeof body?.skip === 'string' ? body.skip : '';
  if (!uri) return send(fail(400, 'bad_request', 'Vote invalide.'));
  return send(voteSkip(request, visitor, uri));
}

/** Queues a track, or moves it to the head of the queue when it already waits there. */
async function addTrack(request, cfg, visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');

  // The admin does not wait between two requests.
  const cooldown = visitor.admin ? 0 : cooldownRemaining(request, cfg);
  if (cooldown) {
    return fail(429, 'cooldown', `Doucement : prochaine demande possible dans ${cooldown} s.`, {
      retryAfter: cooldown,
    });
  }
  const wait = overLimit(request, visitor, 'request', 30);
  if (wait) {
    return fail(429, 'rate_limited', 'Beaucoup de demandes en ce moment, réessaie dans quelques minutes.', {
      retryAfter: wait,
    });
  }
  markPresent(visitor.id);

  try {
    step();
    const playing = onAir();
    const known = queued().find((one) => one.uri === uri)?.track ?? (playing?.uri === uri ? playing.track : null);
    const track = known ?? (await getTrack(uri));
    if (!track) return fail(404, 'unknown_track', 'YouTube ne connaît pas ce titre, ou il ne peut pas être lu ici.');

    const avatar = visitor.id ? personOf(visitor.id, visitor.id).avatar : null;
    const outcome = enqueue({ uri, track, by: visitor.id, avatar });
    if (outcome === 'playing') return fail(409, 'already_queued', 'Ce titre est déjà en cours de lecture.');
    if (outcome === 'full') return fail(409, 'queue_full', "La file d'attente est pleine : attends qu'elle avance un peu.");

    // First in line: its sound is fetched at once.
    step();
    const moved = outcome === 'moved';
    act(visitor.id, 'did', moved ? 'bump' : 'add');
    log(visitor, moved ? `a remonté « ${track.name} » en tête de la file` : `a ajouté « ${track.name} »`);
    trace(visitor, 'add', { ...aboutTrack(track), ...(moved && { moved: true }) });
    countFor(visitor.person, 'asked');
    const waits = visitor.admin ? 0 : cfg.cooldownSeconds;
    const response = json({ ok: true, moved, cooldown: waits });
    if (waits) response.headers.append('set-cookie', cooldownCookie(request, cfg));
    return response;
  } catch (err) {
    return playerFailure(err);
  }
}

/** Takes a track out of the queue of the page. Anyone may: the journal says who did. */
function removeTrack(request, visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');
  if (overLimit(request, visitor, 'remove', 30)) {
    return fail(429, 'rate_limited', 'Beaucoup de titres retirés en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  const removed = withdraw(uri);
  if (!removed) return fail(409, 'not_queued', "Ce titre n'est plus dans la file d'attente.");
  act(visitor.id, 'did', 'remove');
  const whose = removed.by && removed.by !== visitor.id ? `, demandé par ${nameOf(removed.by, removed.avatar)}` : '';
  log(visitor, `a retiré « ${removed.track.name} »${whose}`);
  trace(visitor, 'remove', aboutTrack(removed.track));
  step();
  return json({ ok: true });
}

/** Pauses the music for everyone, or starts it again: anyone may, at once. */
function pauseOrPlay(request, visitor, paused) {
  if (typeof paused !== 'boolean') return fail(400, 'bad_request', 'Requête invalide.');
  if (overLimit(request, visitor, 'pause', 30)) {
    return fail(429, 'rate_limited', 'Beaucoup de pauses en ce moment, réessaie dans quelques minutes.');
  }

  step();
  if (!onAir()) return fail(409, 'nothing_playing', "Rien n'est en lecture pour l'instant.");
  if (!setPaused(paused)) return json({ paused, changed: false });
  markPresent(visitor.id);
  act(visitor.id, 'did', paused ? 'pause' : 'play');
  log(visitor, paused ? 'a mis la musique en pause' : 'a relancé la musique');
  trace(visitor, paused ? 'pause' : 'play');
  return json({ paused, changed: true });
}

/** Reads a playlist or an album from its link, and keeps it for everyone to launch. */
async function addPlaylist(request, visitor, link) {
  if (typeof link !== 'string' || !link.trim() || link.length > 500) return fail(400, 'bad_request', 'Lien invalide.');
  if (overLimit(request, visitor, 'playlist', 20)) {
    return fail(429, 'rate_limited', 'Beaucoup de playlists ajoutées en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  let read;
  try {
    read = await readPlaylist(link.trim());
  } catch (err) {
    return err instanceof PlaylistError ? fail(err.status, err.code, err.message) : playerFailure(err);
  }
  const avatar = visitor.id ? personOf(visitor.id, visitor.id).avatar : null;
  const { outcome, playlist } = keep(read, visitor.id, avatar);
  if (outcome === 'full') {
    return fail(409, 'library_full', 'Il y a déjà beaucoup de playlists ici : il faut en supprimer une avant.');
  }
  if (outcome === 'heavy') {
    return fail(409, 'library_heavy', 'Les playlists d’ici comptent déjà trop de titres pour celle-ci : il faut en supprimer une avant.');
  }
  const updated = outcome === 'updated';
  const count = playlist.tracks.length;
  act(visitor.id, 'did', 'add');
  log(visitor, `a ${updated ? 'mis à jour' : 'ajouté'} la playlist « ${playlist.name} » (${count} titres)`);
  trace(visitor, 'playlist', { name: playlist.name, count, ...(updated && { updated: true }) });
  return json({ ok: true, id: playlist.id, name: playlist.name, count, updated });
}

/** Why `visitor` may not change what plays in the background to `id` now, or null. */
function launchRefusal(request, visitor, id) {
  if (typeof id !== 'string') return fail(400, 'bad_request', 'Requête invalide.');
  if (overLimit(request, visitor, 'launch', 20)) {
    return fail(429, 'rate_limited', 'Beaucoup de playlists lancées en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);
  return null;
}

const unknownPlaylist = () => fail(404, 'unknown_playlist', "Cette playlist n'est plus là.");

/**
 * What the playlists had lined up, or only the one of this `id`, leaves the queue: it keeps its turn.
 * @param {string | null} [id]
 */
const giveBackLinedUp = (id = null) => giveBack(withdrawBackground(id).map((one) => ({ ...one.track, uri: one.uri })));

/**
 * Makes a playlist the music in the background, alone, or stops all that
 * plays there when `id` is null. Anyone may: the journal says who did.
 */
function launchOrStop(request, visitor, id) {
  const refused = launchRefusal(request, visitor, id ?? '');
  if (refused) return refused;

  const before = inBackground();
  if (id === null) {
    if (!before.length) return fail(409, 'no_playlist', 'Aucune playlist ne joue en fond.');
    stop();
  } else {
    if (before.length === 1 && before[0].id === id) return fail(409, 'already_on', 'Cette playlist joue déjà en fond.');
    if (!launch(id)) return unknownPlaylist();
  }
  // The track that plays goes on to its end; what was lined up before does not.
  giveBackLinedUp();
  const names = (id === null ? before : inBackground()).map((one) => one.name);
  const quoted = names.map((name) => `« ${name} »`).join(', ');
  act(visitor.id, 'did', id === null ? 'pause' : 'play');
  log(visitor, id === null ? `a arrêté ${names.length > 1 ? 'les playlists' : 'la playlist'} ${quoted}` : `a lancé la playlist ${quoted} en fond`);
  trace(visitor, id === null ? 'stop' : 'launch', { name: names[0], ...(names.length > 1 && { count: names.length }) });
  step();
  return json({ ok: true, name: names[0] });
}

/** Mixes a playlist with those that play in the background; alone there, it is launched. */
function mixIn(request, visitor, id) {
  if (!inBackground().length) return launchOrStop(request, visitor, id ?? '');
  const refused = launchRefusal(request, visitor, id);
  if (refused) return refused;

  if (inBackground().some((one) => one.id === id)) return fail(409, 'already_on', 'Cette playlist joue déjà en fond.');
  const playlist = mix(id);
  if (!playlist) return unknownPlaylist();
  // Drawn again, what is lined up is a mix at once.
  giveBackLinedUp();
  act(visitor.id, 'did', 'play');
  log(visitor, `a mélangé la playlist « ${playlist.name} » à ce qui joue en fond`);
  trace(visitor, 'mix', { name: playlist.name });
  step();
  return json({ ok: true, name: playlist.name });
}

/** Takes a playlist out of those that play in the background: the others go on. The last one is stopped. */
function takeOut(request, visitor, id) {
  const playing = inBackground();
  if (playing.length === 1 && playing[0].id === id) return launchOrStop(request, visitor, null);
  const refused = launchRefusal(request, visitor, id);
  if (refused) return refused;

  const playlist = unmix(id);
  if (!playlist) return fail(409, 'no_playlist', 'Cette playlist ne joue pas en fond.');
  giveBackLinedUp(id);
  act(visitor.id, 'did', 'pause');
  log(visitor, `a retiré la playlist « ${playlist.name} » du mélange`);
  trace(visitor, 'unmix', { name: playlist.name });
  step();
  return json({ ok: true, name: playlist.name });
}

/** Takes a playlist away: for those who hold a code, and the admin, only. */
function dropPlaylist(request, cfg, visitor, id) {
  if (!visitor.admin && !vipOf(request, cfg, visitor.id).vip) {
    return fail(403, 'vip_only', 'Supprimer une playlist est réservé à ceux qui ont un code.');
  }
  if (typeof id !== 'string') return fail(400, 'bad_request', 'Requête invalide.');
  markPresent(visitor.id);

  const playlist = forget(id);
  if (!playlist) return unknownPlaylist();
  giveBackLinedUp(id);
  act(visitor.id, 'did', 'remove');
  log(visitor, `a supprimé la playlist « ${playlist.name} »`);
  trace(visitor, 'drop', { name: playlist.name });
  return json({ ok: true, name: playlist.name });
}

/** A vote to send someone present to jail. */
function jailVote(visitor, key) {
  if (typeof key !== 'string' || !key) return fail(400, 'bad_request', 'Vote invalide.');
  if (!visitor.id || rateLimit(`jail:${visitor.id}`, 20, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de votes en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  const { outcome, id, tally } = voteToJail(visitor.id, key);
  if (outcome === 'unknown') return fail(404, 'unknown_person', "Cette personne n'est plus sur la page.");
  if (outcome === 'self') return fail(400, 'bad_request', 'Pas de vote contre soi-même.');
  if (outcome === 'admin') return fail(403, 'untouchable', 'On n’envoie pas l’admin en prison.');
  if (outcome === 'jailed') return fail(409, 'already_jailed', 'Cette personne est déjà en prison.');

  const name = nameOf(id);
  act(visitor.id, 'did', 'jail');
  log(visitor, `a voté pour envoyer ${name} en prison (${tally.votes}/${tally.needed})`);
  trace(visitor, 'jail', { target: name });
  if (outcome === 'sent') {
    // Everyone sees, and hears, them taken away.
    act(id, 'did', 'jailed');
    note(id, `part en prison pour ${JAIL_MS / 60_000} min`);
    traceOther(id, 'jailed', { by: 'vote' });
  }
  return json({ jailed: outcome === 'sent', name, vote: tally });
}

/**
 * A sound of the soundboard, for everyone to hear: anyone present may, once
 * their own wait and the room's are over. The answer says how long to wait
 * before the next one.
 */
function soundOff(request, cfg, visitor, sound) {
  if (typeof sound !== 'string' || !isBoardSound(sound)) return fail(400, 'bad_request', 'Son inconnu.');
  if (!visitor.id || rateLimit(`sound:${visitor.id}`, 10, 10_000)) {
    return fail(429, 'rate_limited', 'Doucement sur la boîte à sons.');
  }
  markPresent(visitor.id);

  const { outcome, wait } = playSound(visitor.id, sound, { vip: visitor.admin || vipOf(request, cfg, visitor.id).vip });
  if (outcome === 'unknown') return fail(400, 'bad_request', 'Son inconnu.');
  if (outcome === 'wait' && wait.why === 'room') {
    return fail(429, 'room_busy', `Assez de bruit pour l’instant : prochain son possible dans ${wait.seconds} s.`, {
      retryAfter: wait.seconds,
      wait,
    });
  }
  if (outcome === 'wait') {
    return fail(429, 'sound_cooldown', `Doucement : prochain son possible dans ${wait.seconds} s.`, {
      retryAfter: wait.seconds,
      wait,
    });
  }
  countFor(visitor.person, 'sounds');
  return json({ ok: true, wait });
}

/**
 * Takes the whole room to a place of the scenery, from the map: every page
 * draws it at once, and the next tracks go on from there. Anyone may, but
 * then nobody may for a while, so that the room is not sent back and forth;
 * the admin does not wait, and their trip makes the others wait all the same.
 */
function travel(request, visitor, name) {
  const index = typeof name === 'string' ? placeIndex(name) : -1;
  if (index < 0) return fail(404, 'unknown_place', 'Ce lieu n’est pas sur la carte.');
  const wait = visitor.admin ? 0 : tripWait();
  if (wait) {
    const left = wait < 60 ? `${wait} s` : `${Math.floor(wait / 60)} min${wait % 60 ? ` ${wait % 60} s` : ''}`;
    return fail(429, 'cooldown', `On vient de voyager : prochain départ dans ${left}.`, { retryAfter: wait });
  }
  if (overLimit(request, visitor, 'travel', 20)) {
    return fail(429, 'rate_limited', 'Beaucoup de voyages en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  // The track that ended a moment ago has moved the room on already.
  step();
  if (!goTo(index, PLACES.length)) return fail(409, 'already_there', 'Tout le monde y est déjà.');
  act(visitor.id, 'did', 'travel');
  log(visitor, `a emmené tout le monde ${PLACES[index][1]}`);
  trace(visitor, 'travel', { place: PLACES[index][0], where: PLACES[index][1] });
  return json({ ok: true, ...tripSeen() });
}

// What a message may weigh before it is even read: far more than 200 characters of any script.
const CHAT_SENT_MAX = 2000;

/**
 * A message in the chat, for everyone to read. Anyone present may, once their
 * avatar has a name: the others must know who speaks. The page sends its
 * avatar along, so that a name chosen a moment ago counts at once.
 */
function writeMessage(request, cfg, visitor, text) {
  if (typeof text !== 'string' || text.length > CHAT_SENT_MAX) return fail(400, 'bad_request', 'Message invalide.');
  // A few lines in a row, then a breath. The admin does not wait.
  if (!visitor.id || (!visitor.admin && rateLimit(`chat:${visitor.id}`, 5, 10_000))) {
    return fail(429, 'rate_limited', 'Doucement sur le chat : attends quelques secondes.');
  }
  if (overLimit(request, visitor, 'chat', 120)) {
    return fail(429, 'rate_limited', 'Beaucoup de messages en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);
  const vip = visitor.admin || vipOf(request, cfg, visitor.id).vip;
  const won = wonBy(request, settleOwner(visitor.id, visitor.person));
  wear(visitor.id, sentAvatar(request, { vip, admin: visitor.admin, host: visitor.host, won }), vip, visitor.admin);

  const { outcome, message } = postMessage(visitor.id, text, { admin: visitor.admin });
  if (outcome === 'noname') return fail(400, 'no_name', 'Choisis d’abord un pseudo pour écrire dans le chat.');
  if (outcome === 'empty') return fail(400, 'empty_message', 'Ton message est vide.');
  if (outcome === 'long') return fail(400, 'too_long', `Message trop long : ${CHAT_MAX} caractères au plus.`);
  if (outcome !== 'posted') return fail(400, 'bad_request', 'Message invalide.');
  // Counted, never kept: what was written stays in the chat only.
  countFor(visitor.person, 'messages');
  return json({ ok: true, id: message.id });
}

/** Takes a message out of the chat, for everyone: the admin only. The journal says whose it was. */
function unwrite(visitor, id) {
  if (!visitor.admin) return fail(403, 'admin_only', 'Effacer un message est réservé à l’admin.');
  if (!Number.isSafeInteger(id)) return fail(400, 'bad_request', 'Requête invalide.');
  if (rateLimit(`admin:${visitor.id}`, 300, WINDOW_MS)) {
    return fail(429, 'rate_limited', 'Doucement, chef : réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  const message = eraseMessage(id);
  if (!message) return fail(404, 'unknown_message', 'Ce message n’est plus là.');
  log(visitor, `a effacé un message de ${nameOf(message.by, message.avatar)}`);
  trace(visitor, 'erase', { target: nameOf(message.by, message.avatar) });
  return json({ ok: true });
}

/** A reaction, a dance move, a few words or a gift: this browser's avatar does it for all to see. */
function showOff(visitor, kind, value, to) {
  if (!visitor.id || rateLimit(`act:${visitor.id}`, 8, 10_000)) {
    return fail(429, 'rate_limited', 'Doucement, laisse ton avatar souffler.');
  }
  markPresent(visitor.id);
  const stuck = kind === 'move' ? stuckFor(visitor.id) : null;
  if (stuck) return fail(409, 'stuck', stuck.why, { stuck: stuck.left });
  if (!act(visitor.id, kind, value, { to })) return fail(400, 'bad_request', 'Action inconnue.');
  if (kind === 'gift') countGift({ visitorId: visitor.id, personId: visitor.person, admin: visitor.admin });
  countFor(visitor.person, 'reactions');
  return json({ ok: true });
}

/**
 * A high five: offered to someone present, or, when `taking`, taken from
 * someone who offers one to this browser. The answer says whether the two
 * clapped, and the name of the other.
 */
function highFive(visitor, key, taking) {
  if (typeof key !== 'string' || !key) return fail(400, 'bad_request', 'Tope-là invalide.');
  if (!visitor.id || rateLimit(`five:${visitor.id}`, 12, 60_000)) {
    return fail(429, 'rate_limited', 'Doucement sur les tope-là : réessaie dans une minute.');
  }
  markPresent(visitor.id);

  const done = taking ? takeFive(visitor.id, key) : offerFive(visitor.id, key);
  if (done.outcome === 'unknown') return fail(404, 'unknown_person', "Cette personne n'est plus sur la page.");
  const name = nameOf(done.id);
  if (done.outcome === 'self') return fail(400, 'bad_request', 'Pas de tope-là avec toi-même.');
  if (done.outcome === 'jailed') return fail(409, 'jailed_person', 'En prison, pas de tope-là.');
  if (done.outcome === 'lapsed') return fail(409, 'five_lapsed', 'Trop tard : ce tope-là est retombé.');
  if (done.outcome === 'busy') {
    const words = done.to === done.id ? `Ton tope-là attend encore ${name}.` : `Un tope-là à la fois : le tien pour ${nameOf(done.to)} attend encore.`;
    return fail(409, 'five_open', words);
  }
  if (done.outcome === 'wait') {
    return fail(429, 'five_rest', `Laisse souffler ${name} : prochain tope-là possible dans ${done.wait} s.`, { retryAfter: done.wait });
  }
  countFor(visitor.person, 'reactions');
  return json({ ok: true, clapped: done.outcome === 'clapped', name, seconds: FIVE_MS / 1000 });
}

function voteSkip(request, visitor, /** @type {string} */ uri) {
  if (!visitor.id || rateLimit(`skip:${clientIp(request)}`, 60, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de votes en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  step();
  const playing = onAir();
  if (playing?.uri !== uri) return fail(409, 'track_changed', "Ce titre n'est plus en cours de lecture.");

  // Never null: `uri` is not empty.
  const tally = /** @type {NonNullable<ReturnType<typeof voteToSkip>>} */ (voteToSkip(uri, visitor.id));
  act(visitor.id, 'did', 'skip');
  log(visitor, `a voté pour passer « ${playing.track.name} » (${tally.votes}/${tally.needed})`);
  trace(visitor, 'skip', aboutTrack(playing.track));
  countFor(visitor.person, 'skips');
  if (tally.votes < tally.needed) return json({ skipped: false, present: presentCount(), skip: tally });

  closeVote();
  takeOff();
  note(null, `« ${playing.track.name} » a été passé`);
  step();
  return json({ skipped: true, present: presentCount(), skip: null });
}

// --- The admin -----------------------------------------------------------------
// What only the admin may do. POST has checked, from the cookie, that the
// visitor is the admin before any of these runs.

/** Skips the track that is playing at once, without a vote. `uri` is the one the admin saw playing. */
function passNow(visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');
  step();
  const playing = onAir();
  // Not the track that followed, should it have started in the meantime.
  if (playing?.uri !== uri) return fail(409, 'track_changed', "Ce titre n'est plus en cours de lecture.");
  closeVote();
  takeOff();
  act(visitor.id, 'did', 'pass');
  log(visitor, `a passé « ${playing.track.name} »`);
  trace(visitor, 'pass', aboutTrack(playing.track));
  step();
  return json({ skipped: true, name: playing.track.name });
}

/** Moves any waiting track to the head of the queue, whoever asked for it. */
function bumpTrack(visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');
  const avatar = personOf(visitor.id, visitor.id).avatar;
  const moved = promote(uri, { by: visitor.id, avatar });
  if (!moved) return fail(409, 'not_queued', "Ce titre n'est plus dans la file d'attente.");
  act(visitor.id, 'did', 'bump');
  const whose = moved.by && moved.by !== visitor.id ? `, demandé par ${nameOf(moved.by, moved.avatar)}` : '';
  log(visitor, `a remonté « ${moved.track.name} » en tête de la file${whose}`);
  trace(visitor, 'bump', aboutTrack(moved.track));
  step();
  return json({ ok: true, name: moved.track.name });
}

/** Takes every request out of the queue. What the playlist in the background lines up stays. */
function clearQueue(visitor, really) {
  if (really !== true) return fail(400, 'bad_request', 'Requête invalide.');
  const gone = withdrawRequests();
  if (!gone.length) return fail(409, 'queue_empty', 'La file est déjà vide.');
  act(visitor.id, 'did', 'clear');
  log(visitor, `a vidé la file (${gone.length} ${gone.length > 1 ? 'titres' : 'titre'})`);
  trace(visitor, 'clear', { count: gone.length });
  step();
  return json({ ok: true, count: gone.length });
}

/** Sends someone present to jail at once, without a vote. */
function arrest(visitor, key) {
  if (typeof key !== 'string' || !key) return fail(400, 'bad_request', 'Requête invalide.');
  const { outcome, id } = sendToJail(visitor.id, key);
  if (outcome === 'unknown') return fail(404, 'unknown_person', "Cette personne n'est plus sur la page.");
  if (outcome === 'self') return fail(400, 'bad_request', 'Pas de prison pour soi-même.');
  if (outcome === 'admin') return fail(403, 'untouchable', 'On n’envoie pas l’admin en prison.');
  if (outcome === 'jailed') return fail(409, 'already_jailed', 'Cette personne est déjà en prison.');
  const name = nameOf(id);
  act(visitor.id, 'did', 'jail');
  // Everyone sees, and hears, them taken away.
  act(id, 'did', 'jailed');
  log(visitor, `a envoyé ${name} en prison pour ${JAIL_MS / 60_000} min`);
  trace(visitor, 'jail', { target: name });
  traceOther(id, 'jailed', { by: 'admin' });
  return json({ jailed: true, name });
}

/** Lets someone out of jail before their time. */
function release(visitor, key) {
  if (typeof key !== 'string' || !key) return fail(400, 'bad_request', 'Requête invalide.');
  const { outcome, id } = setFree(key);
  if (outcome === 'unknown') return fail(404, 'unknown_person', "Cette personne n'est plus sur la page.");
  if (outcome === 'free') return fail(409, 'not_jailed', "Cette personne n'est pas en prison.");
  const name = nameOf(id);
  act(id, 'did', 'freed');
  log(visitor, `a libéré ${name}`);
  trace(visitor, 'release', { target: name });
  return json({ freed: true, name });
}

const ADMIN_ACTIONS = { pass: passNow, bump: bumpTrack, clear: clearQueue, arrest, release };
