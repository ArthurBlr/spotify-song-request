// The cook of the noodle counter has a question for the curious. While the
// room is at his counter, he can be clicked: he asks, the server checks the
// answer (api/secret.js; the page never holds it), and a right one opens the
// back room under his kitchen to this browser, and to no other. The room
// itself, its drawing and its card table are only fetched on the way down
// (secret-room.js, secret.css): nobody else pays for them.
//
// While it is open to this browser, the map shows it its door too, by the
// noodle counter: the poll says so to this browser alone (`backRoom`, api/
// queue.js), and choosing the door takes this browser alone down, once the
// server has said it may (api/secret.js { below }).

import { placeApart } from './ui/page.js';

let api = null;
let toast = null;
let button = null;
let dialog = null;
let countdown = 0;
let busy = false;

// A browser that reloads the page while it is downstairs comes back downstairs.
const BELOW = 'sr_below';
const session = {
  get below() {
    try {
      return sessionStorage.getItem(BELOW) === '1';
    } catch {
      return false;
    }
  },
  set below(on) {
    try {
      if (on) sessionStorage.setItem(BELOW, '1');
      else sessionStorage.removeItem(BELOW);
    } catch {
      // Then a reload brings the page back upstairs.
    }
  },
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "4 min 05 s", for the time the cook keeps his back turned. */
function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = String(seconds % 60).padStart(minutes ? 2 : 1, '0');
  return minutes ? `${minutes} min ${rest} s` : `${rest} s`;
}

// --- The dialogue ---------------------------------------------------------------

function build() {
  dialog = el('dialog', 'card dialog cook-dialog');
  dialog.setAttribute('aria-labelledby', 'cook-title');
  const form = dialog.appendChild(el('form'));
  form.noValidate = true;
  const head = form.appendChild(el('div', 'cook-head'));
  head.appendChild(el('span', 'cook-face')).setAttribute('aria-hidden', 'true');
  const says = head.appendChild(el('div', 'cook-says'));
  const title = says.appendChild(el('h2', 'eyebrow', 'Le cuistot'));
  title.id = 'cook-title';
  const line = says.appendChild(el('p', 'cook-line'));
  line.id = 'cook-line';
  line.setAttribute('role', 'status');
  const question = form.appendChild(el('p', 'cook-question'));
  question.id = 'cook-question';
  const field = form.appendChild(el('label', 'field cook-field', 'Ta réponse'));
  const input = field.appendChild(el('input'));
  input.id = 'cook-answer';
  input.type = 'text';
  input.maxLength = 80;
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.enterKeyHint = 'send';
  input.placeholder = 'En un mot ou deux';
  input.setAttribute('aria-describedby', 'cook-question');
  const tries = form.appendChild(el('p', 'cook-tries'));
  tries.id = 'cook-tries';
  const row = form.appendChild(el('div', 'row'));
  const leave = row.appendChild(el('button', 'ghost', 'Laisser tomber'));
  leave.type = 'button';
  leave.id = 'cook-leave';
  leave.addEventListener('click', () => dialog.close());
  const send = row.appendChild(el('button', 'button', 'Répondre'));
  send.type = 'submit';
  send.id = 'cook-send';
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (dialog.dataset.state === 'open') void goDown();
    else if (dialog.dataset.state === 'question') void answer(input.value);
    else dialog.close();
  });
  dialog.addEventListener('close', () => clearInterval(countdown));
  document.body.append(dialog);
}

const part = (id) => dialog.querySelector(`#cook-${id}`);

/** Shows what the cook has for this browser: a question, his back, or the way down. */
function render(state) {
  clearInterval(countdown);
  const input = part('answer');
  const kind = state.open ? 'open' : state.wait ? 'wait' : state.question ? 'question' : 'closed';
  dialog.dataset.state = kind;
  // A wrong answer shakes the dialogue once (cook.css).
  dialog.classList.remove('wrong');
  if (state.right === false) {
    void dialog.offsetWidth;
    dialog.classList.add('wrong');
  }
  part('line').textContent = state.line ?? state.message ?? '';
  part('question').textContent = state.question ?? '';
  part('question').hidden = kind !== 'question';
  input.parentElement.hidden = kind !== 'question';
  part('tries').hidden = kind !== 'question' && kind !== 'wait';
  part('leave').hidden = kind === 'wait' || kind === 'closed';
  part('leave').textContent = kind === 'open' ? 'Plus tard' : 'Laisser tomber';
  part('send').textContent = kind === 'open' ? 'Descendre' : kind === 'question' ? 'Répondre' : 'Fermer';
  if (kind === 'question') {
    part('tries').textContent = state.tries > 1 ? `${state.tries} essais` : 'Dernier essai';
    input.value = '';
    input.focus();
  } else {
    part('send').focus();
  }
  if (kind === 'wait') {
    // The time left, counted down here; the server keeps the real one.
    const until = Date.now() + state.wait * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      part('tries').textContent = left ? `Il te tourne le dos : encore ${clock(left)}.` : 'Il se retourne. Tente ta chance.';
      if (!left) clearInterval(countdown);
    };
    tick();
    countdown = setInterval(tick, 1000);
  }
}

async function ask(options) {
  if (busy) return null;
  busy = true;
  dialog?.setAttribute('aria-busy', 'true');
  try {
    return await api('/api/secret', options);
  } catch (err) {
    // In jail, he says so himself; anything else is the page's business.
    if (err.code === 'jailed') return { message: err.message };
    if (dialog?.open) dialog.close();
    if (err.code !== 'bad_code' && err.code !== 'not_configured') toast(err.message, 'error');
    return null;
  } finally {
    busy = false;
    dialog?.removeAttribute('aria-busy');
  }
}

/** A click on the cook: straight down for who he knows, his question for the others. */
async function talk() {
  const state = await ask();
  if (!state) return;
  if (state.open) {
    placeApart(DOOR);
    toast(state.line);
    void goDown();
    return;
  }
  if (!dialog) build();
  render(state);
  if (!dialog.open) dialog.showModal();
}

async function answer(text) {
  if (!text.trim()) {
    part('answer').focus();
    return;
  }
  const state = await ask({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ answer: text.trim().slice(0, 80) }),
  });
  if (!state) return;
  // The door is on the map from now on, without waiting for the next poll.
  if (state.open) placeApart(DOOR);
  render(state);
}

// --- The way down ---------------------------------------------------------------

let room = null;
let down = false; // whether this page is down there now

async function goDown(sweep = true) {
  if (dialog?.open) dialog.close();
  try {
    room ??= await import('./secret-room.js');
    await room.enter({
      sweep,
      api,
      left: () => {
        down = false;
        session.below = false;
      },
    });
    down = true;
    session.below = true;
  } catch (err) {
    console.error(err);
    session.below = false;
    toast('L’escalier est encombré. Réessaie dans un instant.', 'error');
  }
}

/** Back up to the room, as « Remonter » does. */
function goUp() {
  if (down) room?.leave();
}

// --- Its door on the map ------------------------------------------------------------

/**
 * The door, by the noodle counter: the server is asked first, and a browser
 * the back room is not open to (any more) is turned back with its word.
 */
async function throughTheDoor() {
  if (down) return true;
  try {
    await api('/api/secret', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ below: true }),
    });
  } catch (err) {
    if (err.code === 'closed') placeApart(null);
    toast(err.message, 'error');
    return false;
  }
  await goDown();
  return down;
}

const DOOR = {
  key: 'backroom',
  x: 812,
  y: 448,
  name: 'Arrière-salle',
  to: 'dans l’arrière-salle',
  hour: 'Sous les nouilles',
  tint: '#ff4fa3',
  blurb: 'Le rideau du fond, l’escalier, et une table de blackjack.',
  icon: 'M6 21V4.5Q6 3 7.5 3h9Q18 3 18 4.5V21M3 21h18M14.5 11.5v1.5',
  ask: 'Descendre dans l’arrière-salle ?',
  action: 'Descendre',
  alone: 'Y descendre, sans emmener la salle',
  go: throughTheDoor,
  here: () => down,
  back: goUp,
};

/**
 * Follows what each poll says of the back room: the seconds it stays open
 * to this browser, 0 when it is not. Its door is on the map as long as it is
 * open; once it closes, a page still down there comes back up.
 */
export function followPass(seconds) {
  placeApart(seconds > 0 ? DOOR : null);
  if (!(seconds > 0)) goUp();
}

// --- His corner -------------------------------------------------------------------
// Where the screen has no kitchen, he stands in the corner of the floor, over
// the page (cook.css). He must not hide any of it: while the cards are behind
// him he ducks below the edge of the screen, and comes back up where the floor
// is clear, at the end of the page or beside a column too narrow to reach him.

// A card may pass this far under him: its border and padding, no control.
const CARD_EDGE = 16;

/** Whether the page, its header or its cards, is behind the cook's button. */
function crowded() {
  const spot = button.getBoundingClientRect();
  // Not at his counter, or not on this screen.
  if (!spot.width) return false;
  return [...document.querySelectorAll('.app > .top, #view-main')].some((node) => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && spot.left < box.right - CARD_EDGE && spot.right > box.left + CARD_EDGE && spot.top < box.bottom && spot.bottom > box.top;
  });
}

function watchCorner() {
  let frame = 0;
  const check = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      button.classList.toggle('aside', crowded());
    });
  };
  addEventListener('scroll', check, { passive: true });
  addEventListener('resize', check);
  // The cards change height (a tab, results, the queue), the room goes elsewhere,
  // the chat docks or the page goes into scenery mode.
  const main = document.getElementById('view-main');
  if (main) new ResizeObserver(check).observe(main);
  const changes = new MutationObserver(check);
  changes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-place', 'data-scene'] });
  if (main) changes.observe(main, { attributes: true, attributeFilter: ['data-chat', 'hidden'] });
  check();
}

/**
 * Sets the cook up: `api` is the page's way of asking the server, with its
 * access code; `toast` its way of saying a word at the bottom of the screen.
 */
export function setUpSecret(page) {
  ({ api, toast } = page);
  const sheet = document.head.appendChild(el('link'));
  sheet.rel = 'stylesheet';
  sheet.href = '/cook.css';

  // Over the cook in the drawing, and of his size: the scene itself takes no
  // click. cook.css keeps it away unless the room is at the noodle counter,
  // kitchen open; on a narrow screen, which has no kitchen, it draws him at the
  // end of his counter, in the corner of the floor.
  button = el('button', 'cook-hit');
  button.type = 'button';
  button.setAttribute('aria-label', 'Parler au cuistot');
  button.appendChild(el('i', 'cook-out')).setAttribute('aria-hidden', 'true');
  button.appendChild(el('span', 'cook-hint', 'Psst…')).setAttribute('aria-hidden', 'true');
  button.addEventListener('click', talk);
  (document.getElementById('crowd') ?? document.body.lastElementChild).before(button);
  watchCorner();

  // Escape closes his dialogue, and only that: scenery mode, which also listens
  // for it on the document, stays as it is.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && dialog?.open) event.stopPropagation();
    },
    true,
  );

  // Back downstairs after a reload, if the server still knows this browser.
  if (session.below) {
    void ask().then((state) => {
      if (state?.open) void goDown(false);
      else session.below = false;
    });
  }
}
