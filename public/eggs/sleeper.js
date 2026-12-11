// The one who sleeps on the bench of the metro, on the page's side: a spot
// over them, and what they answer in a bubble over their head. What comes of
// a poke is the server's to say (lib/eggs/sleeper.js); a blow shows on the
// poker's own avatar, for everyone, with the next poll (sleeper.css).

export const id = 'sleeper';
export const css = true;

// They sleep on: one of these, never twice in a row.
const SLEEPING = [
  'Zzz… zzz…',
  '*se retourne* Mmmh…',
  'Encore cinq minutes…',
  'Pas ce soir, maman…',
  'RRRrrr… pschhh…',
  '…c’est où, le terminus…',
  '*se gratte le nez* Mmpf.',
  'Touche pas… ma guitare…',
];
const SAID = {
  snore: 'Rrrr… pschhh…',
  shard: 'HEIN ?! LAISSE-MOI DORMIR !',
  hat: 'Tiens… prends ça… et chut.',
  shrug: '*hausse les épaules* T’as déjà le mien… zzz',
};
// As long as the bubble's animation in sleeper.css.
const BUBBLE_MS = 3200;

let last = '';

/** One of the things said in sleep, not the last one. */
function mumbled() {
  const left = SLEEPING.filter((line) => line !== last);
  last = left[Math.floor(Math.random() * left.length)];
  return last;
}

/** Shows `text` in a bubble over the sleeper, in place of the one that was there. */
function speak(text, angry = false) {
  const spot = document.querySelector('#spots .scene-spot[data-spot="sleeper"]');
  if (!spot) return;
  spot.querySelector('.sleeper-says')?.remove();
  const bubble = document.createElement('span');
  bubble.className = angry ? 'sleeper-says angry' : 'sleeper-says';
  bubble.textContent = text;
  spot.append(bubble);
  setTimeout(() => bubble.remove(), BUBBLE_MS);
}

export function spots({ ask, say }) {
  return [
    {
      id: 'sleeper',
      place: 'metro',
      label: 'La personne endormie sur le banc',
      async onPress() {
        const { outcome, seconds } = await ask();
        if (outcome === 'stuck') say(`Encore sonné : laisse-le dormir, tu as ${seconds} s pour t’en remettre.`);
        else if (outcome === 'sleep') speak(mumbled());
        else if (SAID[outcome]) speak(SAID[outcome], outcome === 'shard');
      },
    },
  ];
}
