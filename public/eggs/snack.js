// The snack stand of the drive-in, on the page's side: a spot over it that
// orders. What comes of an order is the server's to say (lib/eggs/snack.js);
// this page shows it coming out of the middle hatch of the stand (snack.css):
// the dish, or the dark glasses, or the box of popcorn, drawn as they are worn.

export const id = 'snack';
export const css = true;

// As long as the pop out of the hatch in snack.css.
const POP_MS = 2400;

// What each dish looks like coming out of the hatch.
const DRAWN = {
  fries: '🍟',
  soda: '🥤',
  hotdog: '🌭',
  noodles: '🍜',
  burger: '🍔',
  icecream: '🍦',
  coffee: '☕',
  donut: '🍩',
  battery: '🔋',
  pickle: '🥒',
  water: '💧',
};
// The items, as their outlines in won.js.
const SHADES =
  '<svg viewBox="9 24 30 12" aria-hidden="true"><path d="M11 26h11v5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3zM26 26h11v5a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z" fill="#0a0617" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/><path d="M22 27.5h4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>';
const POPCORN =
  '<svg viewBox="5 -1 38 25" aria-hidden="true">' +
  '<path d="M12.5 14.5L17 1h14l4.5 13.5z" fill="#fff6ea"/>' +
  '<path d="M17 1h2.8l-2.7 13.5h-4.6zM22.6 1h2.8l.9 13.5h-4.6zM28.2 1H31l4.5 13.5h-4.6z" fill="#ff4a5a"/>' +
  '<path d="M12.5 14.5L17 1h14l4.5 13.5z" fill="none" stroke="#ffd6da" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<g fill="#fff8dc" stroke="#ffe066" stroke-width=".9"><circle cx="10.2" cy="15.4" r="1.9"/><circle cx="12.6" cy="14.4" r="1.6"/><circle cx="13" cy="16.8" r="1.7"/>' +
  '<circle cx="37.8" cy="15.4" r="1.9"/><circle cx="35.4" cy="14.4" r="1.6"/><circle cx="35" cy="16.8" r="1.7"/><circle cx="21" cy="15.6" r="1.5"/><circle cx="27.4" cy="15.8" r="1.5"/>' +
  '<circle cx="7.2" cy="20.8" r="1.4"/><circle cx="8.6" cy="19.8" r="1.3"/><circle cx="40.8" cy="22.6" r="1.4"/><circle cx="39.5" cy="21.7" r="1.3"/></g></svg>';
const SAID = {
  shades: 'Quelqu’un a oublié ses lunettes noires sur le comptoir. Elles sont à toi.',
  popcorn: 'Le vendeur te coiffe d’un cornet de pop-corn renversé. Une pièce rare !',
};
const SPARE = {
  shades: 'Encore des lunettes noires oubliées… tu as déjà les tiennes : tu les laisses au comptoir.',
  popcorn: 'Un autre cornet de pop-corn ? Tu as déjà le tien. Le vendeur le mange.',
};

/** The spot of the stand, where its orders come out, or null when it is not on screen. */
function spotNode() {
  return document.querySelector('#spots .scene-spot[data-spot="snack"]');
}

/** `drawing` comes out of the hatch, hops, and fades away. */
function pop(drawing, emoji = false) {
  const spot = spotNode();
  if (!spot) return;
  spot.querySelector('.snack-order')?.remove();
  const order = document.createElement('b');
  order.className = emoji ? 'snack-order emoji' : 'snack-order';
  if (emoji) order.textContent = drawing;
  else order.innerHTML = drawing;
  spot.append(order);
  setTimeout(() => order.remove(), POP_MS);
}

export function spots({ ask, say }) {
  return [
    {
      id: 'snack',
      place: 'desert',
      label: 'Le snack du drive-in',
      async onPress() {
        const told = await ask();
        const { outcome } = told;
        if (outcome === 'wait') say(`La friteuse chauffe encore : ${told.seconds} s.`);
        else if (outcome === 'served') {
          pop(DRAWN[told.dish] ?? '🍟', true);
          say(told.said);
        } else if (outcome === 'shades' || outcome === 'popcorn') {
          pop(outcome === 'shades' ? SHADES : POPCORN);
          say(SAID[outcome]);
        } else if (outcome === 'spare' && SPARE[told.item]) {
          pop(told.item === 'shades' ? SHADES : POPCORN);
          say(SPARE[told.item]);
        }
      },
    },
  ];
}
