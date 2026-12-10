// The whale of light over the bay of the pier, on the page's side: a spot laid
// over it while it is out of the water. Each press goes to the server, which
// counts them (lib/eggs/whale.js); the whale blows a spout of light for each
// one that counts, and the fifth gives the fisherman's hat.
//
// The box of the spot plays the whale's own animation (whale.css), so that it
// rises, arcs and dives with it, and is only there while the whale is out.
// Both start when they are first drawn, which is not at the same moment for
// the scenery and for the spots: the box is put back in step with the whale
// each time either starts again, at each of the whale's rounds, and when the
// music stops or starts, should the whale ever rest with it.

export const id = 'whale';
export const css = true;

const SPOUT_MS = 1300;

/** The spot of the whale, as spots.js takes it. */
export function spots({ ask, say }) {
  if (globalThis.document) keepInStep();
  return [
    {
      id: 'whale',
      place: 'sea',
      label: 'La baleine de lumière',
      async onPress() {
        const told = await ask();
        if (told.spout) spout();
        if (told.found) say('La baleine t’a lancé son chapeau de pêcheur !');
      },
    },
  ];
}

/** The whale's animation in the scenery, or undefined when it has none (reduced motion). */
function breachOf() {
  const whale = document.querySelector('[data-set="sea"] .whale');
  return whale?.getAnimations().find((one) => one.animationName === 'scene-breach');
}

/** Puts the boxes of the spot where the whale is in its round, and rests them when it rests. */
function align() {
  const breach = breachOf();
  for (const node of document.querySelectorAll('.scene-spot[data-spot="whale"]')) {
    node.style.animationPlayState = breach?.playState === 'paused' ? 'paused' : '';
    if (breach?.currentTime == null) continue;
    for (const animation of node.getAnimations()) animation.currentTime = breach.currentTime;
  }
}

function keepInStep() {
  const ours = (target) => target instanceof Element && target.matches('[data-set="sea"] .whale, .scene-spot[data-spot="whale"]');
  document.addEventListener('animationstart', (event) => ours(event.target) && align(), true);
  document.addEventListener('animationiteration', (event) => ours(event.target) && align(), true);
  new MutationObserver(align).observe(document.documentElement, { attributeFilter: ['data-music', 'data-place'] });
}

/** The whale answers a press: a spout of light from its blowhole, and a shiver along its body. */
function spout() {
  const node = document.querySelector('#spots .scene-spot[data-spot="whale"]');
  if (!node) return;
  const jet = document.createElement('b');
  jet.className = 'whale-spout';
  jet.append(...['a', 'b', 'c', 'd'].map((name) => Object.assign(document.createElement('i'), { className: name })));
  node.append(jet);
  setTimeout(() => jet.remove(), SPOUT_MS);
}
