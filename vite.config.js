// Builds the parts of the page written in Svelte (ui/) into public/ui/, where
// the server finds them like any other file of the page: `npm run build`.
// Nothing of Svelte or Vite runs on the server.

import { dirname, relative, resolve } from 'node:path';

import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

/**
 * For the type check (`npm run typecheck`): app.js imports the built files, which say
 * nothing of their types. Beside each entry goes a declaration that sends to its source:
 * page.d.ts beside page.js, for ui/page/main.svelte.js.
 */
function declarations() {
  return {
    name: 'declarations',
    generateBundle(options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.isEntry || !chunk.facadeModuleId) continue;
        const source = relative(resolve(options.dir, dirname(chunk.fileName)), chunk.facadeModuleId).replaceAll('\\', '/');
        this.emitFile({ type: 'asset', fileName: chunk.fileName.replace(/\.js$/, '.d.ts'), source: `export * from '${source}';\n` });
      }
    },
  };
}

export default defineConfig({
  // The styles of a component come with its code: one file to fetch.
  plugins: [svelte({ compilerOptions: { css: 'injected' } }), declarations()],
  // public/ is the page itself, not a folder of files to copy.
  publicDir: false,
  build: {
    outDir: 'public/ui',
    emptyOutDir: true,
    target: 'es2022',
    modulePreload: false,
    rolldownOptions: {
      // admin.js for the admin's window, page.js for what everyone sees, games.js for the
      // games of the room, which app.js fetches the first time their button is pressed;
      // secret.js for the surprise files (CLAUDE.md).
      input: { admin: 'ui/admin/main.svelte.js', page: 'ui/page/main.svelte.js', games: 'ui/games/games.js', secret: 'ui/secret/main.svelte.js' },
      // app.js imports what an entry exports: the names stay.
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: '[name].js',
        // The files of the surprise files take its name, as their own did.
        chunkFileNames: (chunk) => (chunk.moduleIds.some((id) => /\/(ui|lib)\/secret\//.test(id)) ? 'secret-[hash].js' : '[name]-[hash].js'),
        // Svelte itself in a file of its own, shared by the parts that are fetched later. What
        // the parts share goes with it, as it is small: Vite's helper for those fetches, and
        // the small pictures of people (ui/shared/).
        codeSplitting: { groups: [{ name: 'svelte', test: /node_modules|preload-helper|ui\/shared\// }] },
      },
    },
  },
});
