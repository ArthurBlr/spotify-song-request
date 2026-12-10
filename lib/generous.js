// The generous ones: whoever has offered GIFTS_NEEDED gifts to the others in
// the room ends up with a bow tie (lib/wardrobe.js award).
//
// api/queue.js calls countGift for each gift the room accepted (lib/room.js
// act), after its own rules and limits: guests and people in jail give
// nothing there, so nothing counts for them. The count is kept per owner, as
// a mark of the wardrobe, so that it builds up over days and restarts. A gift
// counts only GIFT_GAP_MS after the owner's previous one that counted, so
// that two friends cannot get there in a minute; that wait is kept in memory.
// Once the bow tie is owned, nothing is counted any more. The page is told
// nothing of the count: the bow tie just arrives.

import { award, has, markOf, mayTry, setMark, settleOwner } from './wardrobe.js';

// How many gifts that count give the bow tie.
export const GIFTS_NEEDED = 20;
// A gift counts only this long after the previous one that counted.
export const GIFT_GAP_MS = 20_000;
export const ITEM = 'extra-bowtie';
// The mark the count is kept under, and the name of the wait between two gifts.
const MARK = 'gifts';
const WAIT = 'generous';

/**
 * Counts one gift that the room accepted from `giver`, { visitorId,
 * personId, admin, guest }: their count after it, null when it did not count
 * (no visitor, a guest, the bow tie already theirs, too soon after the last
 * one). The one that reaches GIFTS_NEEDED hands the bow tie out.
 */
export function countGift(giver, now = Date.now()) {
  if (!giver?.visitorId || giver.guest) return null;
  const owner = settleOwner(giver.visitorId, giver.personId ?? null, now);
  if (!owner || has(owner, ITEM)) return null;
  if (!mayTry(owner, WAIT, GIFT_GAP_MS, now)) return null;
  const count = (markOf(owner, MARK) ?? 0) + 1;
  if (!setMark(owner, MARK, count, now)) return null;
  if (count >= GIFTS_NEEDED) award(giver, ITEM, now, { says: 'se voit offrir' });
  return count;
}
