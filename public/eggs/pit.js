// The two robots that box in the ring of the pit, on the page's side: a spot
// over each one, that bets on it for the round in progress. The server keeps
// the bets and tosses the coin (lib/eggs/pit.js); this page plays its answer
// (pit.css): when the round of its owner's bet is over, the winner raises its
// arm in its corner, the other goes down for a few seconds, and the hologram
// over the ring stamps it K.O.
//
// While a bet stands, the page asks the server for the end of the round
// ({ peek: true }) when the bets were said to close, when the track shown
// changes, and when the music stops or starts again; and once when it comes
// to the pit, should something be left to tell from an earlier visit.
//
// The boxes of the spots play the fighters' own round (pit.css), so that they
// follow them to the middle of the ring and back. Both start when they are
// first drawn, which is not at the same moment for the scenery and for the
// spots: the boxes are put back in step with the fighters each time either
// starts again, and when the music stops or starts.

export const id = 'pit';
export const css = true;

// As long as the end of a round in pit.css.
const END_MS = 4500;
// How long after the time it was told the page asks again, for the server's clock to be past it.
const LATE_MS = 600;

const NAMES = { brute: 'le trapu', stilt: 'l’échassier' };
// A win, after the gloves: one of these, never twice in a row.
const CHEERS = [
  'Gagné ! La foule scande ton nom.',
  'Bien vu : ton robot n’a rien lâché.',
  'Encore gagné. Le bookmaker fait la grimace.',
  'Victoire ! Tu enjambes les cordes pour le féliciter.',
  'Gagné, et sans une égratignure.',
  'Ton champion te salue d’un coup de pince.',
];

let betting = false;
let timer = 0;
let ending = 0;
let lastCheer = '';

const capital = (text) => text[0].toUpperCase() + text.slice(1);

/** One of the cheers, not the last one. */
function cheer() {
  const left = CHEERS.filter((line) => line !== lastCheer);
  lastCheer = left[Math.floor(Math.random() * left.length)];
  return lastCheer;
}

/** The spots of the two robots, as spots.js takes them. */
export function spots({ ask, say }) {
  if (globalThis.document) watch(ask, say);
  const bet = (robot) => async () => answer(await ask({ robot }), ask, say);
  return [
    { id: 'pit-brute', place: 'pit', label: 'Le robot trapu', onPress: bet('brute') },
    { id: 'pit-stilt', place: 'pit', label: 'Le robot échassier', onPress: bet('stilt') },
  ];
}

/** Shows what the server told about this page's bet. */
function answer(told, ask, say) {
  const { outcome, robot, seconds } = told;
  if (outcome === 'bet') say(`Pari pris : tu es sur ${NAMES[robot]}.`);
  else if (outcome === 'already') say(`Tu as déjà misé sur ${NAMES[robot]}.`);
  else if (outcome === 'closed') say('Les paris sont fermés : rendez-vous à la prochaine reprise.');
  else if (outcome === 'result') return finish(told, say);
  if (outcome === 'bet' || outcome === 'already' || outcome === 'waiting') wait(ask, say, seconds);
  else if (outcome === 'none') stop();
}

/** A bet stands: the page asks again once its round may be over. */
function wait(ask, say, seconds) {
  betting = true;
  clearTimeout(timer);
  if (seconds) timer = setTimeout(() => peek(ask, say), seconds * 1000 + LATE_MS);
}

function stop() {
  betting = false;
  clearTimeout(timer);
}

/** Asks the server where this page's bet stands. */
async function peek(ask, say) {
  try {
    answer(await ask({ peek: true }), ask, say);
  } catch {
    // A guest, or a page that lost the server: nothing to show.
  }
}

/** The round is over: it is played in the ring when the page is there, and said. */
function finish({ robot, winner, prize }, say) {
  stop();
  if (document.documentElement.dataset.place === 'pit') playEnd(winner);
  const won = `${capital(NAMES[winner])} l’emporte`;
  if (prize === 'gloves') say(`${won} : une paire de gants de boxe pour toi !`);
  else if (prize === 'cheer') say(cheer());
  else if (robot !== winner) say(`${won}… et un gant perdu t’arrive en plein dans l’œil.`);
}

/** The winner raises its arm in its corner, the loser goes down, and the hologram stamps it. */
function playEnd(winner) {
  const set = document.querySelector('[data-set="pit"]');
  if (!set) return;
  const loser = winner === 'brute' ? 'stilt' : 'brute';
  clearTimeout(ending);
  set.querySelector(`.corner.${winner}`)?.setAttribute('data-pit-end', 'win');
  set.querySelector(`.corner.${loser}`)?.setAttribute('data-pit-end', 'down');
  for (const node of set.querySelectorAll('.pit-stamp')) node.remove();
  const stamp = (name, text) => {
    const node = document.createElement('b');
    node.className = `pit-stamp ${name}`;
    node.textContent = text;
    set.append(node);
    return node;
  };
  stamp(`pit-ko pit-on-${loser}`, 'K.O.');
  stamp(`pit-won pit-on-${winner}`, '');
  ending = setTimeout(() => {
    for (const node of set.querySelectorAll('[data-pit-end]')) node.removeAttribute('data-pit-end');
    for (const node of set.querySelectorAll('.pit-stamp')) node.remove();
  }, END_MS);
}

/** The animation of a fighter's round in the scenery, or undefined. */
function boutOf(robot) {
  const bot = document.querySelector(`[data-set="pit"] .${robot} .bot`);
  return bot?.getAnimations().find((one) => one.animationName === 'scene-pit-bout');
}

/** Puts the boxes of the spots where the fighters are in their round, and rests them when they rest. */
function align() {
  for (const robot of ['brute', 'stilt']) {
    const bout = boutOf(robot);
    for (const node of document.querySelectorAll(`.scene-spot[data-spot="pit-${robot}"]`)) {
      node.style.animationPlayState = bout?.playState === 'paused' ? 'paused' : '';
      if (bout?.currentTime == null) continue;
      for (const animation of node.getAnimations()) animation.currentTime = bout.currentTime;
    }
  }
}

/** Keeps the boxes in step, and asks for the end of the round when it may have come. */
function watch(ask, say) {
  const ours = (target) => target instanceof Element && target.matches('[data-set="pit"] .bot, .scene-spot[data-spot^="pit-"]');
  document.addEventListener('animationstart', (event) => ours(event.target) && align(), true);
  document.addEventListener('animationiteration', (event) => ours(event.target) && align(), true);
  const root = document.documentElement;
  let place = root.dataset.place;
  let music = root.dataset.music;
  // Each poll sets these again: only a change counts.
  new MutationObserver(() => {
    if (root.dataset.place === place && root.dataset.music === music) return;
    const arrived = root.dataset.place !== place && root.dataset.place === 'pit';
    place = root.dataset.place;
    music = root.dataset.music;
    align();
    if (betting || arrived) void peek(ask, say);
  }).observe(root, { attributeFilter: ['data-music', 'data-place'] });
  if (place === 'pit') void peek(ask, say);
  const now = document.getElementById('now');
  if (now) new MutationObserver(() => betting && peek(ask, say)).observe(now, { attributeFilter: ['data-shown'] });
}
