// @ts-check
// The mishaps an avatar can suffer for a while: a thing that happens to
// someone's character, for everyone to see, and that ends by itself. Both
// sides read this list: the server (lib/mishaps.js) to know what it may put on
// someone and what that keeps them from doing, the page (avatars.js) to know
// which characters stay where they are.
//
// A kind is { kind, stuck, why }:
// - `kind` names it, such as 'soaked': the page marks the character with
//   data-mishap="<kind>", and the sheet of whatever causes it draws it there;
// - `stuck` keeps the character where it stands until it ends, and the server
//   refuses its dance moves meanwhile;
// - `why` is what someone is told when a move is refused, in French; there is
//   a plain line for the kinds without one;
// - `sign`, when true, makes it a quiet mark rather than a mishap: it never
//   keeps anyone still, and a mishap shows over it, the sign coming back once
//   the mishap ends (lib/mishaps.js).
//
// Whatever puts a mishap on someone adds its own kind here.

export const MISHAPS = [
  { kind: 'shard', stuck: true, why: 'Encore sonné : ton avatar ne tient pas debout pour danser.' },
  { kind: 'beam', stuck: true, why: 'Ton avatar flotte dans un rayon tracteur : pas moyen de danser.' },
  { kind: 'snowman', stuck: true, why: 'Ton avatar est pris dans la neige : il attend le dégel pour danser.' },
  // A black eye, from a bet on the wrong robot of the pit: it walks and dances all the same.
  { kind: 'shiner', stuck: false },
  // A curl of incense over the head of whoever made an offering, while it holds.
  { kind: 'blessed', stuck: false, sign: true },
];

/** The kind called `kind`, or undefined. */
export function mishapKind(kind) {
  return MISHAPS.find((one) => one.kind === kind);
}
