// The claw machine of the game hall, on the page's side: a spot over the
// machine, and the try it plays in its window for whoever tried. The server
// decides whether one may try yet and what the claw brings up
// (lib/eggs/claw.js); this page moves the claw of the scenery (claw.css): it
// goes over the heap of toys, down, closes, comes up and carries what it holds
// to the chute on the left, where it opens. What it holds may slip on the way.

export const id = 'claw';
export const css = true;

// Where the claw goes, in px from where it rests at the top right of the
// window: over the heap, down into it, and over the chute.
const HEAP_X = -14;
const DOWN_Y = 50;
const CHUTE_X = -34.2;
// Where a slipping prize lets go: up to this height, or this far across.
const SLIP_Y = 22;
const LATE_X = -28;

let playing = false;

/** The spot of the machine, as spots.js takes it. */
export function spots({ ask, say }) {
  return [
    {
      id: 'claw',
      place: 'gamehall',
      label: 'La machine à pince',
      async onPress() {
        // One try at a time on this page: a press meanwhile is the same try.
        if (playing) return;
        playing = true;
        try {
          const told = await ask();
          if (told.wait) say(told.said);
          else if (told.scene) await play(told, say);
        } finally {
          playing = false;
        }
      },
    },
  ];
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** Moves the claw to (x, y) in `ms`, and waits until it is there. */
async function move(claw, x, y, ms) {
  claw.style.setProperty('--t', `${ms}ms`);
  claw.style.transform = `translate(${x}px, ${y}px)`;
  await pause(ms);
}

/**
 * Lets go of `prize`: it leaves the claw for the window, where it was, falls
 * `by` px, and fades where it landed, unless it fell out of sight.
 */
async function drop(prize, box, by, gone = false) {
  const frame = box.getBoundingClientRect();
  const where = prize.getBoundingClientRect();
  prize.classList.add('loose');
  prize.style.left = `${where.left - frame.left}px`;
  prize.style.top = `${where.top - frame.top}px`;
  box.append(prize);
  void prize.offsetWidth;
  prize.style.transform = `translateY(${by}px)`;
  await pause(450);
  if (gone) prize.remove();
  else {
    prize.classList.add('landed');
    setTimeout(() => prize.remove(), 1600);
  }
}

/** Plays a try in the window of the machine, then says what came of it. */
async function play(told, say) {
  const box = document.querySelector('[data-set="gamehall"] .clawbox');
  const claw = box?.querySelector('i');
  if (!claw || !box.getClientRects().length) {
    say(told.said);
    return;
  }
  const { scene } = told;
  // The claw leaves its round from where it is, without a jump.
  const at = getComputedStyle(claw).transform;
  claw.style.setProperty('--t', '0ms');
  claw.style.transform = at === 'none' ? 'translate(0, 0)' : at;
  box.dataset.play = scene;
  void claw.offsetWidth;

  let prize = null;
  try {
    await move(claw, HEAP_X, 0, 1000);
    await move(claw, HEAP_X, DOWN_Y, 1000);
    await pause(250);
    box.dataset.shut = '';
    if (scene !== 'air') {
      prize = document.createElement('b');
      prize.className = scene === 'capsule' ? 'claw-prize capsule' : 'claw-prize bear';
      claw.append(prize);
    }
    await pause(450);

    if (scene === 'slip') {
      await move(claw, HEAP_X, SLIP_Y, 700);
      await pause(150);
      await drop(prize, box, DOWN_Y - SLIP_Y);
      prize = null;
      say(told.said);
      await move(claw, HEAP_X, 0, 500);
    } else {
      await move(claw, HEAP_X, 0, 1100);
      if (scene === 'air') say(told.said);
    }

    if (scene === 'late') {
      await move(claw, LATE_X, 0, 650);
      await pause(120);
      await drop(prize, box, DOWN_Y);
      prize = null;
      say(told.said);
      await move(claw, CHUTE_X, 0, 300);
    } else {
      await move(claw, CHUTE_X, 0, 900);
    }

    await pause(200);
    delete box.dataset.shut;
    if (prize) {
      await drop(prize, box, 90, true);
      prize = null;
      if (scene === 'bear') box.dataset.won = '';
      say(told.said);
    }
    await pause(700);
    await move(claw, 0, 0, 900);
  } finally {
    prize?.remove();
    delete box.dataset.shut;
    delete box.dataset.play;
    delete box.dataset.won;
    claw.style.removeProperty('--t');
    claw.style.removeProperty('transform');
  }
}
