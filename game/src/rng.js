// rng.js — deterministic randomness for Skyfall Tactics.
//
// Every gameplay random decision (hit rolls, damage spread, AI tie-breaks)
// flows through one mulberry32 stream whose 32-bit state lives inside the
// game state object. That makes a whole battle reproducible from its seed:
// the same seed and the same orders always produce the same battle, which
// the headless test suite relies on. Visual-only randomness (particles,
// terrain speckle) uses separate streams seeded from tile coordinates and
// never touches the gameplay stream.

/** Advance a mulberry32 state held in a { s } box; returns a float in [0, 1). */
export function nextFloat(box) {
  box.s = (box.s + 0x6d2b79f5) | 0;
  let t = box.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [0, n) from the stream. */
export function nextInt(box, n) {
  return Math.floor(nextFloat(box) * n);
}

/** A fresh stream box for a numeric seed. */
export function makeRng(seed) {
  return { s: (seed | 0) || 1 };
}

/**
 * A standalone mulberry32 function for purely visual variation (terrain
 * texture, sprite speckle). Seeded per tile so the board looks identical on
 * every load; never used for gameplay.
 */
export function visualRng(seed) {
  const box = makeRng(seed);
  return () => nextFloat(box);
}

/** Stable hash of two small integers, for per-tile visual seeds. */
export function tileSeed(x, y, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + salt * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) | 0;
}
