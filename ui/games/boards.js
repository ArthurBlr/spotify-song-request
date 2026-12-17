// @ts-check
// The component that draws each game, by the game's name (lib/games/<name>.js on
// the server): each one is a file of its own, fetched only once its game is on
// the table. A new game adds its line here.
//
// A board gets { board, you, turn, over, colors, names, busy, play }: `board` is
// what the game's `view` gives, `you` the seat of this browser (null when it
// watches), `turn` the seat whose move it is (null unless it plays), `over`
// whether the game ended, `colors` and `names` those of each seat, `busy`
// while a move is on its way, and `play(move)` sends a move.

/**
 * @template B
 * @typedef {{ board: B, you: number | null, turn: number | null, over: boolean, colors: string[], names: string[], busy: boolean, play: (move: unknown) => void }} BoardProps
 */

/** @type {Record<string, () => Promise<{ default: import('svelte').Component<BoardProps<any>> }>>} */
export const BOARDS = {
  duel: () => import('./duel/Duel.svelte'),
  naval: () => import('./naval/Naval.svelte'),
};
