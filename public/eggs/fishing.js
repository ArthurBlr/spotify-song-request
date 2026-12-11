// The fishing rod of the pier, on the page's side: a spot over the rod that
// casts its line. The server decides whether one may cast yet and what comes
// up (lib/eggs/fishing.js); this page plays the cast for whoever cast, by
// marking the rod of the scenery (fishing.css): the line goes out, the float
// bobs a few seconds, then the line comes up with the catch on it, and the
// page says what it is.

export const id = 'fishing';
export const css = true;

// How long each part of a cast lasts on screen, in ms: the line going out,
// the float bobbing, the line coming up, and the catch left hanging.
const OUT_MS = 900;
const BITE_MS = 2400;
const UP_MS = 900;
const SHOW_MS = 2600;

let casting = false;

/** The spot of the rod, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'rod',
      place: 'sea',
      label: 'La canne à pêche',
      async onPress() {
        // One cast at a time on this page: a press meanwhile is the same cast.
        if (casting) return;
        casting = true;
        try {
          const told = await ask();
          if (told.wait) say(told.said);
          else if (told.caught) await cast(told, say);
        } finally {
          casting = false;
        }
      },
    },
  ];
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Plays a cast on the rod of the scenery, then says what came up. */
async function cast(told, say) {
  const rod = document.querySelector('[data-set="sea"] .rod');
  const line = rod?.querySelector('.line');
  if (!line) {
    say(told.said);
    return;
  }
  rod.dataset.cast = 'out';
  await pause(OUT_MS);
  rod.dataset.cast = 'bite';
  await pause(BITE_MS);
  const caught = document.createElement('b');
  caught.className = told.caught === 'clawd-gold' ? 'catch gold' : 'catch';
  caught.textContent = told.emoji;
  line.append(caught);
  rod.dataset.cast = 'up';
  await pause(UP_MS);
  say(told.said);
  await pause(SHOW_MS);
  caught.remove();
  delete rod.dataset.cast;
}
