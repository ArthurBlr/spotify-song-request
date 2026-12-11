// The lucky cat of the noodle bar, on the page's side: a spot over it. A
// press goes to the server (lib/eggs/maneki.js), which lets its paw be shaken
// once a day: the paw swings fast and two coins fly out of it. Later the same
// day the cat keeps beckoning, with a line; when it cannot give, it dozes.

export const id = 'maneki';
export const css = true;

const SHAKE_MS = 1700;
const DOZE_MS = 2600;

/** The spot of the lucky cat, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'maneki',
      place: 'noodles',
      label: 'Le chat porte-bonheur',
      async onPress() {
        const told = await ask();
        if (told.shake) play('maneki-shake', ['a', 'b'], SHAKE_MS);
        if (told.asleep) play('maneki-asleep', ['a', 'b', 'c'], DOZE_MS);
        if (told.said) say(told.said);
      },
    },
  ];
}

/**
 * Plays an answer of the cat for `ms`: `state` on the cat of the scenery, for
 * its paw, and over it, in the spot, one mark per name of `marks` (the coins
 * that fly, the z of its sleep).
 */
function play(state, marks, ms) {
  const cat = document.querySelector('[data-set="noodles"] .maneki');
  const node = document.querySelector('#spots .scene-spot[data-spot="maneki"]');
  if (!cat || !node) return;
  cat.classList.add(state);
  const drawn = document.createElement('b');
  drawn.className = `${state}-marks`;
  drawn.append(...marks.map((name) => Object.assign(document.createElement('i'), { className: name })));
  node.append(drawn);
  setTimeout(() => {
    cat.classList.remove(state);
    drawn.remove();
  }, ms);
}
