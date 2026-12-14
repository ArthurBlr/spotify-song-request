import {
  actAsMe,
  avatarHeader,
  hasName,
  lookKey,
  myPortrait,
  nameMe,
  plainName,
  portrait,
  renderCrowd,
  setUpAvatars,
  speakAs,
  syncClock,
} from './avatars.js';
import { isPlaylistLink, personalCode } from './links.js';
import { followLyrics, lyricLine, lyricMoved, lyricsPanel, setUpLyrics } from './lyrics.js';
import { openMap, renderMap, setUpMap } from './map.js';
import { listening, setUpPlayer, toggleListening, tune, setVolume } from './player.js';
import { announce, setMusic, setUpScenery, travel } from './scenery.js';
import { followPass, setUpSecret } from './secret.js';
import { BOARD, setBoard, setUpSounds } from './sounds.js';
import { eggSpots } from './eggs.js';
import { setUpSpots, SPOTS } from './spots.js';

const $ = (id) => document.getElementById(id);

const views = { setup: $('view-setup'), code: $('view-code'), main: $('view-main') };
const POLL_MS = 15_000;
// While reactions fly, the page looks more often, so that they arrive in time.
const LIVELY_POLL_MS = 3_000;
const LIVELY_FOR_MS = 30_000;
// Off screen, the page asks less often, unless it plays the music: it then has to follow it.
const AWAY_POLL_MS = 60_000;
// While the sound of the first track is on its way, the page looks again at once.
const LOADING_POLL_MS = 1_000;
// A stream from the server that failed is tried again after this long, then
// twice as long each time, up to a minute.
const STREAM_RETRY_MS = 5_000;
const STREAM_RETRY_MAX_MS = 60_000;

// localStorage can be unavailable (private mode, blocked site data).
const storage = {
  get(key) {
    try {
      return localStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // The code then only lasts for this page view.
    }
  },
};

let accessCode = storage.get('sr_code');
// The code for the reserved avatar choices, when this browser was given one. It
// is shown to the server until the server has answered with a cookie that
// stands for it.
let vipCode = storage.get('sr_vip');
let vipKnown = false;
// The same for the admin code: shown until the server answers with its own cookie.
let adminCode = storage.get('sr_admin');
let adminKnown = false;
// The admin may look at the page as everyone sees it: nothing of theirs is drawn
// (the card, the buttons on the queue and the chat, the first names), and their
// clicks go the way of everyone's, until they switch back. Kept by this browser.
const VIEW_KEY = 'sr_view';
let classicView = storage.get(VIEW_KEY) === 'classic';
/** Whether the page shows the admin's controls: the server knows them, and they did not put them away. */
const asAdmin = () => adminKnown && !classicView;
// And for the code of a personal link (/?k=…): shown until the server has said
// whether it counts. The server then knows this browser by its cookie.
let personCode = storage.get('sr_key');
// A link this person pasted (the installed app cannot open one): its answer is said aloud.
let linkPasted = false;
// In the mode « sur invitation », a browser without a link only watches and listens.
let guestNow = false;
// Why the link this browser came in with no longer counts, as last said: told once.
let lostTold = '';
let currentView = null;
let playingUri = null;
// Where the track was when the server last said: { ms, paused, at, total, uri }.
let progress = null;
let endTimer = 0;
// How much of the progress bar is lit, as a share, and how wide the bar is, in pixels.
let fillShare = 0;
let barWidth = 0;
// The sound of the first track is on its way: the music starts any moment.
let loading = false;
let livelyUntil = 0;
let pollTimer = 0;
// Pause or play: { paused }, or null when nothing is loaded.
let pause = null;
let cooldownUntil = 0;
let cooldownTimer = 0;
let searchAbort = null;
let toastTimer = 0;
// What the list of playlists shows, to leave it alone when a poll brings the same.
let playlistsShown = '';
// The soundboard rests from `soundFrom` until `soundUntil` (ms), because of this
// browser's own wait or the room's: `soundWhy` is 'mine' or 'room'.
let soundFrom = 0;
let soundUntil = 0;
let soundWhy = '';
let soundTimer = 0;
// A sound is on its way to the server: the pads wait for its answer.
let soundSending = false;
const litTimers = new WeakMap();
// Someone in jail plays no sound.
let jailedNow = false;
// The stream of the room's events: aborted to close it. `streamUp` once its first line came.
let roomStream = null;
let streamUp = false;
let streamRetry = STREAM_RETRY_MS;
let streamTimer = 0;
// A server that has no stream: the page polls, as it always did.
let noStream = false;
// A refresh on its way, and whether another one was asked for meanwhile.
let refreshing = null;
let refreshAgain = false;
// The chat: the messages shown, by id, and the id of the latest one, which the
// page gives the server for it to send only what is newer.
const chatMessages = new Map();
let chatSince = 0;
// Asks for the room are counted: the answer to an older one does not undo a newer one.
let chatAsked = 0;
let chatApplied = 0;
// Whether the messages that come in are news: not those the page finds on opening.
let chatOpened = false;
// Whether the erase buttons of the admin are drawn on the messages.
let chatAsAdmin = false;
// Whether the list follows the latest message: not once someone scrolled up to read.
let chatFollows = true;
// The messages of the others that came while the chat was out of sight.
let chatUnread = 0;
// Whether the page has looked, once it opened, for a name in this browser.
let nameChecked = false;

// A shared link can carry the code: https://…/?code=XXXX
// A private one can also carry the code that unlocks the reserved avatar choices: &vip=YYYY
// and the owner's, the admin code: &admin=ZZZZ
// A personal link, which the admin gives each person, carries theirs: &k=…
{
  const params = new URLSearchParams(location.search);
  const fromLink = params.get('code');
  const vipFromLink = params.get('vip');
  const adminFromLink = params.get('admin');
  const keyFromLink = params.get('k');
  if (adminFromLink) {
    adminCode = adminFromLink;
    storage.set('sr_admin', adminFromLink);
    params.delete('admin');
    const rest = params.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  }
  // Out of the address bar at once: it is this person's own.
  if (keyFromLink) {
    personCode = keyFromLink;
    storage.set('sr_key', keyFromLink);
    params.delete('k');
    const rest = params.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  }
  if (fromLink) {
    accessCode = fromLink;
    storage.set('sr_code', fromLink);
  }
  if (vipFromLink) {
    vipCode = vipFromLink;
    storage.set('sr_vip', vipFromLink);
  }
  if (fromLink || vipFromLink) {
    params.delete('code');
    params.delete('vip');
    const rest = params.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  }
}

class ApiError extends Error {
  constructor(code, message, data = {}) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      ...options,
      headers: { ...options.headers, 'x-access-code': encodeURIComponent(accessCode) },
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('network', 'Connexion impossible. Vérifie ton réseau.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'unknown', data.message ?? 'Erreur inattendue.', data);
  return data;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// The page asks for the room every few seconds, and most answers say what it
// already shows. What it shows is written again only where it changed: every
// node made for nothing is memory that Safari gives back late, and a node
// left in place keeps its focus, its hover and its animations.

/** Writes `text` in `node` when it says something else, in the text node already there when there is one. */
function setText(node, text) {
  const only = node.firstChild;
  if (text && only && only === node.lastChild && only.nodeType === Node.TEXT_NODE) {
    if (only.data !== text) only.data = text;
  } else if (node.textContent !== text) {
    node.textContent = text;
  }
}

/** Sets the icon markup of a button when it changes: the same one is left in place. */
function setIcon(node, html) {
  if (node.dataset.icon === html) return;
  node.dataset.icon = html;
  node.innerHTML = html;
}

/** Sets an attribute when its value changes. */
function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

// What each child of a list stands for, as `keep` put it there.
const keyOfNode = new WeakMap();

/**
 * Makes `list` show `items` in their order, one child each: a child whose key,
 * `keyOf(item)`, is still there stays as it is, and only new keys get a child
 * of their own, made by `make(item)`. The key says everything the child shows:
 * a child that would show something else gets another key, and is made again.
 */
function keep(list, items, keyOf, make) {
  // The same key twice, as the same track asked for twice, makes two children.
  const seen = new Map();
  const keys = items.map((item) => {
    const key = keyOf(item);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n > 1 ? `${key}\u0000${n}` : key;
  });
  const children = [...list.children];
  if (children.length === keys.length && children.every((child, i) => keyOfNode.get(child) === keys[i])) return;
  const kept = new Map();
  for (const child of children) {
    const key = keyOfNode.get(child);
    if (key !== undefined && keys.includes(key) && !kept.has(key)) kept.set(key, child);
    else child.remove();
  }
  keys.forEach((key, i) => {
    let node = kept.get(key);
    if (!node) {
      node = make(items[i]);
      keyOfNode.set(node, key);
    }
    // Only what is out of its place moves: the others are not touched.
    const here = list.children[i] ?? null;
    if (here !== node) list.insertBefore(node, here);
  });
}

function show(name) {
  currentView = name;
  for (const [key, node] of Object.entries(views)) node.hidden = key !== name;
  // The setup and code screens do not offer scenery mode, and are never put away.
  $('scene-button').hidden = name !== 'main';
  $('map-button').hidden = name !== 'main';
  if (name !== 'main' && $('map-dialog').open) $('map-dialog').close();
  if (name !== 'main' && $('lyrics-dialog').open) $('lyrics-dialog').close();
  if (name !== 'main' && $('admin-dialog').open) $('admin-dialog').close();
  setScene(sceneWanted && name === 'main');
  if (name !== 'main') {
    renderPresent(0);
    renderCrowd([]);
  }
}

/** Narrow screens only: which of the panes is on screen. */
function selectTab(name) {
  $('panes').dataset.tab = name;
  for (const tab of document.querySelectorAll('.tabs button')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.tab === name));
  }
  if (name === 'chat') readChat();
}

/** Switches to the setup or code screen when the error calls for it. */
function handleGate(err) {
  if (err.code === 'not_configured') {
    renderSetup(err.data);
    show('setup');
    return true;
  }
  if (err.code === 'bad_code') {
    $('code-error').hidden = !accessCode;
    const wasShown = currentView === 'code';
    show('code');
    if (!wasShown) $('code-input').focus();
    return true;
  }
  // The room went « sur invitation » meanwhile: the page says so, and puts its controls away.
  if (err.code === 'guest') {
    toast(err.message, 'error');
    refreshQueue();
    return true;
  }
  return false;
}

function toast(message, kind = 'ok') {
  const node = $('toast');
  node.textContent = message;
  node.className = kind === 'error' ? 'toast error' : 'toast';
  node.hidden = false;
  // An error stays longer than a confirmation: it is more to read, and it is what one must act on.
  hideToastIn(kind === 'error' ? TOAST_ERROR_MS : TOAST_MS);
}

const TOAST_MS = 4500;
const TOAST_ERROR_MS = 8000;
// What is left to a toast once the pointer has left it.
const TOAST_AFTER_HOVER_MS = 2000;

function hideToastIn(ms) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $('toast').hidden = true;
  }, ms);
}

// A toast under the pointer or the finger stays: one is reading it.
$('toast').addEventListener('pointerenter', () => clearTimeout(toastTimer));
$('toast').addEventListener('pointerleave', () => hideToastIn(TOAST_AFTER_HOVER_MS));

function duration(ms) {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// One formatter for every time shown: toLocaleTimeString would make one each time.
const CLOCK = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });

/** The time of day of a moment, as 14:05. */
function clock(at) {
  return CLOCK.format(new Date(at));
}

// --- Rendering ---------------------------------------------------------------

/**
 * A track: with `button`, a button to request it; with `removable`, one to take
 * it out of the queue; with `bumpable`, the admin's, to move it to the head.
 */
function trackRow(track, { button = false, removable = false, bumpable = false, tag = 'li' } = {}) {
  const row = el(tag, 'track');

  // The results of a search show no cover: they change at each letter typed,
  // and YouTube's image server turns away a browser that asks for that many.
  const cover = button ? null : el(track.image ? 'img' : 'div', 'cover');
  if (cover && track.image) {
    cover.src = track.image;
    cover.alt = '';
    cover.loading = 'lazy';
    // A cover that does not come leaves its plain square, not a broken picture.
    cover.addEventListener('error', () => cover.replaceWith(el('div', 'cover')), { once: true });
  }

  const meta = el('div', 'meta');
  meta.append(el('span', 'title', track.name));
  const artist = el('span', 'artist');
  const details = [track.artists, button && track.durationMs ? duration(track.durationMs) : ''];
  artist.append(details.filter(Boolean).join(' · '));
  meta.append(artist);

  if (cover) row.append(cover);
  row.append(meta);
  if (track.requester) row.append(asker(track.requester));
  else if (track.playlist && tag === 'li') row.append(fromPlaylist(track.playlist));
  if (button) {
    const add = el('button', 'add', 'Ajouter');
    add.type = 'button';
    add.setAttribute('aria-label', `Ajouter ${track.name} à la file d’attente`);
    add.disabled = cooldownLeft() > 0;
    add.addEventListener('click', () => requestTrack(track, add));
    row.append(add);
  }
  if (bumpable) row.append(bumpButton(track));
  if (removable) {
    const remove = el('button', 'remove', '✕');
    remove.type = 'button';
    remove.title = 'Retirer de la file';
    remove.setAttribute('aria-label', `Retirer ${track.name} de la file d’attente`);
    remove.addEventListener('click', () => removeTrack(track, remove));
    row.append(remove);
  }
  return row;
}

/** What a picture of someone and their name show: their look as this page draws it, their names. */
function whoKey(who) {
  // The first name shows in the admin's own view only: a change of view draws the row again.
  return [who.name ?? '', Boolean(who.you), asAdmin() ? (who.real ?? '') : '', lookKey(who)];
}

/** What a row shows of a track: its cover, its words, and who asked for it or the playlist it comes from. */
function trackKey(track) {
  return [track.uri, track.name, track.artists ?? '', track.image ?? '', track.playlist ?? '', track.requester ? whoKey(track.requester) : null];
}

/** The name to show for whoever asked for a track: { name, you }. */
function askerName(requester) {
  return requester.you ? 'toi' : requester.name;
}

/** In the queue, who asked for a track: their avatar, and their name when there is room. */
function asker(requester) {
  const name = askerName(requester);
  const picture = portrait(requester);
  const chip = el('span', 'asker');
  chip.style.color = picture.style.color;
  chip.title = name ? `Ajouté par ${name}` : 'Ajouté depuis cette page';
  chip.setAttribute('aria-label', chip.title);
  chip.append(picture);
  if (name) chip.append(el('span', 'asker-name', name));
  return chip;
}

/** In the queue, the playlist that lined a track up, where the one who asked for it would be. */
function fromPlaylist(name) {
  const chip = el('span', 'asker from-list');
  chip.title = `De la playlist « ${name} », qui joue en fond`;
  chip.setAttribute('aria-label', chip.title);
  // On a phone the names are hidden, and the note stays.
  chip.append('♫', el('span', 'asker-name', name));
  return chip;
}

/** The equalizer over the title: five bars that style.css moves. The ident has its own, in index.html. */
function equalizer() {
  const bars = el('span', 'eq');
  bars.setAttribute('aria-hidden', 'true');
  bars.append(...Array.from({ length: 5 }, () => el('i')));
  return bars;
}

/** `requester` is who asked for the track, { key, name, you, avatar }, or null when nobody here did. */
function renderNow(track, errorMessage, requester) {
  const box = $('now');
  const idle = loading
    ? 'Ça arrive : le premier titre se charge…'
    : guestNow
      ? 'Rien pour l’instant : la musique reprend dès que quelqu’un demande un titre.'
      : 'Rien pour l’instant. Demande un titre pour lancer la musique.';
  // Drawn again only when what it shows changes: not at each poll.
  const shown = errorMessage ? ['error', errorMessage] : !track ? ['idle', idle] : ['track', trackKey(track), requester && whoKey(requester)];
  const key = JSON.stringify(shown);
  if (box.dataset.shown === key) return;
  box.dataset.shown = key;
  if (errorMessage) {
    box.replaceChildren(el('p', 'error', errorMessage));
  } else if (!track) {
    // The same shape as a track, in grey, so that the card keeps its height and its places.
    const row = el('div', 'track idle');
    const meta = el('div', 'meta');
    meta.append(
      el('span', 'title', loading ? 'Chargement…' : 'Rien en cours'),
      el(
        'span',
        'artist',
        loading
          ? 'Ça arrive : le premier titre se charge.'
          : guestNow
            ? 'La musique reprend dès que quelqu’un demande un titre.'
            : 'Demande un titre pour lancer la musique.',
      ),
    );
    row.append(el('div', 'cover'), meta);
    box.replaceChildren(row);
  } else {
    const row = trackRow(track, { tag: 'div' });
    row.querySelector('.meta').prepend(equalizer());
    if (requester) {
      const by = el('span', 'by', 'Ajouté par ');
      by.append(portrait(requester), askerName(requester));
      row.querySelector('.meta').append(by);
    } else if (track.playlist) {
      row.querySelector('.meta').append(el('span', 'by', `Playlist « ${track.playlist} »`));
    }
    box.replaceChildren(row);
  }
}

/**
 * What plays, as scenery mode writes it on the sky. `track`, `errorMessage` and
 * `requester` are those of renderNow; `paused` is whether the music is on hold.
 */
function renderIdent(track, errorMessage, requester, paused = false) {
  const box = $('ident');
  const state = !track ? 'off' : paused ? 'paused' : 'on';
  box.dataset.state = state;
  setText($('ident-state'), { on: '', paused: 'En pause', off: 'Hors antenne' }[state]);

  const [title, line] = track
    ? [track.name, track.artists]
    : errorMessage
      ? ['Signal perdu', errorMessage]
      : ['Silence radio', 'Rien pour l’instant. Les demandes passeront dès que la musique tourne.'];
  // Written again only when it changes: the letters light up once per track, not at each poll.
  const image = track?.image || '';
  const shown = JSON.stringify([title, line, track ? requester : null, image]);
  if (box.dataset.shown === shown) return;
  box.dataset.shown = shown;

  // The cover of the track, beside its title; nothing where there is none, or where it does not come.
  // A new element each time, so that it lights up with the title.
  box.querySelector('.ident-cover')?.remove();
  if (image) {
    const cover = el('img', 'ident-cover');
    cover.alt = '';
    cover.addEventListener('error', () => cover.remove(), { once: true });
    cover.src = image;
    box.prepend(cover);
  }

  // A long title is written smaller and a very long one is cut, so that it stays in the sky.
  const sign = el('p', 'ident-title', title.length > 90 ? `${title.slice(0, 88).trimEnd()}…` : title);
  sign.classList.toggle('long', title.length > 20);
  sign.classList.toggle('longer', title.length > 44);
  const lines = [sign, el('p', track ? 'ident-artist' : 'ident-note', line)];
  if (track && requester) {
    const by = el('p', 'by', 'Demandé par ');
    by.append(portrait(requester), askerName(requester));
    lines.push(by);
  }
  $('ident-track').replaceChildren(...lines);
}

/**
 * `state` is { ms, paused }, how far into `track` the music is, or null when
 * nothing is on. The bar then moves on its own between two polls.
 */
function renderProgress(state, track) {
  clearTimeout(endTimer);
  const total = track?.durationMs ?? 0;
  const sameTrack = progress?.uri === track?.uri;
  progress = state && total > 0 ? { ...state, at: Date.now(), total, uri: track.uri } : null;
  // With no track the bar stays, empty, so that the card does not change height; scenery mode drops it.
  $('progress').classList.toggle('idle', !progress);
  $('progress').hidden = !progress && document.documentElement.dataset.scene === 'on';
  document.querySelector('.now').classList.toggle('paused', Boolean(progress?.paused));
  if (!progress) {
    $('progress-now').textContent = '–:––';
    $('progress-end').textContent = '–:––';
    $('progress-bar').setAttribute('aria-valuenow', '0');
    $('progress-bar').setAttribute('aria-valuetext', 'Aucun titre');
    return;
  }

  setText($('progress-end'), duration(total));
  setAttr($('progress-bar'), 'aria-valuemax', String(Math.round(total / 1000)));
  // A new track starts from the left at once, instead of sliding back there.
  if (sameTrack) tickProgress();
  else jumpFill(tickProgress);

  // The track changes when it ends: do not wait for the next poll to learn which one
  // follows. Off screen too when this browser plays the music.
  if (!progress.paused && total > progress.ms) {
    endTimer = setTimeout(() => {
      if (currentView === 'main' && (document.visibilityState === 'visible' || listening().on)) refreshQueue();
    }, total - progress.ms + 200);
  }
}

function tickProgress() {
  if (!progress) return;
  // Under zero in the moment before a track starts.
  const ms = Math.max(0, Math.min(progress.total, progress.ms + (progress.paused ? 0 : Date.now() - progress.at)));
  const elapsed = duration(Math.floor(ms / 1000) * 1000);
  setText($('progress-now'), elapsed);
  fillShare = ms / progress.total;
  placeFill();
  setAttr($('progress-bar'), 'aria-valuenow', String(Math.floor(ms / 1000)));
  setAttr($('progress-bar'), 'aria-valuetext', `${elapsed} sur ${duration(progress.total)}`);
}

/**
 * Says to the fill of the progress bar where its end goes, as style.css wants
 * it: in pixels, and as shares of the bar for what it stretches. The fill is
 * never shorter than its round end, 6px.
 */
function placeFill() {
  if (barWidth <= 6) return;
  const fill = $('progress-fill');
  // On a whole pixel of the screen, where the browser drew the end of a box.
  const dpr = window.devicePixelRatio || 1;
  const end = Math.max(6, Math.round(fillShare * barWidth * dpr) / dpr);
  const set = (name, value) => {
    if (fill.style.getPropertyValue(name) !== value) fill.style.setProperty(name, value);
  };
  set('--fill-x', `${end.toFixed(2)}px`);
  set('--fill-s', (end / barWidth).toFixed(5));
  set('--fill-m', Math.max(0.001, (end - 6) / (barWidth - 6)).toFixed(5));
}

/** Runs `move`, which moves the fill, without the glide: the fill is there at once. */
function jumpFill(move) {
  const fill = $('progress-fill');
  fill.style.setProperty('--fill-glide', '0s');
  move();
  // The browser takes the new place before the glide comes back.
  void getComputedStyle(fill).opacity;
  fill.style.removeProperty('--fill-glide');
}

/** What the billboards along the road say about the requests that wait: [[label, words]]. */
function roadSigns(tracks) {
  const [first] = tracks;
  if (!first) return [['File vide', 'Demande un titre']];
  const lines = [['À suivre', first.name]];
  if (first.requester?.name) lines.push(['Demandé par', first.requester.name]);
  else if (first.playlist) lines.push(['Playlist', first.playlist]);
  if (tracks.length > 1) lines.push(['Dans la file', `${tracks.length} titres`]);
  return lines;
}

/** The requests, in the order they will play; `stuck` says why the next one does not come, when it does not. */
function renderNext(tracks, stuck = '') {
  const options = { removable: !guestNow, bumpable: asAdmin() };
  keep(
    $('next'),
    tracks,
    (track) => JSON.stringify([trackKey(track), options.removable, options.bumpable]),
    (track) => trackRow(track, options),
  );
  $('next-empty').hidden = tracks.length > 0;
  for (const node of document.querySelectorAll('.queue-count')) node.textContent = tracks.length ? ` · ${tracks.length}` : '';
  $('stuck').hidden = !stuck;
  setText($('stuck'), stuck ? `Le prochain titre attend : ${stuck}` : '');
}

const SOURCES = { youtube: 'YouTube', deezer: 'Deezer', spotify: 'Spotify', apple: 'Apple Music' };

/**
 * The playlists people brought, the latest first: [{ id, name, source, count, image, by, on }],
 * `on` for the one that plays in the background. Anyone launches or stops one;
 * whoever holds a code can also take one away.
 */
function renderPlaylists(lists = []) {
  const shown = JSON.stringify([lists, vipKnown, guestNow]);
  if (shown === playlistsShown) return;
  playlistsShown = shown;
  $('playlists').replaceChildren(
    ...lists.map((list) => {
      const row = el('li', list.on ? 'track playlist on' : 'track playlist');
      const cover = el(list.image ? 'img' : 'div', 'cover');
      if (list.image) {
        cover.src = list.image;
        cover.alt = '';
        cover.loading = 'lazy';
        cover.addEventListener('error', () => cover.replaceWith(el('div', 'cover')), { once: true });
      }
      const meta = el('div', 'meta');
      meta.append(el('span', 'title', list.name));
      const details = [list.on ? 'En fond' : '', `${list.count} titres`, SOURCES[list.source] ?? ''];
      meta.append(el('span', 'artist', details.filter(Boolean).join(' · ')));
      row.append(cover, meta);
      if (list.by) row.append(asker(list.by));
      // A guest sees the playlists, and does not launch them.
      if (guestNow) return row;

      const launch = el('button', list.on ? 'ghost launch' : 'button launch', list.on ? 'Arrêter' : 'Lancer');
      launch.type = 'button';
      launch.setAttribute('aria-label', list.on ? `Arrêter la playlist ${list.name}` : `Lancer la playlist ${list.name} en fond`);
      launch.addEventListener('click', () => launchPlaylist(list, launch));
      row.append(launch);
      if (vipKnown) {
        const remove = el('button', 'remove', '✕');
        remove.type = 'button';
        remove.title = 'Supprimer la playlist';
        remove.setAttribute('aria-label', `Supprimer la playlist ${list.name}`);
        remove.addEventListener('click', () => dropPlaylist(list, remove));
        row.append(remove);
      }
      return row;
    }),
  );
}

/**
 * Who did what, the latest first: [{ at, who, text, admin }], `who` being null
 * for what nobody in particular did, and `admin` true for what the admin did.
 * The page shows it to the admin only, in their own view.
 */
function renderJournal(lines = []) {
  keep(
    $('journal'),
    lines,
    ({ at, who, text, admin }) => JSON.stringify([at, who && whoKey(who), text, Boolean(admin)]),
    ({ at, who, text, admin }) => {
      const line = el('li', 'line');
      line.append(el('time', 'when', clock(at)));
      const what = el('span', 'what');
      if (who) {
        const name = who.name ? (who.you ? `${who.name} (toi)` : who.name) : who.you ? 'Toi' : 'Anonyme';
        const by = el('span', 'actor', name);
        by.prepend(portrait(who));
        by.style.color = by.firstChild.style.color;
        what.append(by);
        const real = realName(who);
        if (real) what.append(real);
        if (admin) what.append(' ', adminMark());
        what.append(` ${text}`);
      } else {
        what.append(text);
      }
      line.append(what);
      return line;
    },
  );
  $('journal-empty').hidden = lines.length > 0;
}

/** `seconds` is how long this browser still has to spend in jail: 0 when free. */
function renderJail(seconds) {
  const jailed = seconds > 0;
  jailedNow = jailed;
  document.body.classList.toggle('in-jail', jailed);
  // A guest has the line of the guests: the two share a place at the top.
  $('jail-banner').hidden = !jailed || guestNow;
  if (jailed) {
    const minutes = Math.ceil(seconds / 60);
    setText($('jail-banner'), `🚔 Les autres t’ont envoyé en prison : encore ${minutes} min. Tu vois tout, tu ne touches à rien.`);
  }
}

/**
 * How many people have the page open; `guests`, in the mode « sur invitation »,
 * how many watch without a link besides them: counted apart, never drawn.
 */
function renderPresent(count, guests = 0) {
  const node = $('present');
  node.hidden = !(count > 0) && !(guests > 0);
  const people = count > 1 ? `${count} personnes en ligne` : count === 1 ? '1 personne en ligne' : '';
  const watching = guests > 0 ? `${guests} ${guests > 1 ? 'invités' : 'invité'}` : '';
  const said = people && watching ? `${people} + ${watching}` : people || watching;
  // A headphone and the number of listeners; the whole sentence is for screen readers and the tooltip.
  setText($('present-count'), guests > 0 ? `${count} + ${guests}` : String(count));
  setText($('present-label'), said);
  node.title = watching
    ? `${said}. Les invités regardent et écoutent, sans lien personnel : ils ne peuvent rien faire.`
    : said;
}

/**
 * In the mode « sur invitation », a browser without a personal link: a line
 * says so for as long as it lasts, and the controls it may not use are put
 * away or turned off, instead of failing one by one. `lost` is why the link
 * it came in with no longer counts, when it did come in with one.
 */
function renderGuest(guest, lost = '') {
  const was = guestNow;
  guestNow = guest;
  document.body.classList.toggle('guest', guest);
  const banner = $('guest-banner');
  banner.hidden = !guest;
  if (guest) {
    banner.querySelector('.guest-text').textContent =
      lost === 'revoked'
        ? 'L’admin a désactivé ton lien personnel : tu regardes en invité. Demande-lui pour participer de nouveau.'
        : lost === 'gone'
          ? 'Ton lien personnel ne marche plus ici : rouvre le dernier que l’admin t’a donné. En attendant, tu regardes en invité.'
          : 'Tu regardes en invité : demande ton lien personnel à l’admin pour participer.';
  }
  if (guest === was) return;
  // What a guest finds instead of a field: why it is off.
  const fields = [
    ['q', 'Titre, artiste ou lien', 'Avec ton lien personnel'],
    ['chat-input', 'Écris à la salle…', 'Avec ton lien personnel'],
  ];
  for (const [id, usual, off] of fields) {
    $(id).disabled = guest;
    $(id).placeholder = guest ? off : usual;
  }
  $('chat-send').disabled = guest;
  if (guest) {
    $('q').value = '';
    renderResults([]);
    $('status').textContent = '';
    $('playlist-status').hidden = true;
    showLeft('playlists');
  }
  // Drawn again with or without the buttons a guest may not use.
  playlistsShown = '';
  updateSoundWait();
}

/** For the admin, the first name of someone who came in with a link, next to their pseudo. */
function realName(who) {
  if (!asAdmin() || !who?.real || who.real === who.name) return null;
  const mark = el('span', 'real-name', ` (${who.real})`);
  mark.title = 'Son prénom, que toi seul vois';
  return mark;
}

// The icons of the player's buttons, drawn here: the labels stay in aria-label and the tooltip.
const ICONS = {
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5l9 7-9 7zM17 5h2.5v14H17z"/></svg>',
  loud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="line" d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>',
  muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="line" d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  smile: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="line" d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 14.2a4.6 4.6 0 0 0 7.4 0M9 9.6v.6M15 9.6v.6"/></svg>',
};

/** `skip` is the vote on the track that is playing: { votes, needed, voted }, or null. */
function renderSkip(skip) {
  const button = $('skip');
  // A guest gets no button that would be refused.
  button.hidden = !skip || guestNow;
  if (!skip) return;
  const count = `${skip.votes} ${skip.votes > 1 ? 'votes' : 'vote'} sur ${skip.needed}`;
  button.disabled = skip.voted;
  button.classList.toggle('voted', skip.voted);
  setIcon(button, `${ICONS.next}<span class="votes">${Number(skip.votes)}/${Number(skip.needed)}</span>`);
  button.title = `${skip.voted ? 'Tu as voté pour passer' : 'Passer le titre'} : le titre est passé dès que plus de la moitié des personnes en ligne ont voté.`;
  setAttr(
    button,
    'aria-label',
    skip.voted ? `Tu as voté pour passer ce titre : ${count}` : `Voter pour passer ce titre : ${count}`,
  );
}

/** `state` is { paused }, or null when nothing is on. */
function renderPause(state) {
  pause = state ?? null;
  $('pause').hidden = !pause || guestNow;
  if (!pause) return;
  setIcon($('pause'), pause.paused ? ICONS.play : ICONS.pause);
  $('pause').title = pause.paused ? 'Relancer la musique' : 'Mettre la musique en pause';
  setAttr($('pause'), 'aria-label', pause.paused ? 'Relancer la musique' : 'Mettre la musique en pause');
}

/** The music in this browser: the button that turns it on or off, and its volume. */
function renderListening() {
  const { on, blocked, volume, adjustable } = listening();
  const button = $('listen');
  setIcon(button, on ? ICONS.loud : ICONS.muted);
  button.classList.toggle('call', !on);
  button.title = blocked
    ? 'Ton navigateur attend un clic pour lancer le son.'
    : on
      ? 'Couper la musique dans ce navigateur'
      : 'Écouter la musique dans ce navigateur';
  setAttr(button, 'aria-label', on ? 'Couper la musique dans ce navigateur' : 'Écouter la musique dans ce navigateur');
  // On an iPhone the buttons of the phone set the volume: the page's would do nothing.
  $('volume').hidden = !on || !adjustable;
  setText($('volume-level'), `${volume} %`);
  $('volume-slider').value = String(volume);
  $('volume-slider').style.setProperty('--v', `${volume}%`);
  setAttr($('volume-slider'), 'aria-valuetext', `${volume} %`);
}

// The reactions can be put away, for a card that only says what plays: this browser's choice.
const REACT_KEY = 'sr_reactions';
let reactionsShown = storage.get(REACT_KEY) !== 'off';
// Whether this browser has reactions to give at all.
let reactionsOffered = false;

/** The row of reactions and the button that puts it away or back. */
function renderReactions() {
  const toggle = $('react-toggle');
  toggle.hidden = !reactionsOffered;
  $('reactions').hidden = !reactionsOffered || !reactionsShown;
  setIcon(toggle, ICONS.smile);
  setAttr(toggle, 'aria-pressed', String(reactionsShown));
  const label = reactionsShown ? 'Masquer les réactions' : 'Afficher les réactions';
  if (toggle.title !== label) toggle.title = label;
  setAttr(toggle, 'aria-label', label);
}

$('react-toggle').addEventListener('click', () => {
  reactionsShown = !reactionsShown;
  storage.set(REACT_KEY, reactionsShown ? 'on' : 'off');
  renderReactions();
});

/**
 * What this browser's avatar can be made to do from the card, as the server
 * lists it in `react`: one row of emojis.
 */
function renderExpressions({ react = [] } = {}) {
  const emojis = $('reactions');
  // A guest's avatar is not on the floor: nothing to make it do.
  reactionsOffered = react.length > 0 && !guestNow;
  renderReactions();
  const shown = JSON.stringify(react);
  if (emojis.dataset.shown === shown) return;
  emojis.dataset.shown = shown;
  emojis.replaceChildren(
    ...react.map((emoji) => {
      const node = el('button', 'react', emoji);
      node.type = 'button';
      node.setAttribute('aria-label', `Réagir avec ${emoji}`);
      node.addEventListener('click', () => express('emoji', emoji));
      return node;
    }),
  );
}

// --- The soundboard -------------------------------------------------------------

// How long a pad stays lit once someone played it: about as long as most sounds.
const LIT_MS = 2000;

/** One pad per sound the server offers, in its order. They are built again only when the list changes. */
function renderPads(sounds = []) {
  const pads = $('pads');
  const names = sounds.filter((name) => BOARD[name]);
  // A sound of the board renamed draws its pad again.
  const shown = JSON.stringify(names.map((name) => [name, BOARD[name].label, BOARD[name].emoji]));
  if (pads.dataset.shown === shown) {
    updateSoundWait();
    return;
  }
  pads.dataset.shown = shown;
  pads.replaceChildren(
    ...names.map((name) => {
      const { emoji, label } = BOARD[name];
      const pad = el('button', BOARD[name].file ? 'pad board' : 'pad');
      pad.type = 'button';
      pad.dataset.sound = name;
      pad.setAttribute('aria-label', `Jouer « ${label} » pour toute la salle`);
      pad.append(el('span', 'pad-emoji', emoji), el('span', 'pad-label', label));
      pad.addEventListener('click', () => playSound(name));
      return pad;
    }),
  );
  updateSoundWait();
}

/** The file of a sound the admin added (sounds.js fetches it), with the access code of the page. */
function boardFile(id) {
  return fetch(`/api/board?id=${encodeURIComponent(id)}`, { headers: { 'x-access-code': encodeURIComponent(accessCode) } });
}

/** `wait` is how long the server says this browser has to wait, { seconds, why }, or null. */
function holdSounds(wait) {
  if (!(wait?.seconds > 0)) return;
  const until = Date.now() + wait.seconds * 1000;
  if (until <= soundUntil) return;
  if (soundUntil <= Date.now()) soundFrom = Date.now();
  soundUntil = until;
  soundWhy = wait.why;
  clearInterval(soundTimer);
  soundTimer = setInterval(updateSoundWait, 250);
  updateSoundWait();
}

/** The pads rest while this browser waits, a shade on each showing how much of the wait is left. */
function updateSoundWait() {
  const left = Math.max(0, soundUntil - Date.now());
  if (!left) clearInterval(soundTimer);
  const pads = $('pads');
  pads.style.setProperty('--rest', left ? (left / (soundUntil - soundFrom)).toFixed(3) : '0');
  pads.classList.toggle('resting', left > 0);
  const off = left > 0 || soundSending || jailedNow || guestNow;
  for (const pad of pads.children) if (pad.disabled !== off) pad.disabled = off;
  const seconds = Math.ceil(left / 1000);
  let hint = 'Un appui, et toute la salle l’entend.';
  if (guestNow) hint = 'En invité, tu entends la boîte sans en jouer : il faut ton lien personnel.';
  else if (jailedNow) hint = 'En prison, pas de son : la boîte attendra ta sortie.';
  else if (left && soundWhy === 'room') hint = `Assez de bruit pour l’instant : prochain son dans ${seconds} s.`;
  else if (left) hint = `Prochain son possible dans ${seconds} s.`;
  else if (vipKnown) hint += ' Avec ton code, pas d’attente entre deux sons.';
  setText($('sound-wait'), hint);
}

/**
 * Plays a sound for the whole room. It is heard here once the server has
 * taken it, and on the other screens at their next poll.
 */
async function playSound(name) {
  if (soundSending || soundUntil > Date.now() || jailedNow || guestNow) return;
  soundSending = true;
  updateSoundWait();
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sound: name }),
    });
    actAsMe('sound', name);
    stayLively();
    holdSounds(data.wait);
  } catch (err) {
    if (handleGate(err)) return;
    holdSounds(err.data?.wait);
    toast(err.message, 'error');
  } finally {
    soundSending = false;
    updateSoundWait();
  }
}

/**
 * Someone played a sound: its pad lights up for a moment in the colour of
 * their avatar, with a small picture of it. `person` is { key, you, avatar }.
 */
function lightPad(name, person) {
  const pad = [...$('pads').children].find((one) => one.dataset.sound === name);
  if (!pad) return;
  // With the soundboard shut, its button flashes in the colour of the one who played.
  if (!narrow.matches && !$('pane-sounds').classList.contains('open')) flashSoundButton(person);
  const who = portrait(person);
  who.classList.add('pad-who');
  pad.querySelector('.pad-who')?.remove();
  pad.append(who);
  pad.style.setProperty('--hit', who.style.color);
  // Lit again from the start when it was still lit.
  pad.classList.remove('lit');
  void pad.offsetWidth;
  pad.classList.add('lit');
  clearTimeout(litTimers.get(pad));
  litTimers.set(
    pad,
    setTimeout(() => {
      pad.classList.remove('lit');
      who.remove();
    }, LIT_MS),
  );
}

function renderResults(tracks) {
  $('results').replaceChildren(...tracks.map((track) => trackRow(track, { button: true })));
}

function renderSetup({ missing = [] } = {}) {
  const intro = el('p', '', 'Il manque des variables d’environnement :');
  const list = el('ul');
  for (const name of missing) {
    const item = el('li');
    item.append(el('code', '', name));
    list.append(item);
  }
  $('setup-body').replaceChildren(intro, list, el('p', '', 'Ajoute-les dans les réglages de la page, puis relance-la.'));
}

// --- Cooldown between two requests ---------------------------------------------

function cooldownLeft() {
  return Math.ceil((cooldownUntil - Date.now()) / 1000);
}

function startCooldown(seconds) {
  if (!(seconds > 0)) return;
  cooldownUntil = Date.now() + seconds * 1000;
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(updateCooldown, 500);
  updateCooldown();
}

function updateCooldown() {
  const left = cooldownLeft();
  const active = left > 0;
  if (!active) clearInterval(cooldownTimer);
  $('cooldown').hidden = !active;
  setText($('cooldown'), active ? `Prochaine demande possible dans ${left} s.` : '');
  for (const button of document.querySelectorAll('.add:not(.done):not(.busy)')) {
    button.disabled = active;
  }
}

// --- Scenery mode ----------------------------------------------------------------
// One chip puts the cards away: the scene, the crowd and what plays are left, for
// a screen that stays on in the office. Polling, reactions and sounds go on
// underneath. The choice is kept in this browser, as the one for the sounds is.

// The time the page takes to go off before the ident lights up, and to come back
// on: the length of the animations of data-scene-shift in style.css.
const SCREEN_OFF_MS = 500;
const SCREEN_ON_MS = 1100;
// A pointer left still this long leaves the screen to the scene.
const IDLE_MS = 3000;
const SCENE_HINT = matchMedia('(hover: none)').matches
  ? 'Mode décor : touche l’écran pour revenir.'
  : 'Mode décor : un clic ou Échap pour revenir.';
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');
let sceneWanted = storage.get('sr_scene') === 'on';
let sceneOn = false;
let sceneTimer = 0;
let idleTimer = 0;

/**
 * Where the cards fold into a line of light: across the middle of what is in
 * view of them. `--fold-from` is that height within the cards, `--fold-y` within
 * the screen, `--fold-w` the length of the line.
 */
function markFold() {
  const box = $('view-main').getBoundingClientRect();
  const middle = (Math.max(box.top, 0) + Math.min(box.bottom, innerHeight)) / 2;
  const style = document.documentElement.style;
  style.setProperty('--fold-from', `${Math.round(middle - box.top)}px`);
  style.setProperty('--fold-y', `${Math.round(middle)}px`);
  style.setProperty('--fold-w', `${Math.round(box.width)}px`);
}

/** Lays the page out for scenery mode, or back for the cards. */
function arrange(on) {
  document.documentElement.dataset.scene = on ? 'on' : 'off';
  $('ident').hidden = !on;
  // The page has one progress bar: it goes where the track is shown. On the sky, where the
  // cards are put away, the line of lyrics being sung comes under it (lyrics.js).
  if (on) {
    $('ident-body').append($('progress'), lyricLine());
    scrollTo(0, 0);
  } else {
    document.querySelector('.now-row').after($('progress'));
    lyricLine().remove();
  }
  lyricMoved();
}

/** In scenery mode, the pointer goes after a few still seconds and comes back with a move. */
function idle(armed) {
  clearTimeout(idleTimer);
  delete document.documentElement.dataset.idle;
  if (armed) {
    idleTimer = setTimeout(() => {
      document.documentElement.dataset.idle = '';
    }, IDLE_MS);
  }
}

/**
 * Puts the cards away or brings them back. `shift` plays the way in or the way
 * out: when someone asks, not when the page opens in that mode.
 */
function setScene(on, shift = false) {
  if (on === sceneOn) return;
  sceneOn = on;
  const root = document.documentElement;
  const cards = $('view-main');
  const button = $('scene-button');
  button.setAttribute('aria-pressed', String(on));
  button.title = on ? 'Revenir à la page (Échap)' : 'Ranger la page et laisser le décor';
  // Cards that are put away take no click and keep no focus. Safari leaves the
  // focus where it was after a click on a button: it comes to the chip.
  cards.inert = on;
  if (on && cards.contains(document.activeElement)) button.focus();
  idle(on);

  clearTimeout(sceneTimer);
  delete root.dataset.sceneShift;
  const motion = shift && !lessMotion.matches;
  if (on && motion) {
    // The page goes off first; the ident lights up once it is dark.
    markFold();
    root.dataset.sceneShift = 'off';
    sceneTimer = setTimeout(() => {
      delete root.dataset.sceneShift;
      arrange(true);
    }, SCREEN_OFF_MS);
    return;
  }
  arrange(on);
  if (on) return;
  // Back on the page, the way back is no longer worth telling.
  if ($('toast').textContent === SCENE_HINT) $('toast').hidden = true;
  if (motion) {
    markFold();
    root.dataset.sceneShift = 'on';
    sceneTimer = setTimeout(() => delete root.dataset.sceneShift, SCREEN_ON_MS);
  }
}

/** Someone turns scenery mode on or off: the choice is kept for the next visit. */
function chooseScene(on) {
  sceneWanted = on;
  storage.set('sr_scene', on ? 'on' : 'off');
  setScene(on, true);
  if (on) toast(SCENE_HINT);
}

// --- Actions -----------------------------------------------------------------

async function refreshQueue() {
  // Off screen, the page asks without counting as someone present.
  const away = document.visibilityState !== 'visible';
  try {
    const proving = Boolean(vipCode) && !vipKnown;
    const provingAdmin = Boolean(adminCode) && !adminKnown;
    const provingLink = Boolean(personCode);
    // The chat: only what this page does not have yet.
    const ask = (chatAsked += 1);
    const data = await api(`/api/queue?since=${chatSince}`, {
      headers: {
        ...avatarHeader(),
        ...(proving && { 'x-vip': encodeURIComponent(vipCode) }),
        ...(provingAdmin && { 'x-admin': encodeURIComponent(adminCode) }),
        ...(provingLink && { 'x-key': encodeURIComponent(personCode) }),
        ...(away && { 'x-away': '1' }),
      },
    });
    vipKnown = data.vip;
    if (proving && !data.vip) {
      // Not a code the server knows: no point in showing it again.
      vipCode = '';
      storage.set('sr_vip', '');
    }
    adminKnown = data.admin === true;
    if (provingAdmin && !adminKnown) {
      adminCode = '';
      storage.set('sr_admin', '');
      if (data.adminRefused === 'wrong') toast('Ce code admin n’est pas le bon.', 'error');
      if (data.adminRefused === 'wait') toast('Trop de codes admin essayés d’ici : réessaie dans quelques minutes.', 'error');
    }
    // A personal link: shown until the server has said whether it counts. While the
    // server is still reading its people back, it says 'later', and the page asks again.
    if (provingLink && data.linkRefused !== 'later') {
      personCode = '';
      storage.set('sr_key', '');
      if (linkPasted && data.me) toast(`Lien reconnu : te voilà, ${data.me.name}.`);
      linkPasted = false;
      if (data.linkRefused === 'wrong') toast('Ce lien personnel n’est pas valable, ou plus : demande le bon à l’admin.', 'error');
      else if (data.linkRefused === 'wait') toast('Trop de liens essayés d’ici : rouvre le tien dans quelques minutes.', 'error');
      else if (data.linkRefused === 'revoked') toast('L’admin a désactivé ce lien personnel.', 'error');
    }
    show('main');
    renderGuest(data.guest === true, data.linkLost);
    renderLinkEntry(Boolean(data.me), data.guest === true, data.linkLost);
    // With the room open, a link that no longer counts changes nothing: said once in this browser.
    if (data.linkLost && !data.guest && storage.get('sr_lost') !== data.linkLost) {
      toast(
        data.linkLost === 'revoked'
          ? 'L’admin a désactivé ton lien personnel.'
          : 'Ton lien personnel ne marche plus ici : rouvre le dernier que l’admin t’a donné.',
        'error',
      );
    }
    storage.set('sr_lost', data.linkLost ?? '');
    const uri = data.playing?.uri ?? null;
    playingUri = uri;
    // Each new track takes the room to another place, and so does a trip on the map.
    travel(uri, data.turn, data.trip);
    renderMap({ wait: data.trip?.wait, jailed: data.jailed > 0, admin: asAdmin(), guest: guestNow });
    followPass(data.backRoom ?? 0);
    announce(roadSigns(data.next));
    // They dance while the music plays and stop when it is paused. Whoever asked for the track is in the spotlight.
    const dancing = Boolean(data.playing) && !data.progress?.paused;
    setMusic(dancing);
    // A guest's clicks on the characters send nothing: the server would refuse it.
    const crowd = {
      dancing,
      star: data.requester?.key,
      gifts: guestNow ? [] : data.can.give,
      holdsCode: data.vip,
      runs: adminKnown,
      leads: asAdmin(),
      hosts: data.host === true,
      owns: data.owns ?? [],
      chips: data.chips ?? null,
    };
    syncClock(data.now);
    if (renderCrowd(data.people, crowd)) stayLively();
    loading = data.loading;
    tune(data.playing, data.progress, data.next[0]);
    renderNow(data.playing, '', data.requester);
    renderIdent(data.playing, '', data.requester, Boolean(data.progress?.paused));
    renderProgress(data.progress, data.playing);
    followLyrics(uri, data.progress);
    renderNext(data.next, data.stuck);
    renderPlaylists(data.playlists);
    renderJournal(adminKnown ? data.journal : []);
    // An answer to an older ask, come in late, has nothing newer to say about the chat.
    if (ask > chatApplied) {
      chatApplied = ask;
      renderChat(data.chat);
    }
    renderJail(data.jailed);
    renderPresent(data.present, data.guests);
    renderExpressions(data.can);
    setBoard(data.board ?? [], boardFile);
    renderPads(data.can.sound);
    holdSounds(data.soundWait);
    renderSkip(data.skip);
    renderPause(data.pause);
    renderAdmin(adminKnown ? data : null);
    renderView();
    if (data.cooldown > cooldownLeft()) startCooldown(data.cooldown);
    // The first visit: a name before anything else, once the page knows which character is ours.
    // Someone who came with their personal link is offered the first name the admin gave them.
    if (!nameChecked && data.people.some((person) => person.you)) {
      nameChecked = true;
      if (!hasName()) askName(data.me?.name);
    }
    listenToRoom();
  } catch (err) {
    if (handleGate(err)) return;
    if (currentView && currentView !== 'main') {
      // Stay on the code or setup screen; the problem is elsewhere (network, server).
      toast(err.message, 'error');
      return;
    }
    show('main');
    playingUri = null;
    loading = false;
    tune(null);
    renderNow(null, err.message);
    renderIdent(null, err.message);
    renderProgress(null, null);
    followLyrics(null, null);
    renderNext([]);
    renderPlaylists([]);
    renderJournal([]);
    renderJail(0);
    renderPresent(0);
    renderCrowd([]);
    renderExpressions();
    renderPads([]);
    renderSkip(null);
    renderPause(null);
    renderAdmin(null);
  }
}

/**
 * Makes this browser's avatar do something: an emoji, a dance move, a few
 * words, or a gift `to` the key of someone else.
 */
async function express(kind, value, to) {
  // Shown at once on this screen; the others get it with their next poll.
  actAsMe(kind, value, to);
  stayLively();
  const field = { emoji: 'react', move: 'move', say: 'say', gift: 'gift' }[kind];
  try {
    await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ [field]: value, to }),
    });
  } catch (err) {
    if (handleGate(err)) return;
    toast(err.message, 'error');
  }
}

async function voteSkip() {
  const button = $('skip');
  button.disabled = true;
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skip: playingUri }),
    });
    renderPresent(data.present);
    renderSkip(data.skip);
    actAsMe('did', 'skip');
    if (data.skipped) {
      refreshQueue();
    } else {
      toast(`Vote enregistré : ${data.skip.votes} sur ${data.skip.needed}.`);
    }
  } catch (err) {
    button.disabled = false;
    if (handleGate(err)) return;
    toast(err.message, 'error');
    if (err.code === 'track_changed') refreshQueue();
  }
}

async function togglePause() {
  if (!pause) return;
  const paused = !pause.paused;
  $('pause').disabled = true;
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pause: paused }),
    });
    renderPause(data);
    if (data.changed) actAsMe('did', paused ? 'pause' : 'play');
    refreshQueue();
  } catch (err) {
    if (handleGate(err)) return;
    toast(err.message, 'error');
  } finally {
    $('pause').disabled = false;
  }
}

async function removeTrack(track, button) {
  button.disabled = true;
  try {
    await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remove: track.uri }),
    });
    actAsMe('did', 'remove');
  } catch (err) {
    button.disabled = false;
    if (handleGate(err)) return;
    toast(err.message, 'error');
  }
  refreshQueue();
}

/** What this browser does to the playlists goes to the queue of the page, like the rest. */
function sendPlaylist(body) {
  return api('/api/queue', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Brings the playlist or the album whose link was sent from the field. */
async function addPlaylist(link) {
  const field = $('q');
  const status = $('playlist-status');
  field.readOnly = true;
  showLeft('playlists');
  $('status').textContent = 'Lecture de la playlist…';
  try {
    const data = await sendPlaylist({ playlist: link });
    field.value = '';
    actAsMe('did', 'add');
    refreshQueue();
  } catch (err) {
    if (handleGate(err)) return;
    // Next to the field, and it stays: the link is still there to correct.
    status.textContent = err.message;
    status.hidden = false;
  } finally {
    field.readOnly = false;
    $('status').textContent = '';
  }
}

/** Makes a playlist the music in the background, or stops it when it is. */
async function launchPlaylist(list, button) {
  button.disabled = true;
  try {
    await sendPlaylist({ launch: list.on ? null : list.id });
    actAsMe('did', list.on ? 'pause' : 'play');
  } catch (err) {
    button.disabled = false;
    if (handleGate(err)) return;
    toast(err.message, 'error');
  }
  stayLively();
  refreshQueue();
}

/** Takes a playlist away, for everyone: for whoever holds a code. */
async function dropPlaylist(list, button) {
  button.disabled = true;
  try {
    await sendPlaylist({ drop: list.id });
    actAsMe('did', 'remove');
  } catch (err) {
    button.disabled = false;
    if (handleGate(err)) return;
    toast(err.message, 'error');
  }
  refreshQueue();
}

/**
 * A vote to send the person whose key is `key` to jail. The admin sends them
 * there at once instead, or lets them out when `free`.
 */
async function voteJail(key, free = false) {
  if (asAdmin()) {
    jailOrFree(key, free);
    return;
  }
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jail: key }),
    });
    actAsMe('did', 'jail');
    stayLively();
    if (!data.jailed) toast(`Vote enregistré : ${data.vote.votes} sur ${data.vote.needed}.`);
    refreshQueue();
  } catch (err) {
    if (handleGate(err)) return;
    toast(err.message, 'error');
  }
}

/** The card of the left column shows the playlists, or the results of a search. */
function showLeft(view) {
  $('pane-search').dataset.view = view;
}

/** What the field holds when it is sent: a playlist to bring, or a title to look for. */
function submitSearch() {
  const query = $('q').value.trim();
  $('playlist-status').hidden = true;
  if (isPlaylistLink(query)) {
    searchAbort?.abort();
    searchAbort = null;
    $('status').textContent = '';
    addPlaylist(query);
  } else {
    runSearch();
  }
}

async function runSearch() {
  const query = $('q').value.trim();
  searchAbort?.abort();
  if (query.length < 2) {
    searchAbort = null;
    renderResults([]);
    $('status').textContent = '';
    showLeft('playlists');
    return;
  }
  showLeft('results');
  const controller = new AbortController();
  searchAbort = controller;
  $('status').textContent = 'Recherche…';
  try {
    const { tracks } = await api(`/api/search?q=${encodeURIComponent(query)}`, {
      signal: controller.signal,
    });
    if (controller !== searchAbort) return;
    renderResults(tracks);
    $('status').textContent = tracks.length ? '' : 'Aucun résultat.';
  } catch (err) {
    if (err.name === 'AbortError' || controller !== searchAbort) return;
    if (handleGate(err)) return;
    renderResults([]);
    $('status').textContent = err.message;
  }
}

async function requestTrack(track, button) {
  button.classList.add('busy');
  button.disabled = true;
  button.textContent = 'Envoi…';
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ add: track.uri }),
    });
    button.classList.replace('busy', 'done');
    button.textContent = data.moved ? 'En tête ✓' : 'Ajouté ✓';
    button.setAttribute('aria-label', `${track.name} ${data.moved ? 'remonté en tête de' : 'ajouté à'} la file d’attente`);
    startCooldown(data.cooldown);
    actAsMe('did', data.moved ? 'bump' : 'add');
    refreshQueue();
  } catch (err) {
    button.classList.remove('busy');
    button.textContent = 'Ajouter';
    button.disabled = cooldownLeft() > 0;
    if (handleGate(err)) return;
    if (err.code === 'cooldown') startCooldown(err.data.retryAfter);
    toast(err.message, 'error');
  }
}

// --- The admin -------------------------------------------------------------------
// Shown only to the browser the server knows as the admin, from its cookie;
// the server checks each of these actions again. A card of its own (a tab on a
// phone), a button to move any request to the head in the queue, and the mark
// of the admin in the journal.

/** The small mark that tells, in the journal, what the admin did. */
function adminMark() {
  const mark = el('span', 'admin-mark', 'admin');
  mark.title = 'Fait par l’admin';
  return mark;
}

/** In the queue, for the admin: moves a request to the head, whoever asked for it. */
function bumpButton(track) {
  const bump = el('button', 'bump', '⤒');
  bump.type = 'button';
  bump.title = 'Remonter en tête';
  bump.setAttribute('aria-label', `Remonter ${track.name} en tête de la file`);
  bump.addEventListener('click', () => adminAction({ bump: track.uri }, bump, () => actAsMe('did', 'bump')));
  return bump;
}

/** How the admin card says whether the room is kept across restarts (`backup` in a poll). */
const BACKUP = { active: 'active', waiting: 'en attente', off: 'désactivée' };

/** How the admin card says where the copies of the room stand (`copy` in a poll): { state, last }. */
function copyText(copy) {
  if (!copy || copy.state === 'off') return 'désactivée';
  const trouble = { late: 'en retard', failing: 'en échec' }[copy.state];
  if (!copy.last) return trouble ?? 'aucune encore';
  const made = new Date(copy.last).toLocaleString('fr-FR', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  return trouble ? `${trouble}, la dernière le ${made}` : `le ${made}`;
}

/** What the admin card shows, to leave the list of people alone when a poll brings the same. */
let adminShown = '';

/** The state of the page as the admin card shows it: `data` is a poll, or null for anyone else. */
function renderAdmin(data) {
  const on = Boolean(data);
  const card = $('pane-admin');
  card.hidden = !on;
  $('admin-button').hidden = !on;
  if (!on && $('admin-dialog').open) $('admin-dialog').close();
  document.body.classList.toggle('admin-mode', on && asAdmin());
  if (!on) {
    adminShown = '';
    return;
  }

  const requests = data.next.filter((track) => !track.playlist).length;
  const background = data.playlists.find((list) => list.on);
  $('admin-pass').disabled = !data.playing;
  $('admin-clear').disabled = requests === 0;
  $('admin-stop').disabled = !background;
  $('admin-pass').dataset.uri = data.playing?.uri ?? '';
  $('admin-clear').dataset.count = String(requests);
  setText($('admin-now'), data.playing ? `« ${data.playing.name} »` : 'rien');
  setText($('admin-queue'), requests ? `${requests} ${requests > 1 ? 'titres demandés' : 'titre demandé'}` : 'file vide');
  setText($('admin-list'), background ? `« ${background.name} » en fond` : 'aucune playlist');
  // Whether the room comes back after a restart of the server: kept in Redis, or in memory only.
  setText($('admin-backup'), BACKUP[data.backup] ?? 'désactivée');
  // The copy of the room kept away from Redis, one a day (lib/copies.js).
  setText($('admin-copy'), copyText(data.copy));
  // Who may act: everyone, or only those with a personal link (lib/people.js).
  roomMode = data.mode === 'invite' ? 'invite' : 'open';
  setText(
    $('admin-access'),
    roomMode === 'invite' ? `sur invitation${data.guests ? ` · ${data.guests} ${data.guests > 1 ? 'invités' : 'invité'}` : ''}` : 'ouverte à tous',
  );
  setText(
    $('admin-access-text'),
    roomMode === 'invite'
      ? 'Seuls ceux entrés avec leur lien personnel ou un code VIP agissent. Les autres regardent et écoutent.'
      : 'Tout le monde demande, vote, écrit et joue des sons. Les liens personnels servent à savoir qui est qui.',
  );
  // How many sounds the admin added, on the tab of the board.
  const added = data.board?.length ?? 0;
  setText($('board-tab-count'), added ? String(added) : '');
  $('admin-access').classList.toggle('invite', roomMode === 'invite');
  setText($('admin-mode'), roomMode === 'invite' ? '🔓 Rouvrir à tous' : '🔒 Sur invitation');
  setAttr(
    $('admin-mode'),
    'aria-label',
    roomMode === 'invite'
      ? 'Rouvrir la salle à tous, avec ou sans lien'
      : 'Passer la salle sur invitation : seuls les liens personnels et les codes VIP agissent',
  );

  const shown = JSON.stringify(data.people.map(({ key, you, avatar, admin, jailed, real }) => [key, you, avatar, admin, Math.ceil(jailed / 60), real]));
  if (shown === adminShown) return;
  adminShown = shown;
  $('admin-count').textContent = String(data.people.length);
  $('admin-people').replaceChildren(...data.people.map(personRow));
}

/** One person online, in the admin card: their avatar, their name, and the way to jail or out. */
function personRow(person) {
  const row = el('li', 'person');
  row.classList.toggle('jailed', person.jailed > 0);
  row.classList.toggle('boss', Boolean(person.admin));
  const picture = portrait(person);
  row.style.color = picture.style.color;
  const name = person.avatar?.name || 'Anonyme';
  const meta = el('span', 'person-meta');
  const label = el('span', 'person-name', person.you ? `${name} (toi)` : name);
  const real = realName({ name, real: person.real });
  if (real) label.append(real);
  meta.append(label);
  const state = person.admin
    ? 'admin'
    : person.jailed > 0
      ? `en prison · ${Math.ceil(person.jailed / 60)} min`
      : person.jail
        ? `🚔 ${person.jail.votes}/${person.jail.needed}`
        : 'en ligne';
  meta.append(el('span', 'person-state', state));
  row.append(picture, meta);
  if (!person.you && !person.admin) {
    const jailed = person.jailed > 0;
    const button = el('button', jailed ? 'person-jail free' : 'person-jail', jailed ? 'Libérer' : 'Prison');
    button.type = 'button';
    button.setAttribute('aria-label', jailed ? `Libérer ${name}` : `Envoyer ${name} en prison`);
    button.addEventListener('click', () => jailOrFree(person.key, jailed, button));
    row.append(button);
  }
  return row;
}

/**
 * Sends `body` as the admin: `done(data)`, when there is one, runs once it is done; it
 * may return a text to toast, which none does for what the page shows already.
 * `button` waits meanwhile, when there is one.
 */
async function adminAction(body, button, done) {
  if (button) button.disabled = true;
  try {
    const data = await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const said = done?.(data);
    if (said) toast(said);
    stayLively();
  } catch (err) {
    if (handleGate(err)) return;
    toast(err.message, 'error');
  } finally {
    if (button) button.disabled = false;
  }
  refreshQueue();
}

function jailOrFree(key, free, button) {
  adminAction(free ? { release: key } : { arrest: key }, button, () => {
    if (!free) actAsMe('did', 'jail');
  });
}

/**
 * Takes the whole room to the place `name`, from the map: the next poll
 * brings the page there, with everyone else's. A promise of whether it left.
 */
async function travelTo(name) {
  try {
    await api('/api/queue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ travel: name }),
    });
    actAsMe('did', 'travel');
    stayLively();
    await refreshQueue();
    return true;
  } catch (err) {
    if (handleGate(err)) return false;
    toast(err.message, 'error');
    // The wait, or the place, the server knows better: the map follows it.
    refreshQueue();
    return false;
  }
}

// The page's own way of asking before what cannot be undone.
const confirmDialog = $('confirm-dialog');

/** Asks `question`, with `yes` on the button that goes ahead: a promise of true or false. */
function confirmAction(title, question, yes) {
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = question;
  $('confirm-yes').textContent = yes;
  confirmDialog.returnValue = '';
  confirmDialog.showModal();
  return new Promise((resolve) => {
    confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'yes'), { once: true });
  });
}

$('admin-pass').addEventListener('click', (event) => {
  const uri = event.currentTarget.dataset.uri;
  if (!uri) return;
  adminAction({ pass: uri }, event.currentTarget, () => actAsMe('did', 'pass'));
});

$('admin-clear').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const count = Number(button.dataset.count);
  const titles = `${count} ${count > 1 ? 'titres demandés' : 'titre demandé'}`;
  const sure = await confirmAction(
    'Vider la file',
    `Les ${titles} sortent de la file, pour tout le monde. La playlist en fond, s’il y en a une, continue.`,
    'Vider',
  );
  if (!sure) return;
  adminAction({ clear: true }, button, () => actAsMe('did', 'clear'));
});

$('admin-stop').addEventListener('click', (event) => {
  adminAction({ launch: null }, event.currentTarget, () => actAsMe('did', 'pause'));
});

// --- Personal links and the mode of the room ------------------------------------------
// The admin gives each person a link of their own, and sees who does what, in a
// dialog of its own (people.js, fetched the first time it opens). The switch
// between the two modes stays here, in the card, behind a question that says
// who it would leave watching.

// The mode the server last said: 'open', anyone does everything; 'invite', only those with a link or a VIP code.
let roomMode = 'open';
let peopleDialog = null;

$('admin-people-open').addEventListener('click', async () => {
  try {
    peopleDialog ??= await import('./people.js');
    peopleDialog.openPeople({ api, toast, confirm: confirmAction });
  } catch (err) {
    console.error(err);
    toast('Impossible d’ouvrir la liste pour l’instant. Réessaie dans un instant.', 'error');
  }
});

/** The question asked before switching the room to `next`, from what /api/people says: [title, text, yes]. */
function switchQuestion(next, view) {
  if (next === 'open') {
    const guests = view.present.guests;
    return [
      'Rouvrir à tous',
      'Tout le monde pourra de nouveau demander, voter, écrire et jouer des sons, avec ou sans lien. Les liens continuent de marcher, et l’activité d’être notée.' +
        (guests ? `\n\n${guests} ${guests > 1 ? 'invités retrouveront' : 'invité retrouvera'} la main tout de suite.` : ''),
      'Rouvrir',
    ];
  }
  const linked = view.people.filter((one) => !one.revoked);
  const opened = linked.filter((one) => one.lastSeen).length;
  // A VIP code counts as an invitation: those who hold one keep their hand.
  const vips = view.present.vips ?? 0;
  const without = view.present.unlinked - vips;
  const holders = linked.length
    ? `${linked.length} ${linked.length > 1 ? 'personnes ont' : 'personne a'} un lien, dont ${opened} ${opened > 1 ? 'l’ont' : 'l’a'} déjà ouvert.`
    : 'Personne n’a encore de lien : tout le monde, sauf toi et les codes VIP, passera en invité.';
  const here = without
    ? `En ce moment, ${without} ${without > 1 ? 'personnes en ligne n’ont ni lien ni code VIP : elles passeront' : 'personne en ligne n’a ni lien ni code VIP : elle passera'} en invité.`
    : 'En ce moment, personne en ligne n’est sans lien ni code VIP.';
  const kept = vips ? `\n${vips} ${vips > 1 ? 'personnes ont un code VIP sans lien : elles gardent' : 'personne a un code VIP sans lien : elle garde'} la main.` : '';
  return [
    'Passer sur invitation',
    `Seuls les navigateurs entrés avec un lien personnel ou un code VIP, et toi, pourront demander, voter, écrire ou jouer des sons. Les autres verront et entendront tout, sans rien toucher.\n\n${holders}\n${here}${kept}`,
    'Passer sur invitation',
  ];
}

$('admin-mode').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const next = roomMode === 'invite' ? 'open' : 'invite';
  button.disabled = true;
  try {
    // Counted now, for the question to say who it would leave watching.
    const view = await api('/api/people');
    button.disabled = false;
    if (!(await confirmAction(...switchQuestion(next, view)))) return;
    button.disabled = true;
    await api('/api/people', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: next }),
    });
  } catch (err) {
    if (!handleGate(err)) toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
  refreshQueue();
});

// --- The admin's tabs and the sounds of the board -----------------------------------
// The admin's dialog shows one tab at a time: the room, the sounds they add to the
// soundboard, who may act, and the journal. The tab last opened is kept in this browser.

const ADMIN_TAB_KEY = 'sr_admin_tab';

function selectAdmin(name) {
  const card = $('pane-admin');
  if (!card.querySelector(`.admin-panel[data-panel="${name}"]`)) name = 'room';
  card.dataset.admin = name;
  storage.set(ADMIN_TAB_KEY, name);
  for (const tab of card.querySelectorAll('.admin-tabs button')) tab.setAttribute('aria-pressed', String(tab.dataset.admin === name));
  for (const panel of card.querySelectorAll('.admin-panel')) panel.hidden = panel.dataset.panel !== name;
  if (name === 'board' && $('admin-dialog').open) loadBoard();
}
selectAdmin(storage.get(ADMIN_TAB_KEY) || 'room');

// What the server says of the board: its limits, and the sounds, [{ id, label, emoji, size, durationMs }].
let board = { sounds: [], max: 24, maxBytes: 300_000, maxMs: 8000 };
// The file chosen to add: { data, durationMs, url }, once the page could hear it.
let boardPick = null;
let boardSending = false;
// A sound of the board listened to here, in the admin's card only.
let boardHearing = null;

async function loadBoard() {
  try {
    board = await api('/api/board');
    renderBoard();
  } catch (err) {
    if (!handleGate(err)) showBoardError(err.message);
  }
}

function showBoardError(message) {
  const error = $('board-error');
  error.hidden = !message;
  setText(error, message || '');
}

const kilobytes = (bytes) => `${Math.max(1, Math.round(bytes / 1000))} Ko`;
const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function renderBoard() {
  const { sounds, max, maxBytes, maxMs } = board;
  const full = sounds.length >= max;
  setText(
    $('board-hint'),
    full
      ? `La boîte est pleine : ${max} sons au plus. Retires-en un pour en ajouter un autre.`
      : `MP3, M4A, OGG ou WAV, ${maxMs / 1000} secondes et ${kilobytes(maxBytes)} au plus. Tout le monde pourra le jouer, avec les mêmes attentes que les autres sons. ${sounds.length}/${max}.`,
  );
  $('board-file').disabled = full;
  updateBoardForm();
  $('board-empty').hidden = sounds.length > 0;
  setText($('board-tab-count'), sounds.length ? String(sounds.length) : '');
  $('board-list').replaceChildren(...sounds.map((sound, index) => boardRow(sound, index, sounds.length)));
}

function smallButton(text, label, onClick, className = 'board-act') {
  const button = el('button', className, text);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

/** One sound of the board in the admin's card: hear it, rename it, move it, take it off. */
function boardRow(sound, index, count) {
  const row = el('li', 'board-row');
  const emoji = el('span', 'board-row-emoji', sound.emoji);
  const name = el('span', 'board-row-name', sound.label);
  const meta = el('span', 'board-row-meta', `${seconds(sound.durationMs)} · ${kilobytes(sound.size)}`);
  const text = el('span', 'board-row-text');
  text.append(name, meta);
  const actions = el('span', 'board-row-actions');
  actions.append(
    smallButton('▶', `Écouter « ${sound.label} »`, () => hearBoardSound(sound.id)),
    smallButton('↑', `Monter « ${sound.label} »`, () => boardChange({ move: { id: sound.id, to: index - 1 } })),
    smallButton('↓', `Descendre « ${sound.label} »`, () => boardChange({ move: { id: sound.id, to: index + 1 } })),
    smallButton('✎', `Renommer « ${sound.label} »`, () => renameBoardSound(row, sound)),
    smallButton('✕', `Retirer « ${sound.label} »`, () => removeBoardSound(sound), 'board-act remove'),
  );
  const [, up, down] = actions.children;
  up.disabled = index === 0;
  down.disabled = index === count - 1;
  row.append(emoji, text, actions);
  return row;
}

/** Plays a sound of the board here only, from its file. */
async function hearBoardSound(id) {
  try {
    boardHearing?.pause();
    const res = await boardFile(id);
    if (!res.ok) throw new Error();
    const url = URL.createObjectURL(await res.blob());
    boardHearing = new Audio(url);
    boardHearing.addEventListener('ended', () => URL.revokeObjectURL(url), { once: true });
    await boardHearing.play();
  } catch {
    showBoardError('Impossible d’écouter ce son pour l’instant.');
  }
}

/** Sends one change of the board; the answer brings the board as it is then. */
async function boardChange(body, button = null) {
  if (button) button.disabled = true;
  showBoardError('');
  try {
    board = await api('/api/board', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    renderBoard();
    refreshQueue();
    return true;
  } catch (err) {
    if (!handleGate(err)) showBoardError(err.message);
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

/** The name and the emoji of a sound, changed in its row: Enter keeps them, Escape leaves them. */
function renameBoardSound(row, sound) {
  const form = el('form', 'board-rename');
  const emoji = el('input', 'board-emoji');
  emoji.value = sound.emoji;
  emoji.maxLength = 16;
  emoji.setAttribute('aria-label', 'Emoji du son');
  const name = el('input', 'board-label');
  name.value = sound.label;
  name.maxLength = 24;
  name.required = true;
  name.setAttribute('aria-label', 'Nom du son');
  const save = el('button', 'admin-button', 'OK');
  save.type = 'submit';
  form.append(emoji, name, save);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (await boardChange({ rename: { id: sound.id, label: name.value, emoji: emoji.value } }, save)) return;
  });
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    renderBoard();
  });
  row.querySelector('.board-row-text').replaceWith(form);
  name.focus();
  name.select();
}

async function removeBoardSound(sound) {
  const sure = await confirmAction('Retirer ce son', `« ${sound.label} » disparaîtra de la boîte de tout le monde. Pour le remettre, il faudra l’ajouter de nouveau.`, 'Retirer');
  if (sure) boardChange({ remove: sound.id });
}

function updateBoardForm() {
  const ready = Boolean(boardPick) && Boolean($('board-label').value.trim()) && board.sounds.length < board.max;
  $('board-add').disabled = !ready || boardSending;
  $('board-try').disabled = !boardPick;
}

/** The file chosen: the page hears it first, to know how long it lasts and that it plays here. */
$('board-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  boardPick = null;
  showBoardError('');
  setText($('board-file-name'), file ? file.name : 'Choisir un fichier son');
  updateBoardForm();
  if (!file) return;
  if (file.size > board.maxBytes) {
    showBoardError(`Ce fichier pèse ${kilobytes(file.size)} : ${kilobytes(board.maxBytes)} au plus. Coupe-le, ou exporte-le moins lourd.`);
    return;
  }
  const bytes = await file.arrayBuffer();
  let durationMs = 0;
  try {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    const context = new Context();
    try {
      durationMs = Math.round((await context.decodeAudioData(bytes.slice(0))).duration * 1000);
    } finally {
      context.close?.();
    }
  } catch {
    showBoardError('Ce navigateur n’arrive pas à lire ce fichier : essaie un MP3 ou un WAV.');
    return;
  }
  if (durationMs > board.maxMs) {
    showBoardError(`Ce son dure ${seconds(durationMs)} : ${board.maxMs / 1000} secondes au plus.`);
    return;
  }
  let binary = '';
  const view = new Uint8Array(bytes);
  for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  boardPick = { data: btoa(binary), durationMs, url: URL.createObjectURL(file) };
  // Its name, when none was typed: the file's, without what comes after the dot.
  if (!$('board-label').value.trim()) $('board-label').value = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 24);
  updateBoardForm();
});
$('board-label').addEventListener('input', updateBoardForm);
$('board-try').addEventListener('click', () => {
  if (!boardPick) return;
  boardHearing?.pause();
  boardHearing = new Audio(boardPick.url);
  boardHearing.play().catch(() => showBoardError('Impossible d’écouter ce fichier ici.'));
});
$('board-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!boardPick || boardSending) return;
  boardSending = true;
  updateBoardForm();
  const added = await boardChange({
    add: { label: $('board-label').value, emoji: $('board-emoji').value, data: boardPick.data, durationMs: boardPick.durationMs },
  });
  boardSending = false;
  if (added) {
    URL.revokeObjectURL(boardPick.url);
    boardPick = null;
    $('board-form').reset();
    setText($('board-file-name'), 'Choisir un fichier son');
    toast('Son ajouté : il est dans la boîte de tout le monde.');
  }
  updateBoardForm();
});

// --- The chat --------------------------------------------------------------------
// One line at a time for the whole room, with the name and the colour of whoever
// wrote it. Plain text only: a message is never read as markup. The server
// keeps the latest fifty; the page asks only for those it does not have.

const CHAT_MAX = 200;
// A message is said in a bubble by its author's character, cut to this length.
const BUBBLE_MAX = 40;
// The tabs of a phone, upright or on its side: the same query as style.css.
const narrow = matchMedia('(max-width: 859.98px), (max-height: 499.98px)');
// Where the cards stand in three columns, the chat among them: style.css, "Three columns".
const gridded = matchMedia('(min-width: 1200px)');
// A mouse or a trackpad: a computer, not a phone.
const finePointer = matchMedia('(hover: hover) and (pointer: fine)');

// --- The soundboard and the options as menus ------------------------------------------
// Each button opens one panel above the page, under the button. Below 860px the
// soundboard is an ordinary card behind its tab, and its button is hidden.
const POPS = [
  { button: $('pop-sound'), panel: $('pane-sounds') },
  { button: $('menu-button'), panel: $('menu') },
];

let soundFlash = 0;
function flashSoundButton(person) {
  const button = $('pop-sound');
  button.style.setProperty('--hit', portrait(person).style.color);
  button.classList.add('flash');
  clearTimeout(soundFlash);
  soundFlash = setTimeout(() => button.classList.remove('flash'), 700);
}

function closePops(except = null) {
  for (const pop of POPS) {
    if (pop === except) continue;
    pop.panel.classList.remove('open');
    pop.button.setAttribute('aria-expanded', 'false');
  }
}

function openPop(pop) {
  closePops(pop);
  pop.panel.classList.add('open');
  pop.button.setAttribute('aria-expanded', 'true');
  // Under the button, its right edge on the button's, and never off the screen.
  const at = pop.button.getBoundingClientRect();
  const width = pop.panel.offsetWidth;
  pop.panel.style.top = `${Math.round(at.bottom + 8)}px`;
  pop.panel.style.left = `${Math.round(Math.max(8, Math.min(at.right - width, innerWidth - width - 8)))}px`;
}

for (const pop of POPS) {
  pop.button.addEventListener('click', () => (pop.panel.classList.contains('open') ? closePops() : openPop(pop)));
}
// A choice in the menu puts it away.
$('menu').addEventListener('click', (event) => {
  if (event.target.closest('button')) closePops();
});
document.addEventListener('pointerdown', (event) => {
  if (!POPS.some((pop) => pop.panel.contains(event.target) || pop.button.contains(event.target))) closePops();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const open = POPS.find((pop) => pop.panel.classList.contains('open'));
  if (!open) return;
  closePops();
  open.button.focus();
});
// The panels are placed once: a scroll or a resize puts them away rather than leave them adrift.
addEventListener('resize', () => closePops());
addEventListener('scroll', (event) => {
  if (!POPS.some((pop) => pop.panel.contains(event.target))) closePops();
}, { capture: true, passive: true });
// The dock of the chat, open or closed: this browser's choice.
const CHAT_DOCK_KEY = 'sr_chat';
// Wide enough for the open dock to stand beside the page without covering it.
const roomy = matchMedia('(min-width: 1720px)');

/** Whether the list of messages is scrolled down to its end, or near enough. */
function chatAtEnd() {
  const list = $('chat-list');
  return list.scrollHeight - list.scrollTop - list.clientHeight < 24;
}

function chatToEnd() {
  const list = $('chat-list');
  list.scrollTop = list.scrollHeight;
}

/** One message: { id, at, who, text, admin }, `who` being { key, name, you, avatar }. */
function chatLine({ id, at, who, text, admin }) {
  const line = el('li', who.you ? 'chat-line mine' : 'chat-line');
  line.dataset.id = String(id);
  // The author's character, then a bubble under their name and the time.
  const face = portrait(who);
  const avatar = el('span', 'chat-avatar');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.style.color = face.style.color;
  avatar.append(face);
  const main = el('div', 'chat-main');
  const meta = el('p', 'chat-meta');
  const by = el('span', who.you ? 'actor sr-only' : 'actor', who.name || 'Anonyme');
  by.style.color = face.style.color;
  if (who.you) by.append(' (toi)');
  meta.append(by);
  const real = realName(who);
  if (real && !who.you) meta.append(real);
  if (admin) meta.append(adminMark());
  meta.append(el('time', 'when', clock(at)));
  main.append(meta, el('p', 'chat-bubble', text));
  line.append(avatar, main);
  if (asAdmin()) {
    const erase = el('button', 'chat-erase', '✕');
    erase.type = 'button';
    erase.title = 'Effacer ce message';
    erase.setAttribute('aria-label', `Effacer le message de ${who.name || 'Anonyme'}`);
    erase.addEventListener('click', () => adminAction({ erase: id }, erase));
    line.append(erase);
  }
  return line;
}

/**
 * What the server says of the chat: { messages, ids }, the messages this page
 * does not have yet and the ids of all those the server keeps. Those it no
 * longer keeps go; the new ones come at the end, each one said in a bubble by
 * its author's character, and a dot lights up on the tab of the chat when it
 * is not on screen.
 */
function renderChat(chat) {
  if (!chat) return;
  const list = $('chat-list');
  const kept = new Set(chat.ids);
  const follow = chatFollows;
  for (const id of [...chatMessages.keys()]) {
    if (kept.has(id)) continue;
    chatMessages.delete(id);
    list.querySelector(`[data-id="${id}"]`)?.remove();
  }
  const latest = Math.max(0, ...chatMessages.keys());
  let fresh = chat.messages.filter((message) => kept.has(message.id) && !chatMessages.has(message.id));
  fresh.sort((a, b) => a.id - b.id);
  for (const message of fresh) chatMessages.set(message.id, message);
  chatSince = Math.max(chatSince, ...chat.ids);
  if (chatAsAdmin !== asAdmin() || (fresh.length && fresh[0].id < latest)) {
    // The erase buttons come or go, or a message belongs before others: all of it is drawn again.
    chatAsAdmin = asAdmin();
    list.replaceChildren(...[...chatMessages.values()].sort((a, b) => a.id - b.id).map(chatLine));
  } else {
    // Only the new ones are added, for a screen reader to read out only them.
    list.append(...fresh.map(chatLine));
  }
  $('chat-empty').hidden = chatMessages.size > 0;
  if (follow) chatToEnd();
  if (!chatOpened) {
    // What was written before this page opened is not news. What comes next is read out.
    chatOpened = true;
    list.setAttribute('aria-live', 'polite');
    fresh = [];
  }
  for (const { who, text } of fresh) {
    speakAs(who.key, [...text].length > BUBBLE_MAX ? `${[...text].slice(0, BUBBLE_MAX - 1).join('').trimEnd()}…` : text);
  }
  const news = fresh.filter(({ who }) => !who.you).length;
  if (news && !chatInSight()) {
    chatUnread += news;
    $('chat-dot').hidden = false;
    $('chat-tab').setAttribute('aria-label', 'Chat, nouveaux messages');
    $('chat-count').textContent = chatUnread > 9 ? '9+' : String(chatUnread);
    $('chat-count').hidden = false;
    $('chat-tab-count').textContent = $('chat-count').textContent;
    $('chat-tab-count').hidden = false;
    $('chat-chip').setAttribute('aria-label', `Chat, ${chatUnread} ${chatUnread > 1 ? 'nouveaux messages' : 'nouveau message'}`);
  }
}

/** Whether the messages are on screen: behind their tab on a phone, in their open dock on a wide screen. */
function chatInSight() {
  if (narrow.matches) return $('panes').dataset.tab === 'chat';
  // The grid of a wide screen has the chat in the card of the queue, when its tab is picked.
  if (gridded.matches) {
    return $('view-main').dataset.right === 'chat' && !('foldRight' in $('view-main').dataset);
  }
  return $('view-main').dataset.chat === 'open';
}

/**
 * Opens or closes the dock of the chat, on a wide screen. The choice is kept
 * in this browser; until one is made, the dock is open where the screen has
 * room for it beside the page.
 */
function dockChat(open, { keep = true, focus = false } = {}) {
  if (open) $('view-main').dataset.chat = 'open';
  else delete $('view-main').dataset.chat;
  $('chat-chip').setAttribute('aria-expanded', String(open));
  if (keep) storage.set(CHAT_DOCK_KEY, open ? 'open' : 'closed');
  if (!open) return;
  readChat();
  if (focus) $('chat-input').focus();
}

/** The tab of the chat is chosen: its dot goes out, and the list shows the latest message. */
function readChat() {
  chatUnread = 0;
  $('chat-dot').hidden = true;
  $('chat-tab').removeAttribute('aria-label');
  $('chat-count').hidden = true;
  $('chat-tab-count').hidden = true;
  $('chat-chip').removeAttribute('aria-label');
  chatFollows = true;
  chatToEnd();
}

/** Sends what is in the field to the whole room. */
async function sendChat() {
  const input = $('chat-input');
  const text = input.value.replace(/\s+/g, ' ').trim();
  if (!text) return;
  if (!hasName()) {
    askName();
    return;
  }
  const button = $('chat-send');
  button.disabled = true;
  try {
    await api('/api/queue', {
      method: 'POST',
      // The look goes along: a name chosen a moment ago counts at once.
      headers: { 'content-type': 'application/json', ...avatarHeader() },
      body: JSON.stringify({ chat: [...text].slice(0, CHAT_MAX).join('') }),
    });
    input.value = '';
    // One's own message is shown, at the end of the list, whatever was being read.
    chatFollows = true;
    refreshSoon();
  } catch (err) {
    if (handleGate(err)) return;
    if (err.code === 'no_name') askName();
    toast(err.message, 'error');
  } finally {
    button.disabled = false;
  }
}

// --- A name on the first visit -------------------------------------------------
// The others see who asks for what, who says what in the chat: a browser that has
// no name yet is asked for one before anything else, and the dialog does not
// close without it. The name goes into the avatar, as the editor saves it.

const nameDialog = $('name-dialog');
const NAME_LEAD = $('name-lead').textContent;

/**
 * Opens the dialog that asks for a name, when it is not open already.
 * `proposed` is the first name the admin gave this person, when they came
 * with their personal link: it is in the field, for them to keep or change.
 */
function askName(proposed = '') {
  if (nameDialog.open) return;
  $('name-preview').replaceChildren(myPortrait());
  $('name-error').hidden = true;
  $('name-input').removeAttribute('aria-invalid');
  // Offered, and ticked, to whoever does not listen yet.
  $('name-listen-row').hidden = listening().on;
  const name = plainName(proposed);
  if (name && !$('name-input').value) $('name-input').value = name;
  $('name-lead').textContent = name
    ? `L’admin a noté ton prénom, ${name}. Garde-le comme pseudo ou choisis-en un autre : il s’affiche au-dessus de ton personnage, dans la file et dans le chat.`
    : NAME_LEAD;
  nameDialog.showModal();
  $('name-input').focus();
  if (name) $('name-input').select();
}

$('name-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = plainName($('name-input').value);
  if (!name) {
    $('name-error').textContent = 'Il faut un pseudo d’au moins un caractère (pas seulement des espaces).';
    $('name-error').hidden = false;
    $('name-input').setAttribute('aria-invalid', 'true');
    $('name-input').focus();
    return;
  }
  nameMe(name);
  // This press is the gesture a browser asks for before it plays a sound.
  if ($('name-listen').checked && !listening().on) toggleListening();
  nameDialog.close();
  // On a computer, the search is next: the field is ready. A phone would open its keyboard.
  if (finePointer.matches) $('q').focus();
});
// Escape does not close it, and should a browser close it all the same, it opens again.
nameDialog.addEventListener('cancel', (event) => event.preventDefault());
nameDialog.addEventListener('close', () => {
  if (!hasName()) setTimeout(askName);
});

// --- The personal link, pasted ---------------------------------------------------
// A personal link is opened once in a browser, which the server then knows by its
// cookie. An installed app does not always share that: on an iPhone it starts
// with nothing, and a link never opens in it. So whoever the server does not
// know by a link can paste theirs: in the installed app, and as a guest.

const linkDialog = $('link-dialog');
const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches || navigator.standalone === true;

/** Shows where a link is pasted: `known` once the server knows this browser by one, `lost` why the last one stopped counting. */
function renderLinkEntry(known, guest, lost = '') {
  $('link-button').hidden = known || !(installed || guest);
  // A link the admin turned off: pasting it again changes nothing.
  $('guest-link').hidden = lost === 'revoked';
}

function askLink() {
  if (linkDialog.open) return;
  $('link-input').value = '';
  $('link-error').hidden = true;
  $('link-input').removeAttribute('aria-invalid');
  linkDialog.showModal();
  $('link-input').focus();
}

$('link-button').addEventListener('click', askLink);
$('guest-link').addEventListener('click', askLink);
$('link-cancel').addEventListener('click', () => linkDialog.close());
$('link-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const code = personalCode($('link-input').value);
  if (!code) {
    $('link-error').textContent = 'Ce n’est pas un lien personnel : il finit par ?k= suivi de cinq groupes de quatre caractères.';
    $('link-error').hidden = false;
    $('link-input').setAttribute('aria-invalid', 'true');
    $('link-input').focus();
    return;
  }
  // Shown to the server like the link of the address bar: it answers at the next look.
  personCode = code;
  storage.set('sr_key', code);
  linkPasted = true;
  linkDialog.close();
  refreshSoon();
});

$('chat-form').addEventListener('submit', (event) => {
  event.preventDefault();
  sendChat();
});
$('chat-chip').addEventListener('click', () => {
  dockChat($('view-main').dataset.chat !== 'open', { focus: true });
});
dockChat(storage.get(CHAT_DOCK_KEY) ? storage.get(CHAT_DOCK_KEY) === 'open' : roomy.matches, { keep: false });
$('chat-list').addEventListener(
  'scroll',
  () => {
    chatFollows = chatAtEnd();
  },
  { passive: true },
);

// --- Wiring ------------------------------------------------------------------

// Sent, not typed: a link of a playlist pasted in the field is not looked for as a title.
$('search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  submitSearch();
});

$('results-back').addEventListener('click', () => {
  searchAbort?.abort();
  searchAbort = null;
  $('q').value = '';
  $('status').textContent = '';
  renderResults([]);
  showLeft('playlists');
  if (finePointer.matches) $('q').focus();
});

setUpAvatars({
  // A new look is sent with the next poll: do not wait for it.
  changed: refreshQueue,
  give: (key, emoji) => express('gift', emoji, key),
  jail: voteJail,
  gifted: (name, emoji) => toast(`${name || 'Quelqu’un'} t’envoie ${emoji}`),
  sounded: lightPad,
});

setUpSounds();
setUpScenery();
setUpSpots([...SPOTS, ...eggSpots({ api, toast })]);
// A trial: …/?pixi draws the rooftop with PixiJS, in one canvas (pixi/roof.js), for the rest of
// the session; …/?pixi=off stops it, &fps=30 caps its frame rate. Without it, none of it loads.
try {
  const asked = new URLSearchParams(location.search);
  if (asked.has('pixi')) sessionStorage.setItem('sr_pixi', asked.get('pixi') === 'off' ? '' : asked.get('fps') || 'on');
  const pixi = sessionStorage.getItem('sr_pixi');
  if (pixi) import('./pixi/roof.js').then((roof) => roof.follow({ fps: Number(pixi) || 0 }));
} catch {}
setUpMap(travelTo);
setUpSecret({ api, toast });
setUpLyrics({ api });
$('map-button').addEventListener('click', openMap);

// A screen left in scenery mode comes back in it, without showing the page first.
// Should the setup or the code screen come up instead, `show` brings the page back.
setScene(sceneWanted);
$('scene-button').addEventListener('click', () => chooseScene(!sceneOn));

/** The admin's switch between their view and everyone's: shown to them only, lit while they look as everyone. */
function renderView() {
  const button = $('view-button');
  setAttr(button, 'aria-pressed', String(classicView));
  setText(button.querySelector('span'), 'Vue de tous');
  button.title = classicView ? 'Tu vois la page comme tout le monde : retrouver tes commandes d’admin' : 'Voir la page comme tout le monde';
}

$('view-button').addEventListener('click', () => {
  classicView = !classicView;
  storage.set(VIEW_KEY, classicView ? 'classic' : '');
  renderView();
  refreshQueue();
});
// The other ways out: Escape, and a click or a tap anywhere on the scene. Both
// listen first, to leave alone what is open over the scene: a first Escape or a
// click elsewhere only closes the choice of gifts.
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape' && sceneOn && $('gift-picker').hidden && !$('map-dialog').open && !$('name-dialog').open && !lyricsDialog.open && !adminDialog.open && !POPS.some((pop) => pop.panel.classList.contains('open'))) {
      chooseScene(false);
    }
  },
  true,
);
document.addEventListener(
  'click',
  (event) => {
    if (!sceneOn || !$('gift-picker').hidden) return;
    if (!event.target.closest('button, a, .gift-picker, .walker, dialog')) chooseScene(false);
  },
  true,
);
document.addEventListener('pointermove', () => idle(sceneOn), { passive: true });

$('skip').addEventListener('click', voteSkip);
$('pause').addEventListener('click', togglePause);
$('listen').addEventListener('click', toggleListening);
$('volume-slider').addEventListener('input', (event) => setVolume(event.target.value));
setUpPlayer(renderListening);

for (const tab of document.querySelectorAll('.tabs button')) {
  tab.addEventListener('click', () => selectTab(tab.dataset.tab));
}

// Three columns: each side holds two cards that take turns. The search and the queue
// on the left, the chat and the lyrics on the right; which of them shows is set here.
function selectSide(side, name) {
  const view = $('view-main');
  view.dataset[side] = name;
  for (const tab of document.querySelectorAll(`.${side}-tabs button`)) {
    tab.setAttribute('aria-pressed', String(tab.dataset[side] === name));
  }
  if (side === 'right' && name === 'chat') {
    readChat();
    if (finePointer.matches) $('chat-input').focus();
  }
}
$('view-main').dataset.left = 'search';
$('view-main').dataset.right = 'chat';
for (const side of ['left', 'right']) {
  for (const tab of document.querySelectorAll(`.${side}-tabs button`)) {
    tab.addEventListener('click', () => selectSide(side, tab.dataset[side]));
  }
}

// Three columns: each side card folds away to its edge; the choice is kept in this browser.
for (const side of ['left', 'right']) {
  const key = `sr_fold_${side}`;
  const attr = side === 'left' ? 'foldLeft' : 'foldRight';
  const handle = $(`fold-${side}`);
  const panes = (side === 'left' ? ['pane-search', 'pane-queue'] : ['pane-chat', 'pane-lyrics']).map($);
  const fold = (folded) => {
    if (folded) $('view-main').dataset[attr] = '';
    else delete $('view-main').dataset[attr];
    handle.setAttribute('aria-expanded', String(!folded));
    handle.setAttribute('aria-label', `${folded ? 'Déplier' : 'Replier'} la colonne de ${side === 'left' ? 'gauche' : 'droite'}`);
    for (const pane of panes) pane.inert = folded && gridded.matches;
    if (!folded && side === 'right' && $('view-main').dataset.right === 'chat') readChat();
  };
  fold(storage.get(key) === '1');
  handle.addEventListener('click', () => {
    const folded = !(attr in $('view-main').dataset);
    storage.set(key, folded ? '1' : '0');
    fold(folded);
  });
  gridded.addEventListener('change', () => fold(attr in $('view-main').dataset));
}

// The admin's card opens in a dialog, from the menu at the top, on the tab last opened.
const adminDialog = $('admin-dialog');
$('admin-button').addEventListener('click', () => {
  adminDialog.showModal();
  if ($('pane-admin').dataset.admin === 'board') loadBoard();
});
for (const tab of document.querySelectorAll('.admin-tabs button')) {
  tab.addEventListener('click', () => selectAdmin(tab.dataset.admin));
}
$('admin-close').addEventListener('click', () => adminDialog.close());
adminDialog.addEventListener('click', (event) => {
  if (event.target === adminDialog) adminDialog.close();
});

// The lyrics: on three columns they have their card, in place of the chat; elsewhere
// they open in a dialog. The one list of lyrics.js goes where it shows.
const lyricsDialog = $('lyrics-dialog');
function homeLyrics() {
  (gridded.matches ? $('pane-lyrics') : lyricsDialog).append(lyricsPanel());
  if (gridded.matches && lyricsDialog.open) lyricsDialog.close();
}
homeLyrics();
gridded.addEventListener('change', homeLyrics);
$('lyrics-button').addEventListener('click', () => {
  if (!gridded.matches) return lyricsDialog.showModal();
  if ('foldRight' in $('view-main').dataset) $('fold-right').click();
  selectSide('right', 'lyrics');
});
$('lyrics-close').addEventListener('click', () => lyricsDialog.close());
lyricsDialog.addEventListener('click', (event) => {
  if (event.target === lyricsDialog) lyricsDialog.close();
});

$('code-form').addEventListener('submit', (event) => {
  event.preventDefault();
  accessCode = $('code-input').value.trim();
  storage.set('sr_code', accessCode);
  refreshQueue();
});

setInterval(tickProgress, 1000);
// The bar changes width with the window, and when it moves into the ident of
// scenery mode and back: the fill is put again at the same share, at once.
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width === barWidth) return;
  barWidth = entry.contentRect.width;
  jumpFill(placeFill);
}).observe($('progress-bar'));

// Keep "now playing" and the people fresh while the page is on screen, and
// the music in step with the server while this browser plays it.
function planPoll() {
  clearTimeout(pollTimer);
  const away = document.visibilityState !== 'visible' && !listening().on;
  pollTimer = setTimeout(
    async () => {
      if (currentView === 'main') await refreshQueue();
      planPoll();
    },
    loading ? LOADING_POLL_MS : away ? AWAY_POLL_MS : Date.now() < livelyUntil && !streamUp ? LIVELY_POLL_MS : POLL_MS,
  );
}

/** Someone has just reacted: look more often for a while, unless the server says when. */
function stayLively() {
  livelyUntil = Date.now() + LIVELY_FOR_MS;
  planPoll();
}

/** Asks for the room now, one ask at a time: what comes in meanwhile makes one more after it. */
function refreshSoon() {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = refreshQueue().finally(() => {
    refreshing = null;
    if (refreshAgain) {
      refreshAgain = false;
      refreshSoon();
    }
  });
}

/**
 * Keeps a stream open from the server while the page is on screen: it says
 * when something happens in the room, and the page asks for it at once,
 * instead of at its next poll. A stream that fails is tried again later.
 */
async function listenToRoom() {
  clearTimeout(streamTimer);
  if (roomStream || noStream || currentView !== 'main' || document.visibilityState !== 'visible') return;
  if (!window.ReadableStream || !window.TextDecoder) return;
  const controller = new AbortController();
  roomStream = controller;
  try {
    const res = await fetch('/api/events', {
      headers: { 'x-access-code': encodeURIComponent(accessCode) },
      signal: controller.signal,
    });
    if (res.status === 404) noStream = true;
    if (!res.ok || !res.body) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!streamUp) {
        // Lines come through: no need to look often any more, and what was missed is asked for now.
        streamUp = true;
        streamRetry = STREAM_RETRY_MS;
        planPoll();
        refreshSoon();
      }
      text += decoder.decode(value, { stream: true });
      const events = text.split('\n\n');
      text = events.pop();
      if (events.some((event) => /^data:/m.test(event))) refreshSoon();
    }
  } catch {
    // The network, or the page closed it: see below.
  } finally {
    if (roomStream === controller) roomStream = null;
    if (streamUp) {
      streamUp = false;
      planPoll();
    }
    if (!controller.signal.aborted && !noStream) {
      streamTimer = setTimeout(listenToRoom, streamRetry);
      streamRetry = Math.min(STREAM_RETRY_MAX_MS, streamRetry * 2);
    }
  }
}

/** Off screen, the page needs no stream: it closes it, and opens one again when it shows. */
function stopListening() {
  clearTimeout(streamTimer);
  roomStream?.abort();
  roomStream = null;
}

planPoll();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (currentView === 'main') refreshQueue();
    listenToRoom();
  } else {
    stopListening();
  }
  planPoll();
});

refreshQueue();

// The page installs as an app (manifest.webmanifest, sw.js). The service
// worker only keeps the page for when the network is gone; the browsers that
// offer to install the page say so with beforeinstallprompt, and the button
// then shows. Safari has no such offer: there it is Share > Add to Home Screen.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

let installOffer = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installOffer = event;
  $('install-button').hidden = false;
});
$('install-button').addEventListener('click', async () => {
  if (!installOffer) return;
  installOffer.prompt();
  await installOffer.userChoice.catch(() => null);
  installOffer = null;
  $('install-button').hidden = true;
});
window.addEventListener('appinstalled', () => {
  installOffer = null;
  $('install-button').hidden = true;
  toast('Song request est installée : elle s’ouvre depuis ton écran d’accueil.');
});
