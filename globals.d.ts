// Declarations only, for the type check (`npm run typecheck`): nothing here is
// built or loaded. Node, like the browsers, takes null where a timer would
// be, and does nothing; its own declarations leave null out.
declare function clearTimeout(timeout: NodeJS.Timeout | string | number | null | undefined): void;
declare function clearInterval(interval: NodeJS.Timeout | string | number | null | undefined): void;

// What e2e/scenery.e2e.js and e2e/layout.e2e.js note in the page they drive, to read it back.
interface Window {
  sheetOnArrival: Record<string, boolean>;
  prompted: number;
}
