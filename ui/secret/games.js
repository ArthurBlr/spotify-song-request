// The component that draws each game of the back room, by its name: each one is
// a file of its own (ui/games/boards.js does the same for the games of the room).
// The room fetches them all on the way down, as it fetched their code before:
// a game opens at once when it is pressed. A new game adds its line here.

export const GAMES = {
  table: () => import('./table/Table.svelte'),
  wheel: () => import('./wheel/Wheel.svelte'),
  cabinet: () => import('./cabinet/Cabinet.svelte'),
};
