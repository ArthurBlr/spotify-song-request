// Three young leaves of the greenhouse, on the page's side (eggs.js). Each is
// drawn in the scenery (index.html, eggs/leaves.css) with a spot over it.
// Pressed, it rustles, and the server is told which one it was: it counts
// them and hands out the avatar body when all three are pressed
// (lib/eggs/leaves.js). The page only hears how many are pressed so far.

export const id = 'leaves';
export const css = true;

// How long a leaf rustles: the length of its animation in eggs/leaves.css.
const RUSTLE_MS = 900;

const SHOOTS = [
  { id: 'shoot-left', side: 'left', label: 'Une jeune feuille, à gauche' },
  { id: 'shoot-middle', side: 'middle', label: 'Une jeune feuille, au milieu' },
  { id: 'shoot-right', side: 'right', label: 'Une jeune feuille, à droite' },
];

const timers = new Map();

/** Makes the leaf on `side` rustle, from the start again when it already does. */
function rustle(side) {
  const leaf = document.querySelector(`.scenery .shoot.${side}`);
  if (!leaf) return;
  clearTimeout(timers.get(side));
  leaf.classList.remove('rustle');
  // Reading the layout lets the animation start over.
  void leaf.offsetWidth;
  leaf.classList.add('rustle');
  timers.set(side, setTimeout(() => leaf.classList.remove('rustle'), RUSTLE_MS));
}

/** The spots of the three leaves. */
export function spots({ ask, say }) {
  return SHOOTS.map(({ id: spotId, side, label }) => ({
    id: spotId,
    place: 'greenhouse',
    label,
    onPress: async () => {
      rustle(side);
      const told = await ask({ leaf: spotId });
      if (told?.found) say('Les trois feuilles frémissent ensemble… et une pousse sort de terre : elle t’attend dans « Mon avatar ».');
      else if (told?.leaves === SHOOTS.length) say('Les trois feuilles frémissent ensemble.');
    },
  }));
}
