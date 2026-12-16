// @ts-check
// The small pictures of people a part of the page shows. avatars.js draws them as
// nodes of the page; each one is kept, and drawn again only when the look of
// its person changes, so that a poll that brings the same leaves them alone.

const MOST = 300;

/** A function (id, who) → the picture of `who` for the place `id` of that part. */
export function pictures(page) {
  const kept = new Map();
  return (id, who) => {
    const look = page.lookKey(who);
    const had = kept.get(id);
    if (had?.look === look) return had.node;
    // Lines of the journal come and go: the oldest pictures make room.
    if (kept.size >= MOST) kept.clear();
    const node = page.portrait(who);
    kept.set(id, { look, node });
    return node;
  };
}
