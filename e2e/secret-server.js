// @ts-check
// Loaded before local-server.js by the browser tests of the surprise files
// (node --import, from secret-harness.js): the cook asks the tests' own
// question, and the house draws from a seeded generator, so that the same
// test meets the same cards and the same pockets every time. The real answer
// is never in a test.

import { hashOf, resetSecret } from '../lib/secret.js';
import { resetRoulette } from '../lib/secret-roulette.js';
import { resetPurse } from '../lib/secret-table.js';

/** A small seeded generator (mulberry32): the same `seed`, the same numbers. */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seed = Number(process.env.E2E_SEED ?? 1);
resetSecret([{ question: 'Le mot des tests ?', hashes: [hashOf('passe')] }]);
resetPurse({ random: seeded(seed) });
resetRoulette({ random: seeded(seed + 1) });
