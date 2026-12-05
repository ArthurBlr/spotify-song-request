// GET  /api/queue                     -> { playing, progress, requester, next, later, stuck, cooldown, present,
//                                         people, can, skip, pause, volume, journal, jailed, vip, turn, now }
//   `next` is the queue of the page, in the order it will play: each track carries who asked
//   for it, and `locked` once Spotify has it. `later` is what Spotify plays after that, on its
//   own; `stuck` says why Spotify does not take the next request, when it refuses it.
//   `requester` is who asked for the track that is playing. `can` lists what an avatar may be
//   made to do, and the sounds of the mixing desk for a browser that holds a code. `journal` is who did what, the latest first. `jailed` is the seconds this
//   browser still has to spend in jail. `turn` counts the tracks that have started: the page changes
//   its scenery each time it goes up.
// POST /api/queue { add: <uri> }      -> queues a track, or moves it to the head when it already waits
// POST /api/queue { remove: <uri> }   -> takes a waiting track out of the queue
// POST /api/queue { skip: <uri> }     -> this browser's vote to skip the track that is playing
// POST /api/queue { pause: true }     -> pauses the music; false starts it again
// POST /api/queue { volume: "down" }  -> one step down; "up" for one step up, never past the ceiling
// POST /api/queue { jail: <key> }     -> this browser's vote to send someone present to jail
// POST /api/queue { sound: "airhorn" } -> a sound of the mixing desk, for everyone to hear: code holders only
// POST /api/queue { react: "🔥" }     -> this browser's avatar does it, for everyone to see. Also
//                                        { move: "spin" }, { say: "Encore !" }, and
//                                        { gift: "👏", to: <key> } for someone else present.
//
// Everything is handled here rather than in routes of their own because it
// all shares memory: the queue of the page, the people present and what their
// avatars do, what was last read from the player. On Vercel every file under
// api/ is a separate function with its own memory.

import { getConfig, missingSettings } from '../lib/config.js';
import {
  checkAccess,
  cooldownCookie,
  cooldownRemaining,
  identify,
  rateLimit,
  vipOf,
  VOLUME_WAIT,
  volumeCookie,
  volumeWait,
} from '../lib/guard.js';
import { clientIp, fail, json } from '../lib/http.js';
import { enqueue, follow, giveBack, hasWaiting, onAirFor, queued, sentUri, takeNext, turns, withdraw } from '../lib/lineup.js';
import {
  act,
  cleanAvatar,
  closeVote,
  GIFTS,
  JAIL_MS,
  jailedFor,
  journalOf,
  markPresent,
  MOVES,
  note,
  personOf,
  presentCount,
  presentPeople,
  REACTIONS,
  reopenVote,
  SAYINGS,
  skipTally,
  SOUNDBOARD,
  voteToJail,
  voteToSkip,
  wear,
} from '../lib/room.js';
import {
  addToQueue,
  describeFailure,
  getPlayback,
  getQueue,
  getTrack,
  getVolume,
  setPaused,
  setVolume,
  skipToNext,
  spotifyFailure,
  TRACK_URI,
} from '../lib/spotify.js';
import { nextVolume } from '../lib/volume.js';

// Every open page polls this; a short cache keeps Spotify from being asked each time.
const CACHE_MS = 4000;
const SHOWN = 10;
const JOURNAL_SHOWN = 20;
// Spotify takes a moment to report a volume that has just changed: until then,
// the value that was last set or read on purpose is the one shown.
const VOLUME_SETTLE_MS = 5000;
// Spotify gets the next request when the track that is playing has no more than
// this left: until then, it can still be taken out or moved.
const LEAD_MS = 30_000;
// After Spotify refused the next request, it is not asked again before this.
const FEED_RETRY_MS = 10_000;
let cached = null;
let trusted = null;
// Why Spotify refused the next request, until it takes one: { key, code, message, at }.
let stuck = null;

/**
 * What is playing and how far into it the player is, what Spotify plays
 * next on its own, and the volume (null when visitors cannot set it).
 */
async function playerState(cfg) {
  if (cached?.key !== cfg.refreshToken || Date.now() - cached.at > CACHE_MS || trackOver(cached)) {
    const [queue, playback] = await Promise.all([
      getQueue(),
      // Progress and volume are niceties: when they cannot be read, the page still does its job.
      getPlayback().catch(() => null),
    ]);
    cached = { key: cfg.refreshToken, at: Date.now(), ...queue, playback };
  }
  const settling = trusted?.key === cfg.refreshToken && Date.now() < trusted.until;
  const volume = cfg.volumeMax ? (cached.playback?.volume ?? null) : null;
  return {
    playing: cached.playing,
    progress: progressOf(cached),
    next: cached.next,
    volume: settling ? trusted.percent : volume,
  };
}

/**
 * Reads the player, keeps the queue of the page in step with it, and hands
 * Spotify the next request when the track that is playing is about to end.
 */
async function current(cfg) {
  const state = await playerState(cfg);
  follow(
    state.playing?.uri ?? null,
    state.next.map((track) => track.uri),
    cached.at,
  );
  if (dueToFeed()) await feed();
  return state;
}

/** Whether Spotify should get the next request now: the track that is playing ends soon. */
function dueToFeed(now = Date.now()) {
  if (!cached?.playing) return false;
  const progress = progressOf(cached, now);
  // Unknown: better early than late.
  if (!progress || !cached.playing.durationMs) return true;
  return cached.playing.durationMs - progress.ms <= LEAD_MS;
}

/**
 * Hands Spotify the next request, when one waits and Spotify has none that
 * has not started. Nothing when nothing is playing: Spotify only takes a
 * track while it plays. A refusal is kept to be shown, and not thrown.
 */
async function feed({ force = false } = {}) {
  if (!cached?.playing) return;
  const { key } = cached;
  if (!force && stuck?.key === key && Date.now() - stuck.at < FEED_RETRY_MS) return;
  const request = takeNext();
  if (!request) return;
  try {
    await addToQueue(request.uri);
    stuck = null;
  } catch (err) {
    giveBack(request);
    const { code, message } = describeFailure(err);
    if (stuck?.code !== code) console.error(`Spotify refuses the next track (${code}): ${err.message}`);
    stuck = { key, code, message, at: Date.now() };
  }
}

/**
 * Keeps the queue moving while no page is on screen: `npm start` calls it
 * every few seconds. It only asks Spotify when a request waits.
 */
export async function tick() {
  const cfg = getConfig();
  if (!hasWaiting() || missingSettings(cfg).length) return;
  try {
    await current(cfg);
  } catch {
    // Nothing playing, or Spotify out of reach: the next tick tries again.
  }
}

/**
 * How far into the track the player is right now: { ms, paused }. Null when
 * it is not known, or was read for another track than the one shown.
 */
function progressOf({ playing, playback, at }, now = Date.now()) {
  if (!playing || playback?.progressMs == null || playback.uri !== playing.uri) return null;
  const ms = playback.progressMs + (playback.paused ? 0 : now - at);
  return { ms: playing.durationMs ? Math.min(ms, playing.durationMs) : ms, paused: playback.paused };
}

/** The track that was playing should have ended by now: the cache is out of date. */
function trackOver(state, now = Date.now()) {
  const progress = progressOf(state, now);
  return Boolean(progress && !progress.paused && state.playing.durationMs && progress.ms >= state.playing.durationMs && now - state.at > 1000);
}

function trustVolume(cfg, percent) {
  trusted = { key: cfg.refreshToken, percent, until: Date.now() + VOLUME_SETTLE_MS };
}

/** The volume as the page gets it; `wait` is the seconds before this browser may move it. */
function volumeInfo(percent, wait, cfg) {
  return percent === null ? null : { percent, min: cfg.volumeMin, max: cfg.volumeMax, wait };
}

/**
 * The avatar a browser sends along with every poll, in a header. It is kept
 * in the browser: the server only passes it on, so it survives a restart.
 */
function sentAvatar(request, vip) {
  const sent = request.headers.get('x-avatar');
  if (!sent || sent.length > 600) return null;
  try {
    return cleanAvatar(JSON.parse(decodeURIComponent(sent)), vip);
  } catch {
    return null;
  }
}

/** Hands a visitor the cookies they are due, whatever the answer is. */
function withCookie(response, ...cookies) {
  for (const cookie of cookies) {
    if (cookie) response.headers.append('set-cookie', cookie);
  }
  return response;
}

/** Writes down in the journal what a visitor did: `text` follows their name. */
function log(visitor, text) {
  if (visitor.id) note(visitor.id, text);
  else note(null, `Quelqu’un ${text}`);
}

/** The name of someone for the journal. */
function nameOf(id, avatar) {
  return personOf(id, null, avatar).name || 'un anonyme';
}

function minutes(seconds) {
  return `${Math.ceil(seconds / 60)} min`;
}

export async function GET(request) {
  const cfg = getConfig();
  const denied = checkAccess(request, cfg);
  if (denied) return denied;

  const visitor = identify(request, cfg);
  const { vip, cookie: vipCookie } = vipOf(request, cfg, visitor.id);
  // A page that is not on screen still asks now and then, so that the queue
  // moves on: it does not count as someone present.
  if (request.headers.get('x-away') !== '1') {
    markPresent(visitor.id);
    wear(visitor.id, sentAvatar(request, vip), vip);
  }
  try {
    const { playing, progress, next, volume } = await current(cfg);
    const onAir = onAirFor(playing?.uri);
    const requesterOf = (request) => (request?.by ? personOf(request.by, visitor.id, request.avatar) : null);
    // Spotify lists the request it already has: it is shown with the others.
    const handed = sentUri();
    const listed = handed ? next.findIndex((track) => track.uri === handed) : -1;
    const later = next.filter((_, i) => i !== listed);
    return withCookie(
      json({
        playing,
        progress,
        requester: requesterOf(onAir),
        next: queued().map((request) => ({ ...request.track, requester: requesterOf(request), locked: request.locked })),
        later: later.slice(0, SHOWN),
        stuck: stuck?.key === cfg.refreshToken && (hasWaiting() || handed) ? stuck.message : null,
        cooldown: cooldownRemaining(request, cfg),
        present: presentCount(),
        people: presentPeople(visitor.id),
        can: { react: REACTIONS, move: MOVES, say: SAYINGS, give: GIFTS, sound: vip ? SOUNDBOARD : [] },
        skip: skipTally(playing?.uri, visitor.id),
        pause: playing ? { paused: Boolean(progress?.paused ?? cached.playback?.paused) } : null,
        volume: volumeInfo(volume, volumeWait(request, cfg), cfg),
        journal: journalOf(visitor.id).slice(0, JOURNAL_SHOWN),
        jailed: visitor.id ? jailedFor(visitor.id) : 0,
        vip,
        turn: turns(),
        // The clock the avatars walk to, for them to be at the same spot on every screen.
        now: Date.now(),
      }),
      visitor.cookie,
      vipCookie,
    );
  } catch (err) {
    return withCookie(spotifyFailure(err), visitor.cookie, vipCookie);
  }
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
  const send = (response) => withCookie(response, visitor.cookie);

  // In jail: they see the page, and do nothing on it.
  const jailed = visitor.id ? jailedFor(visitor.id) : 0;
  if (jailed) {
    return send(fail(403, 'jailed', `Tu es en prison : encore ${minutes(jailed)} sans rien toucher.`, { jailed }));
  }

  if (body?.add !== undefined) return send(await addTrack(request, cfg, visitor, body.add));
  if (body?.remove !== undefined) return send(removeTrack(request, visitor, body.remove));
  if (body?.pause !== undefined) return send(await pauseOrPlay(request, cfg, visitor, body.pause));
  if (body?.jail !== undefined) return send(jailVote(visitor, body.jail));
  if (body?.volume !== undefined) {
    if (body.volume !== 'down' && body.volume !== 'up') return send(fail(400, 'bad_request', 'Réglage invalide.'));
    return send(await changeVolume(request, cfg, visitor, body.volume));
  }
  if (body?.sound !== undefined) return send(soundOff(request, cfg, visitor, body.sound));
  for (const [field, kind] of [['react', 'emoji'], ['move', 'move'], ['say', 'say'], ['gift', 'gift']]) {
    if (body?.[field] !== undefined) return send(showOff(visitor, kind, body[field], body.to));
  }
  const uri = typeof body?.skip === 'string' ? body.skip : '';
  if (!uri) return send(fail(400, 'bad_request', 'Vote invalide.'));
  return send(await voteSkip(request, cfg, visitor, uri));
}

/** Queues a track, or moves it to the head of the queue when it already waits there. */
async function addTrack(request, cfg, visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');

  const cooldown = cooldownRemaining(request, cfg);
  if (cooldown) {
    return fail(429, 'cooldown', `Doucement : prochaine demande possible dans ${cooldown} s.`, {
      retryAfter: cooldown,
    });
  }
  const wait = rateLimit(`request:${clientIp(request)}`, 30, 10 * 60_000);
  if (wait) {
    return fail(429, 'rate_limited', 'Beaucoup de demandes en ce moment, réessaie dans quelques minutes.', {
      retryAfter: wait,
    });
  }
  markPresent(visitor.id);

  try {
    // Best effort: when the player cannot be read, the track is queued all the same.
    const playing = (await current(cfg).catch(() => null))?.playing ?? null;
    const known = queued().find((one) => one.uri === uri)?.track ?? (playing?.uri === uri ? playing : null);
    const track = known ?? (await getTrack(uri));
    if (!track) return fail(404, 'unknown_track', 'Spotify ne connaît pas ce titre.');

    const avatar = visitor.id ? personOf(visitor.id, visitor.id).avatar : null;
    const outcome = enqueue({ uri, track, by: visitor.id, avatar }, playing?.uri ?? null);
    if (outcome === 'playing') return fail(409, 'already_queued', 'Ce titre est déjà en cours de lecture.');
    if (outcome === 'next') return fail(409, 'already_queued', 'Ce titre passe juste après celui-ci.');
    if (outcome === 'full') return fail(409, 'queue_full', "La file d'attente est pleine : attends qu'elle avance un peu.");

    // The track that is playing is about to end: Spotify gets this one at once.
    if (dueToFeed()) await feed({ force: true });
    const moved = outcome === 'moved';
    act(visitor.id, 'did', moved ? 'bump' : 'add');
    log(visitor, moved ? `a remonté « ${track.name} » en tête de la file` : `a ajouté « ${track.name} »`);
    const response = json({ ok: true, moved, cooldown: cfg.cooldownSeconds });
    if (cfg.cooldownSeconds) response.headers.append('set-cookie', cooldownCookie(request, cfg));
    return response;
  } catch (err) {
    return spotifyFailure(err);
  }
}

/** Takes a track out of the queue of the page. Anyone may: the journal says who did. */
function removeTrack(request, visitor, uri) {
  if (typeof uri !== 'string' || !TRACK_URI.test(uri)) return fail(400, 'bad_request', 'Titre invalide.');
  if (rateLimit(`remove:${clientIp(request)}`, 30, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de titres retirés en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  const removed = withdraw(uri);
  if (removed === 'sent') {
    return fail(
      409,
      'locked',
      'Ce titre est déjà parti chez Spotify : il ne peut plus être retiré. Vote pour le passer quand il arrivera.',
    );
  }
  if (!removed) return fail(409, 'not_queued', "Ce titre n'est plus dans la file d'attente.");
  act(visitor.id, 'did', 'remove');
  const whose = removed.by && removed.by !== visitor.id ? `, demandé par ${nameOf(removed.by, removed.avatar)}` : '';
  log(visitor, `a retiré « ${removed.track.name} »${whose}`);
  return json({ ok: true });
}

/** Pauses the music, or starts it again: anyone may, at once. */
async function pauseOrPlay(request, cfg, visitor, paused) {
  if (typeof paused !== 'boolean') return fail(400, 'bad_request', 'Requête invalide.');
  if (rateLimit(`pause:${clientIp(request)}`, 30, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de pauses en ce moment, réessaie dans quelques minutes.');
  }

  try {
    // Read afresh: the page may be a few seconds late.
    const player = await getPlayback();
    if (!player.uri) {
      return fail(409, 'no_active_device', "Rien n'est en lecture sur Spotify pour l'instant.");
    }
    if (player.paused === paused) return json({ paused, changed: false });

    await setPaused(paused);
    // Spotify takes a moment to report it: the page shows it at once.
    if (cached?.key === cfg.refreshToken) {
      cached.playback = { ...player, paused };
      cached.at = Date.now();
    }
    markPresent(visitor.id);
    act(visitor.id, 'did', paused ? 'pause' : 'play');
    log(visitor, paused ? 'a mis la musique en pause' : 'a relancé la musique');
    return json({ paused, changed: true });
  } catch (err) {
    return spotifyFailure(err);
  }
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
  if (outcome === 'jailed') return fail(409, 'already_jailed', 'Cette personne est déjà en prison.');

  const name = nameOf(id);
  act(visitor.id, 'did', 'jail');
  log(visitor, `a voté pour envoyer ${name} en prison (${tally.votes}/${tally.needed})`);
  if (outcome === 'sent') {
    // Everyone sees, and hears, them taken away.
    act(id, 'did', 'jailed');
    note(id, `part en prison pour ${JAIL_MS / 60_000} min`);
  }
  return json({ jailed: outcome === 'sent', name, vote: tally });
}

/** A sound of the mixing desk, for everyone to hear: for those who hold a code only. */
function soundOff(request, cfg, visitor, sound) {
  if (!vipOf(request, cfg, visitor.id).vip) return fail(403, 'vip_only', 'La table de mixage est réservée.');
  if (rateLimit(`sound:${visitor.id}`, 10, 10_000)) return fail(429, 'rate_limited', 'Doucement sur la table de mixage.');
  markPresent(visitor.id);
  if (!act(visitor.id, 'sound', sound)) return fail(400, 'bad_request', 'Son inconnu.');
  return json({ ok: true });
}

/** A reaction, a dance move, a few words or a gift: this browser's avatar does it for all to see. */
function showOff(visitor, kind, value, to) {
  if (!visitor.id || rateLimit(`act:${visitor.id}`, 8, 10_000)) {
    return fail(429, 'rate_limited', 'Doucement, laisse ton avatar souffler.');
  }
  markPresent(visitor.id);
  if (!act(visitor.id, kind, value, { to })) return fail(400, 'bad_request', 'Action inconnue.');
  return json({ ok: true });
}

async function voteSkip(request, cfg, visitor, uri) {
  if (!visitor.id || rateLimit(`skip:${clientIp(request)}`, 60, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de votes en ce moment, réessaie dans quelques minutes.');
  }
  markPresent(visitor.id);

  try {
    const { playing } = await current(cfg);
    if (playing?.uri !== uri) {
      return fail(409, 'track_changed', "Ce titre n'est plus en cours de lecture.");
    }

    // No tally: the track has just been skipped, this vote arrived a moment late.
    const tally = voteToSkip(uri, visitor.id);
    if (tally) {
      act(visitor.id, 'did', 'skip');
      log(visitor, `a voté pour passer « ${playing.name} » (${tally.votes}/${tally.needed})`);
    }
    if (tally && tally.votes < tally.needed) {
      return json({ skipped: false, present: presentCount(), skip: tally });
    }
    if (tally) {
      closeVote(uri);
      try {
        // The cache can be a few seconds late: never skip the track that came after.
        const fresh = await getQueue();
        if (fresh.playing?.uri === uri) {
          // The next request first: otherwise Spotify would go on with its own queue.
          await feed({ force: true });
          await skipToNext();
        }
      } catch (err) {
        reopenVote();
        throw err;
      }
      note(null, `« ${playing.name} » a été passé`);
      cached = null;
    }
    return json({ skipped: true, present: presentCount(), skip: null });
  } catch (err) {
    return spotifyFailure(err);
  }
}

async function changeVolume(request, cfg, visitor, direction) {
  if (!cfg.volumeMax) return fail(403, 'volume_off', 'Le volume ne se règle pas depuis cette page.');

  const wait = volumeWait(request, cfg);
  if (wait) {
    return fail(429, 'volume_wait', `Doucement : prochain réglage du volume possible dans ${wait} s.`, {
      retryAfter: wait,
    });
  }
  if (rateLimit(`volume:${clientIp(request)}`, 60, 10 * 60_000)) {
    return fail(429, 'rate_limited', 'Beaucoup de réglages du volume en ce moment, réessaie dans quelques minutes.');
  }

  try {
    // Read afresh: the owner may have just moved it, and the limits are judged on the real value.
    const level = await getVolume();
    if (level === null) {
      return fail(
        409,
        'volume_unavailable',
        "Le volume ne peut pas être réglé : rien n'est en lecture, ou l'appareil ne le permet pas.",
      );
    }
    const target = nextVolume(level, direction, cfg);
    if (target === null) {
      trustVolume(cfg, level);
      const message =
        direction === 'up'
          ? `Le volume ne monte pas au-dessus de ${cfg.volumeMax} % depuis cette page.`
          : `Le volume ne descend pas en dessous de ${cfg.volumeMin} % depuis cette page.`;
      return fail(409, 'volume_limit', message, { volume: volumeInfo(level, 0, cfg) });
    }
    await setVolume(target);
    trustVolume(cfg, target);
    // Their avatar shows it, when they have one.
    act(visitor.id, 'did', direction === 'down' ? 'quieter' : 'louder');
    log(visitor, `a ${direction === 'down' ? 'baissé' : 'monté'} le volume à ${target} %`);
    return json({ volume: volumeInfo(target, VOLUME_WAIT, cfg) }, 200, {
      'set-cookie': volumeCookie(request, cfg),
    });
  } catch (err) {
    return spotifyFailure(err);
  }
}
