// The tumble dryer of the laundromat, on the page's side: a spot over the door
// of one dryer of the bank. What comes out is the server's to say
// (lib/eggs/dryer.js); this page plays it over the dryer of the scenery
// (dryer.css): the door swings open on a puff of warm air, the thing flies
// out, and the door shuts again. The sheet floats out on its own, hovers with
// its two eye holes, and goes with its finder, or waves and flies off for
// someone who has it already. A door opened too soon only rattles.

export const id = 'dryer';
export const css = true;

// How long each part lasts on screen, in ms, as in dryer.css: the door
// opening, a piece of laundry flying out, the sheet's whole visit, the door
// closing, and the rattle of a door still hot.
const OPEN_MS = 450;
const FLY_MS = 1500;
const SHEET_MS = 3600;
const CLOSE_MS = 350;
const RATTLE_MS = 700;

let busy = false;

/** The spot of the dryer's door, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'dryer',
      place: 'laundry',
      label: 'La porte du sèche-linge',
      async onPress() {
        // One opening at a time on this page: a press meanwhile is the same one.
        if (busy) return;
        busy = true;
        try {
          const told = await ask();
          if (told.wait) {
            say(told.said);
            await rattle();
          } else if (told.out) {
            await open(told, say);
          }
        } finally {
          busy = false;
        }
      },
    },
  ];
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** A door over the dryer of the scenery, as dryer.css draws it, or null when the place is not there. */
function doorOver(state) {
  const set = document.querySelector('[data-set="laundry"]');
  if (!set) return null;
  set.querySelector('.dryer-open')?.remove();
  const scene = document.createElement('div');
  scene.className = 'dryer-open';
  scene.dataset.state = state;
  scene.append(...['mouth', 'puff', 'door'].map((name) => Object.assign(document.createElement('i'), { className: `dryer-${name}` })));
  set.append(scene);
  return scene;
}

/** A door still hot: it shakes on its hinge, and a wisp rises from it. */
async function rattle() {
  const scene = doorOver('hot');
  await pause(RATTLE_MS);
  scene?.remove();
}

/** The door opens, what the server drew comes out, the door shuts. */
async function open(told, say) {
  const scene = doorOver('open');
  if (!scene) {
    say(told.said);
    return;
  }
  const thing = document.createElement('b');
  if (told.out === 'sheet') {
    thing.className = told.back ? 'dryer-sheet leaving' : 'dryer-sheet';
    thing.append(document.createElement('i'));
  } else {
    thing.className = 'dryer-thing';
    thing.textContent = told.emoji;
  }
  await pause(OPEN_MS - 100);
  scene.append(thing);
  await pause(told.out === 'sheet' ? 900 : 300);
  say(told.said);
  await pause(told.out === 'sheet' ? SHEET_MS - 900 : FLY_MS - 300);
  scene.dataset.state = 'shut';
  await pause(CLOSE_MS);
  scene.remove();
}
