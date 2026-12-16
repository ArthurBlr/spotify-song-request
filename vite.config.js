// Builds the parts of the page written in Svelte (ui/) into public/ui/, where
// the server finds them like any other file of the page: `npm run build`.
// Nothing of Svelte or Vite runs on the server.

import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  // The styles of a component come with its code: one file to fetch.
  plugins: [svelte({ compilerOptions: { css: 'injected' } })],
  // public/ is the page itself, not a folder of files to copy.
  publicDir: false,
  build: {
    outDir: 'public/ui',
    emptyOutDir: true,
    target: 'es2022',
    modulePreload: false,
    rolldownOptions: {
      // admin.js for the admin's window, page.js for what everyone sees, games.js for the
      // games of the room, which app.js fetches the first time their button is pressed.
      input: { admin: 'ui/admin/main.svelte.js', page: 'ui/page/main.svelte.js', games: 'ui/games/games.js' },
      // app.js imports what an entry exports: the names stay.
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
        // Svelte itself in a file of its own, shared by the parts that are fetched later. Vite's
        // helper for those fetches goes with it: page.js and admin.js both need it, and it is small.
        codeSplitting: { groups: [{ name: 'svelte', test: /node_modules|preload-helper/ }] },
      },
    },
  },
});
