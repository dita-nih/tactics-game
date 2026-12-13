// config.js — board geometry, terrain rules and combat constants.
//
// The board is 13x10 tiles. Terrain is stored as one character per tile in
// the scenario maps (see maps.js); this file says what each character means:
// movement cost (Infinity = impassable), the defense bonus a unit standing
// there receives, and any special rule (hill range, fort healing).

export const COLS = 13;
export const ROWS = 10;
export const TILE = 56; // canvas pixels per tile; board is 728x560
export const TURN_LIMIT = 40; // reaching it without victory is a defeat

export const TERRAIN = {
  '.': { name: 'Plain', cost: 1, def: 0, evade: 0 },
  F: { name: 'Forest', cost: 2, def: 2, evade: 15 }, // cover: harder to hit, +2 defense
  H: { name: 'Hill', cost: 2, def: 1, evade: 0 }, // high ground: archers +1 range, +10 accuracy
  B: { name: 'Fort', cost: 1, def: 3, evade: 5, heal: 3 }, // restores 3 HP at phase start
  W: { name: 'River', cost: Infinity, def: 0, evade: 0 },
  C: { name: 'Cliff', cost: Infinity, def: 0, evade: 0 },
  b: { name: 'Bridge', cost: 1, def: 0, evade: 0 },
};

export const terrainAt = (map, x, y) => TERRAIN[map[y][x]] || TERRAIN['.'];
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const key = (x, y) => x + ',' + y;

// Combat constants. Hit chance starts at 90, forest cover subtracts 15,
// attacking from a hill adds 10; the result is clamped to [55, 98] so no
// attack is ever hopeless or certain. Damage is the class damage plus a
// 0..2 spread, minus the defender's defense, terrain defense and any Knight
// guard reduction, with a floor of 1.
export const BASE_HIT = 90;
export const HIT_MIN = 55;
export const HIT_MAX = 98;
export const HILL_ACCURACY = 10;
export const DAMAGE_SPREAD = 2;
export const XP_PER_HIT = 30;
export const XP_PER_KILL = 70;
export const XP_PER_LEVEL = 100;
export const LEVEL_HP = 3; // max HP gained per level (and healed immediately)
export const GUARD_REDUCTION = 2; // Knight aura: adjacent allies take 2 less damage
export const LANCER_VS_KNIGHT = 4; // Lancer bonus damage against Knights
