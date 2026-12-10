// The saucer that crashed on the moon, on the page's side: a spot over its
// hull, and what it answers when someone knocks. The server counts the knocks
// and draws what the third one brings (lib/eggs/saucer.js); this page shows
// it on the saucer of the scenery (saucer.css): a hollow « toc » and its lamps
// that flicker, one lamp that blinks while it stays silent, the hatch that
// opens a little. A tractor beam shows on the knocker's own avatar, for
// everyone, with the next poll.

export const id = 'saucer';
export const css = true;

// How long each thing stays on the saucer, in ms: as long as its animation in saucer.css.
const TOC_MS = 1300;
const LAMPS_MS = { toc: 700, rest: 1000, flare: 1600 };
const HATCH_MS = { alien: 4200, wave: 3400 };

// What the knocker is told, besides what the saucer shows.
const SAID = {
  beam: 'Toc… toc… TOC. Un bourdonnement descend du ciel…',
  alien: 'La trappe s’entrouvre : un petit alien te saute dans les bras. Il est à toi !',
};

// The hatch, in the frame of the saucer's drawing (400 by 150, scenery.css):
// on the upper hull, left of the dome, tilted as the saucer lies, drawn
// larger than the rest so that it reads at the size of the saucer. Under its lid
// a light, and a small alien who rises out of it.
const HATCH =
  '<svg class="saucer-hatch" viewBox="0 0 400 150" aria-hidden="true">' +
  '<defs><clipPath id="saucer-hatch-out"><path d="M-20-40h40v40h-40z"/></clipPath></defs>' +
  '<g transform="translate(187 92) rotate(-14) translate(-44 -2) scale(1.9)">' +
  '<ellipse class="glow" cy="-6" rx="16" ry="12"/>' +
  '<ellipse class="hole" rx="11" ry="4"/>' +
  '<g clip-path="url(#saucer-hatch-out)"><g class="alien">' +
  '<path class="feeler l" d="M-3.5-9.5Q-7-13-8-17"/><path class="feeler r" d="M3.5-9.5Q7-13 8-17"/>' +
  '<circle class="bulb l" cx="-8.2" cy="-17.6" r="1.6"/><circle class="bulb r" cx="8.2" cy="-17.6" r="1.6"/>' +
  '<path class="head" d="M0 2C-4 2-7.5-2-7.5-6.5S-4-13 0-13s7.5 2 7.5 6.5S4 2 0 2z"/>' +
  '<path class="eye" d="M-1-4.5C-3.6-4.4-5.4-6-5.6-8.4-3.2-8.3-1.4-6.9-1-4.5zM1-4.5C3.6-4.4 5.4-6 5.6-8.4 3.2-8.3 1.4-6.9 1-4.5z"/>' +
  '</g></g>' +
  '<path class="lip" d="M-11 0A11 4 0 0 0 11 0"/>' +
  '<ellipse class="lid" rx="11" ry="4"/>' +
  '<path class="gift" d="M0-3.2l.9 2.2 2.3.1-1.8 1.5.6 2.3L0 1.6l-2 1.3.6-2.3-1.8-1.5 2.3-.1z"/>' +
  '</g></svg>';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The spot of the saucer, where what it answers is drawn, or null when it is not on screen. */
function spotNode() {
  return document.querySelector('#spots .scene-spot[data-spot="saucer"]');
}

/** Plays one of the lamps' answers on the saucer of the scenery: 'toc', 'rest' or 'flare'. */
function lamps(answer) {
  const saucer = document.querySelector('[data-set="space"] .saucer');
  if (!saucer) return;
  delete saucer.dataset.egg;
  // Reading the layout lets the same answer start over.
  void saucer.offsetWidth;
  saucer.dataset.egg = answer;
  clearTimeout(saucer.eggTimer);
  saucer.eggTimer = setTimeout(() => delete saucer.dataset.egg, LAMPS_MS[answer]);
}

/** A hollow knock on the hull: the word, where it was knocked, and the lamps that flicker. */
function toc(word) {
  lamps('toc');
  const spot = spotNode();
  if (!spot) return;
  const sound = document.createElement('b');
  sound.className = 'saucer-toc';
  sound.textContent = word;
  sound.style.setProperty('--x', `${44 + Math.random() * 14}%`);
  sound.style.setProperty('--tilt', `${Math.round(Math.random() * 16 - 8)}deg`);
  spot.append(sound);
  setTimeout(() => sound.remove(), TOC_MS);
}

/** Opens the hatch a little: the alien hands something over ('alien'), or only waves its antennae ('wave'). */
async function hatch(state) {
  const spot = spotNode();
  if (!spot || spot.querySelector('.saucer-hatch')) return;
  spot.insertAdjacentHTML('beforeend', HATCH);
  const drawn = spot.lastElementChild;
  drawn.dataset.state = state;
  await pause(HATCH_MS[state]);
  drawn.remove();
}

export function spots({ ask, say }) {
  return [
    {
      id: 'saucer',
      place: 'space',
      label: 'La soucoupe écrasée',
      async onPress() {
        const told = await ask();
        const { outcome } = told;
        if (outcome === 'toc') toc('toc');
        else if (outcome === 'rest') lamps('rest');
        else if (outcome === 'beamed') say(`Tu flottes encore dans le rayon : ${told.seconds} s avant de redescendre.`);
        else if (outcome === 'beam') {
          toc('TOC');
          await pause(500);
          lamps('flare');
          say(SAID.beam);
        } else if (outcome === 'alien' || outcome === 'wave') {
          toc('TOC');
          await pause(600);
          await Promise.all([hatch(outcome), outcome === 'alien' && pause(2200).then(() => say(SAID.alien))]);
        }
      },
    },
  ];
}
