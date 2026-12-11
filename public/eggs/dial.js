// The tuner on the console of the pirate radio, on the page's side: two spots
// over it, its left half to turn the needle one step down the band, its right
// half one step up. The server keeps the needle and knows where the station of
// the day hides (lib/eggs/dial.js); this page moves the needle of the drawing
// to the step it is told, lights the signal of the tuner for how close it is
// (dial.css), and writes what comes through in a bubble over the tuner.

export const id = 'dial';
export const css = true;

// What comes through, for each level the server tells: one of these, never twice in a row.
const HEARD = {
  static: ['kshhh…', 'krrrsshhh…', 'pshhhhhh…', '…shhhk… krr…', 'fsssshhh…'],
  voice: ['kshh… on dirait une voix…', '…zzht… quelqu’un parle ?', 'kssh… « …ici… » …kshh…'],
  near: ['« …vous écoutez… » kshh… presque !', '« …Radio… » kshh… tout près…', 'Une voix, nette par moments… kssh…'],
};
const EDGE = 'Clac : la molette est en butée. ';
const FOUND = 'Tu as capté la station pirate : les antennes sont à toi.';
// As long as the bubble's animation in dial.css, and a jingle a little longer.
const BUBBLE_MS = 2600;
const JINGLE_MS = 5200;

let last = '';
let hide = 0;

/** One of the lines of `level`, not the last one shown. */
function heard(level) {
  const left = HEARD[level].filter((line) => line !== last);
  last = left[Math.floor(Math.random() * left.length)];
  return last;
}

/** The two halves of the tuner, as spots.js takes them. */
export function spots({ ask, say }) {
  const turn = (move) => async () => {
    const told = await ask({ move });
    if (!Number.isInteger(told.step) || !told.level) return;
    show(told.step, told.level);
    if (told.level === 'station') {
      speak(`♪ ${told.said}`, 'station', JINGLE_MS);
      if (told.found) say(FOUND);
    } else {
      speak(`${told.edge ? EDGE : ''}${heard(told.level)}`, told.level, BUBBLE_MS);
    }
  };
  return [
    { id: 'dial-down', place: 'radio', label: 'Le poste de la console, à gauche', onPress: turn('down') },
    { id: 'dial-up', place: 'radio', label: 'Le poste de la console, à droite', onPress: turn('up') },
  ];
}

/** Moves the needle of the drawing to `step` and lights the signal for `level`. */
function show(step, level) {
  const tuner = document.querySelector('[data-set="radio"] .dial-tuner');
  if (!tuner) return;
  tuner.style.setProperty('--step', String(step));
  tuner.dataset.level = level;
  // The static crackles anew at each press.
  delete tuner.dataset.crackle;
  void tuner.offsetWidth;
  tuner.dataset.crackle = '';
}

/** Shows `text` in a bubble over the tuner, in place of the one that was there. */
function speak(text, level, ms) {
  const spot = document.querySelector('#spots .scene-spot[data-spot="dial-down"]');
  if (!spot) return;
  spot.querySelector('.dial-says')?.remove();
  const bubble = document.createElement('span');
  bubble.className = 'dial-says';
  bubble.dataset.level = level;
  bubble.style.setProperty('--ms', `${ms}ms`);
  bubble.textContent = text;
  spot.append(bubble);
  clearTimeout(hide);
  hide = setTimeout(() => bubble.remove(), ms);
}
