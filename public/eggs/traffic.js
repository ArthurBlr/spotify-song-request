// The motorbike of the expressway, on the page's side: a spot that rides with
// it while it overtakes you. Each catch goes to the server, which counts them
// (lib/eggs/traffic.js); the rider honks for each one that counts, with a
// line, and the third hands out a motorbike helmet.
//
// The bike is put on the road by scenery.js, from behind you to the haze,
// with a 3D transform that moves it a little each frame. The spot is laid
// over it at every frame while it is on the road, from the box the bike has
// on screen at that very frame, and takes no click while there is no bike, or
// while it is still too deep in the haze to be seen.

export const id = 'traffic';
export const css = true;

const HONK_MS = 1200;
// Under this opacity, the bike is lost in the haze: nothing to catch.
const SEEN = 0.45;

/** The spot of the motorbike, as spots.js takes it. */
export function spots({ ask, say }) {
  if (globalThis.document) watchRoad();
  return [
    {
      id: 'biker',
      place: 'grid',
      label: 'La moto',
      async onPress() {
        const told = await ask();
        if (told.honk) honk();
        if (told.said) say(told.said);
      },
    },
  ];
}

let riding = 0; // the frame asked for while a bike is on the road, 0 when none is

/** Starts following a bike as soon as the road has one. */
function watchRoad() {
  const road = document.querySelector('[data-set="grid"] .roadside');
  if (!road) return;
  const look = () => {
    if (!riding && road.querySelector(':scope > .biker')) riding = requestAnimationFrame(follow);
  };
  new MutationObserver(look).observe(road, { childList: true });
  look();
}

/** Lays the spot's boxes over the bike, this frame, and asks for the next one while it rides. */
function follow() {
  const bike = document.querySelector('[data-set="grid"] .roadside > .biker');
  const nodes = document.querySelectorAll('.scene-spot[data-spot="biker"]');
  if (!bike) {
    riding = 0;
    for (const node of nodes) delete node.dataset.riding;
    return;
  }
  const box = bike.getBoundingClientRect();
  const seen =
    Number(getComputedStyle(bike).opacity) >= SEEN && box.width > 4 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
  for (const node of nodes) {
    node.style.left = `${box.left}px`;
    node.style.top = `${box.top}px`;
    node.style.width = `${box.width}px`;
    node.style.height = `${box.height}px`;
    if (seen) node.dataset.riding = '';
    else delete node.dataset.riding;
  }
  riding = requestAnimationFrame(follow);
}

/** The rider answers a catch: two honks of the horn, in waves on both sides of the bike, and the lights flash. */
function honk() {
  const node = document.querySelector('#spots .scene-spot[data-spot="biker"]');
  if (!node) return;
  const horn = document.createElement('b');
  horn.className = 'traffic-honk';
  horn.append(...['l', 'r', 'flash'].map((name) => Object.assign(document.createElement('i'), { className: name })));
  node.append(horn);
  setTimeout(() => horn.remove(), HONK_MS);
}
