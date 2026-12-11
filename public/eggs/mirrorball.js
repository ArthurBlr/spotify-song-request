// The mirror ball of the game hall, on the page's side: a spot over the ball,
// and its answer to each press that counts, on the page of whoever pressed:
// it spins faster for a moment and throws a few more spots of light, and from
// the seventh press on it turns faster for good. The presses are counted by
// the server (lib/eggs/mirrorball.js), which hands the colour out at the
// tenth; the page only plays what it is told (mirrorball.css).

export const id = 'mirrorball';
export const css = true;

// From this count on, the ball turns faster at each press, this long a turn.
const FAST_FROM = 7;
const TURNS = { 7: '3.4s', 8: '2.4s', 9: '1.6s' };
// How long it spins faster after a press, and how long a spot of light lasts.
const SPIN_MS = 1400;
const SPOT_MS = 1800;
const COLORS = ['#ffffff', '#ff4fa3', '#3df0e0', '#ffe066', '#c8b4ff'];
const FOUND = 'La boule s’emballe et t’éclabousse de lumière : la couleur « Disco » est à toi.';

let calm = 0;

/** The spot of the ball, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'mirrorball',
      place: 'gamehall',
      label: 'La boule à facettes',
      async onPress() {
        const told = await ask();
        if (told.found) {
          answer(told.count, 40, true);
          say(FOUND);
        } else if (told.owned) answer(0, 7);
        else if (told.count && told.counted !== false) answer(told.count, told.count >= FAST_FROM ? told.count + 1 : 7);
      },
    },
  ];
}

/** The ball answers a press: a faster spin for a moment, `spots` spots of light, and its pace for the count reached. */
function answer(count, spots, won = false) {
  const ball = document.querySelector('[data-set="gamehall"] .mirrorball');
  if (!ball) return;
  // Past the seventh it keeps turning faster; a new count, or the colour, puts it back.
  if (TURNS[count]) {
    ball.style.setProperty('--turn', TURNS[count]);
    ball.dataset.fast = '';
  } else {
    ball.style.removeProperty('--turn');
    delete ball.dataset.fast;
  }
  ball.dataset.spin = '';
  if (won) ball.dataset.won = '';
  clearTimeout(calm);
  calm = setTimeout(() => {
    delete ball.dataset.spin;
    delete ball.dataset.won;
  }, won ? SPIN_MS * 2 : SPIN_MS);
  throwSpots(ball.parentElement, spots);
}

/** Throws `count` spots of light from the ball, on the walls and the floor of the hall. */
function throwSpots(set, count) {
  const flock = document.createElement('div');
  flock.className = 'ballspots';
  for (let i = 0; i < count; i += 1) {
    const spot = document.createElement('b');
    // Mostly down and to the sides, where the light of a mirror ball lands.
    const angle = Math.PI * (0.05 + Math.random() * 0.9) + (Math.random() < 0.2 ? Math.PI : 0);
    const reach = 120 + Math.random() * 360;
    spot.style.setProperty('--dx', `${Math.round(Math.cos(angle) * reach * 1.6)}px`);
    spot.style.setProperty('--dy', `${Math.round(Math.sin(angle) * reach)}px`);
    spot.style.setProperty('--c', COLORS[i % COLORS.length]);
    spot.style.animationDelay = `${Math.round(Math.random() * 250)}ms`;
    flock.append(spot);
  }
  set.append(flock);
  setTimeout(() => flock.remove(), SPOT_MS + 300);
}
