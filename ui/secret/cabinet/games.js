// The component that draws each game of the cabinet, by the name of its rules
// (lib/secret/arcade/): each one is a file of its own. A new game adds its line here.

export const GAMES = {
  bricks: () => import('./Bricks.svelte'),
  blocks: () => import('./Blocks.svelte'),
  duel: () => import('./Paddles.svelte'),
};
