// The great censer in the court of the temple, on the page's side: a spot
// over it, and its answer to an offering, when the server takes one
// (lib/eggs/offering.js): the coals flare, the smoke thickens and embers
// rise. The curl of incense over the avatar of whoever made it is drawn by
// offering.css, for everyone, with the next poll.

export const id = 'offering';
export const css = true;

// As long as the flare's animations in offering.css.
const FLARE_MS = 4200;

/** The coals flare up in the censer: a glow, a thicker smoke and embers, over it and in the scenery. */
function flare() {
  const spot = document.querySelector('#spots .scene-spot[data-spot="censer"]');
  const hall = document.querySelector('.scenery [data-set="temple"] .temple-hall');
  if (spot) {
    spot.querySelector('.offering-flare')?.remove();
    const flame = document.createElement('span');
    flame.className = 'offering-flare';
    for (const part of ['glow', 'puff', 'puff', 'puff', 'ember', 'ember', 'ember', 'ember', 'ember']) {
      const piece = document.createElement('i');
      piece.className = `offering-${part}`;
      flame.append(piece);
    }
    spot.append(flame);
    setTimeout(() => flame.remove(), FLARE_MS);
  }
  // The censer's own smoke is drawn by the hall.
  if (hall) {
    hall.classList.remove('offering-lit');
    // A new flare starts the smoke's swell again.
    void hall.offsetWidth;
    hall.classList.add('offering-lit');
    setTimeout(() => hall.classList.remove('offering-lit'), FLARE_MS);
  }
}

export function spots({ ask, say }) {
  return [
    {
      id: 'censer',
      place: 'temple',
      label: 'Le grand brûle-parfum',
      async onPress() {
        const { outcome, minutes, said } = await ask();
        if (outcome === 'blessed') {
          flare();
          say(`La fumée s’épaissit, les braises crépitent : les esprits t’accompagnent pour ${minutes} min.`);
        } else if (outcome === 'lucky') {
          say(`Les esprits t’accompagnent déjà : encore ${minutes} min.`);
        } else if (said) {
          say(said);
        }
      },
    },
  ];
}
