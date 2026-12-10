// The vending machine of the metro platform, on the page's side: a spot over
// the machine, and what a coin does in it on the page of whoever slipped it.
// The server says whether one may yet, and what comes out
// (lib/eggs/dispenser.js); this page plays it in the machine of the scenery
// (dispenser.css): the coin goes into the slot, then a can of the drink falls
// from the lit shelves into the tray, or the machine shudders and keeps the
// coin, or a cap drops; a second cap stays stuck inside.

export const id = 'dispenser';
export const css = true;

// The colours of each drink of the server: the can, and the band of its label.
export const CANS = {
  'neo-cola': ['#e0244f', '#f5f1ff'],
  algae: ['#2f9e6a', '#b8ffd8'],
  durian: ['#c9c23a', '#5a4a14'],
  decaf: ['#6b3f24', '#e8c9a0'],
  'synth-milk': ['#f5f1ff', '#5cb8ff'],
  neon: ['#ff4fa3', '#3df0e0'],
  rain: ['#5cb8ff', '#eafffc'],
  ramen: ['#ff8a3d', '#fff3b0'],
  battery: ['#7a5cf0', '#ffe066'],
  smog: ['#8d8c88', '#ffb478'],
  lemonade: ['#ffe066', '#ff4fa3'],
  blank: ['#c9cfe6', '#c9cfe6'],
};

// How long each part of a coin's play lasts, as the animations of dispenser.css.
const COIN_MS = 450;
const FALL_MS = 650;
const LAND_MS = 500;
const SHAKE_MS = 600;
// How long what dropped stays in the tray.
const STAY_MS = 4000;

let playing = false;

/** The spot of the machine, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'dispenser',
      place: 'metro',
      label: 'Le distributeur de boissons',
      async onPress() {
        // One coin at a time on this page: a press meanwhile is the same coin.
        if (playing) return;
        playing = true;
        try {
          const told = await ask();
          if (told.wait) say(told.said);
          else if (told.outcome) await play(told, say);
        } finally {
          playing = false;
        }
      },
    },
  ];
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Adds to the machine a box of class `name`, with `inside` in it, and gives both. */
function add(machine, name, inside) {
  const box = document.createElement('span');
  box.className = name;
  const thing = document.createElement('span');
  thing.className = inside;
  box.append(thing);
  machine.append(box);
  return [box, thing];
}

/** Gives `thing` the look of what dropped: a can of the drink told, or the cap. */
function dress(thing, told) {
  if (told.outcome === 'can') {
    const [body, band] = CANS[told.drink] ?? CANS.blank;
    thing.style.setProperty('--can', body);
    thing.style.setProperty('--band', band);
  } else thing.classList.add('cap');
}

/** Plays a coin in the machine of the scenery, then says what came of it. */
async function play(told, say) {
  const machine = document.querySelector('[data-set="metro"] .dispenser');
  if (!machine || !machine.getClientRects().length) {
    say(told.said);
    return;
  }
  const parts = [];
  try {
    parts.push(add(machine, 'dispenser-slot', 'dispenser-coin')[0]);
    await pause(COIN_MS);
    if (told.outcome === 'kept') {
      machine.dataset.shake = '';
      await pause(SHAKE_MS);
      say(told.said);
      return;
    }
    // From the shelves, down behind the glass: a second cap stays stuck there.
    const [chute, falling] = add(machine, 'dispenser-chute', 'dispenser-drop');
    parts.push(chute);
    dress(falling, told);
    if (told.outcome === 'spare') {
      chute.dataset.stuck = '';
      await pause(FALL_MS + 300);
      say(told.said);
      await pause(1200);
      return;
    }
    await pause(FALL_MS);
    const [tray, landed] = add(machine, 'dispenser-tray', 'dispenser-drop');
    parts.push(tray);
    dress(landed, told);
    await pause(LAND_MS);
    say(told.said);
    await pause(STAY_MS);
    tray.dataset.gone = '';
    await pause(400);
  } finally {
    for (const part of parts) part.remove();
    delete machine.dataset.shake;
  }
}
