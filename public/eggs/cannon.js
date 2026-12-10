// The snow cannon by the slopes, on the page's side: a spot over the cannon
// that fires it. The server decides whether it may fire yet and what comes of
// it (lib/eggs/cannon.js); this page plays the shot (cannon.css): a blast of
// snow out of its mouth, and, when one comes out of it, a bobble hat that
// flies onto the presser's avatar, or past it and down the slope. Someone
// buried shows as a snowman on their avatar, for everyone, with the next poll.

export const id = 'cannon';
export const css = true;

// How long the blast stays on screen, and how long the hat flies, in ms.
const BLAST_MS = 1400;
const FLIGHT_MS = 1300;
// Flakes thrown by one blast.
const FLAKES = 16;

const SAID = {
  snowman: 'Enseveli ! Te voilà bonhomme de neige pour deux minutes.',
  bobble: 'Un bonnet à pompon te tombe pile sur la tête. Il est à toi !',
  spare: 'Encore un bonnet… tu as déjà le tien : celui-là file en bas de la piste.',
};

// The hat in flight, drawn as the outlined one of won.js.
const HAT =
  '<svg viewBox="8 -2 32 22" aria-hidden="true">' +
  '<path d="M12.5 13Q12.5 4 24 4t11.5 9z" fill="#ff4a5a" fill-opacity=".55" stroke="#ff4a5a" stroke-width="2.2" stroke-linejoin="round"/>' +
  '<rect x="10.5" y="11.5" width="27" height="6" rx="2.6" fill="#f5f1ff" stroke="#ffd6da" stroke-width="1.2"/>' +
  '<circle cx="24" cy="3.2" r="3.8" fill="#fff" stroke="#ffd6da" stroke-width="1.2"/></svg>';

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The spot of the cannon, where the shot is drawn, or null when it is not on screen. */
function spotNode() {
  return document.querySelector('#spots .scene-spot[data-spot="canon"]');
}

/** A blast of snow out of the cannon's mouth: a cloud, and flakes thrown down the slope. */
function blast() {
  const spot = spotNode();
  if (!spot) return;
  const shot = document.createElement('b');
  shot.className = 'canon-blast';
  for (let i = 0; i < FLAKES; i++) {
    const flake = document.createElement('i');
    flake.style.setProperty('--dx', `${-60 - Math.random() * 200}px`);
    flake.style.setProperty('--dy', `${-30 + Math.random() * 110}px`);
    flake.style.setProperty('--size', `${2 + Math.random() * 4}px`);
    flake.style.animationDelay = `${(Math.random() * 0.25).toFixed(2)}s`;
    shot.append(flake);
  }
  spot.append(shot);
  setTimeout(() => shot.remove(), BLAST_MS);
}

/**
 * A hat flies out of the cannon's mouth, spinning, in an arc: onto this
 * browser's own avatar when `onto` is true, else past it and down the slope.
 */
function fly(onto) {
  const spot = spotNode();
  if (!spot) return;
  const hat = document.createElement('b');
  hat.className = 'canon-hat';
  hat.innerHTML = HAT;
  spot.append(hat);
  const from = hat.getBoundingClientRect();
  const head = onto && document.querySelector('.walker.you .figure')?.getBoundingClientRect();
  const to = head ? { x: head.left + head.width / 2, y: head.top } : { x: -80, y: innerHeight + 40 };
  const across = to.x - (from.left + from.width / 2);
  const down = to.y - (from.top + from.height / 2);
  const top = Math.min(-60, down - 80);
  hat.animate(
    [
      { transform: 'translate(0, 0) rotate(0) scale(0.4)', easing: 'ease-out' },
      { transform: `translate(${across * 0.5}px, ${top}px) rotate(${head ? -200 : -320}deg) scale(1.3)`, easing: 'ease-in' },
      { transform: `translate(${across}px, ${down}px) rotate(${head ? -360 : -720}deg) scale(1)` },
    ],
    { duration: FLIGHT_MS, fill: 'forwards' },
  ).onfinish = () => setTimeout(() => hat.remove(), head ? 500 : 0);
}

export function spots({ ask, say }) {
  return [
    {
      id: 'canon',
      place: 'ski',
      label: 'Le canon à neige',
      async onPress() {
        const told = await ask();
        const { outcome } = told;
        if (outcome === 'pressure') say(`Le canon reprend sa pression : encore ${told.seconds} s.`);
        else if (outcome === 'buried') say(`Encore pris dans la neige : ${told.seconds} s avant le dégel.`);
        else if (outcome === 'snow' || SAID[outcome]) {
          blast();
          if (outcome === 'bobble' || outcome === 'spare') {
            fly(outcome === 'bobble');
            await pause(FLIGHT_MS);
          } else {
            await pause(500);
          }
          say(outcome === 'snow' ? told.said : SAID[outcome]);
        }
      },
    },
  ];
}
