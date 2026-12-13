// logic.js — the battle engine: state, movement, combat and turn flow.
//
// This module is pure game logic with no DOM access, so the browser UI and
// the headless Node test suite run the exact same rules. Actions return
// event lists ({type:'move'|'hit'|'miss'|'heal'|'die'|'levelup'|...}) that
// the renderer turns into animation, sound and floating numbers; headless
// tests simply ignore them. All randomness comes from state.rng.

import {
  COLS, ROWS, TURN_LIMIT, terrainAt, inBounds, manhattan, key,
  BASE_HIT, HIT_MIN, HIT_MAX, HILL_ACCURACY, DAMAGE_SPREAD,
  XP_PER_HIT, XP_PER_KILL, XP_PER_LEVEL, LEVEL_HP, GUARD_REDUCTION, LANCER_VS_KNIGHT,
} from './config.js';
import { SCENARIOS } from './maps.js';
import { CLASSES, PLAYER_ROSTER, makeUnit, statsOf } from './units.js';
import { makeRng, nextFloat, nextInt } from './rng.js';

/** Create a fresh battle state for a scenario. `levels` carries campaign hero levels. */
export function newBattle(scenarioId, seed = 1, levels = {}) {
  const sc = SCENARIOS[scenarioId];
  const units = [];
  let id = 1;
  for (const [rosterIdx, x, y] of sc.player) {
    const [cls, name] = PLAYER_ROSTER[rosterIdx];
    units.push(makeUnit(id++, 'player', cls, name, x, y, levels[rosterIdx] || 1));
  }
  for (const [cls, name, x, y, level = 1, boss = false] of sc.enemy) {
    const u = makeUnit(id++, 'enemy', cls, name, x, y, level);
    u.boss = !!boss;
    units.push(u);
  }
  return {
    scenarioId, map: sc.map, units, turn: 1, phase: 'player',
    rng: makeRng(seed), seed,
    over: false, winner: null, // 'player' | 'enemy'
    stats: { playerDamage: 0, enemyDamage: 0, playerKills: 0, enemyKills: 0, heals: 0 },
    log: [`${sc.title} — ${sc.subtitle}.`],
  };
}

export const unitAt = (state, x, y) => state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
export const aliveOf = (state, side) => state.units.filter((u) => u.alive && u.side === side);
export const other = (side) => (side === 'player' ? 'enemy' : 'player');

/** Tiles a unit can move to (Dijkstra over terrain cost), with paths. Occupied tiles block. */
export function moveRange(state, unit) {
  const st = statsOf(unit);
  const dist = new Map([[key(unit.x, unit.y), 0]]);
  const prev = new Map();
  const queue = [[0, unit.x, unit.y]];
  while (queue.length) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[bi][0]) bi = i;
    const [d, x, y] = queue.splice(bi, 1)[0];
    if (d > dist.get(key(x, y))) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const cost = terrainAt(state.map, nx, ny).cost;
      if (!Number.isFinite(cost)) continue;
      const occ = unitAt(state, nx, ny);
      if (occ && occ.id !== unit.id) continue; // cannot pass through or stop on a unit
      const nd = d + cost;
      if (nd > st.move) continue;
      if (nd < (dist.get(key(nx, ny)) ?? Infinity)) {
        dist.set(key(nx, ny), nd);
        prev.set(key(nx, ny), key(x, y));
        queue.push([nd, nx, ny]);
      }
    }
  }
  const tiles = new Map();
  for (const [k, d] of dist) {
    const [x, y] = k.split(',').map(Number);
    const path = [];
    let cur = k;
    while (cur) { const [px, py] = cur.split(',').map(Number); path.unshift([px, py]); cur = prev.get(cur); }
    tiles.set(k, { x, y, cost: d, path });
  }
  return tiles;
}

/** Attack range band of a unit standing at (x, y); hills extend archers. */
export function rangeBand(state, unit, x = unit.x, y = unit.y) {
  const st = statsOf(unit);
  let maxR = st.maxR;
  if (unit.cls === 'archer' && state.map[y][x] === 'H') maxR += 1;
  return { minR: st.minR, maxR };
}

export const inRange = (state, unit, tx, ty, fromX = unit.x, fromY = unit.y) => {
  const d = manhattan(fromX, fromY, tx, ty);
  const band = rangeBand(state, unit, fromX, fromY);
  return d >= band.minR && d <= band.maxR;
};

/** Enemy units this unit could attack if it stood at (x, y). */
export function attackTargetsFrom(state, unit, x, y) {
  return aliveOf(state, other(unit.side)).filter((e) => inRange(state, unit, e.x, e.y, x, y));
}

/** Allied units (not self) a Cleric could heal from (x, y). */
export function healTargetsFrom(state, unit, x, y) {
  if (!statsOf(unit).heal) return [];
  return aliveOf(state, unit.side).filter((a) => a.id !== unit.id && a.hp < a.maxHp && inRange(state, unit, a.x, a.y, x, y));
}

/** Knight Guard aura: 2 if a friendly Knight stands beside the defender. */
export function guardBonus(state, defender) {
  const guarded = state.units.some((u) => u.alive && u.side === defender.side && u.cls === 'knight'
    && u.id !== defender.id && manhattan(u.x, u.y, defender.x, defender.y) === 1);
  return guarded ? GUARD_REDUCTION : 0;
}

/** Hit chance (percent) of attacker against defender, from attacker's tile. */
export function hitChance(state, attacker, defender, fromX = attacker.x, fromY = attacker.y) {
  let hit = BASE_HIT - terrainAt(state.map, defender.x, defender.y).evade;
  if (state.map[fromY][fromX] === 'H') hit += HILL_ACCURACY;
  return Math.max(HIT_MIN, Math.min(HIT_MAX, hit));
}

/** Damage range [min, max] before the hit roll, including all modifiers. */
export function damageRange(state, attacker, defender) {
  const a = statsOf(attacker), d = statsOf(defender);
  let base = a.dmg;
  if (attacker.cls === 'lancer' && defender.cls === 'knight') base += LANCER_VS_KNIGHT;
  const reduction = d.def + terrainAt(state.map, defender.x, defender.y).def + guardBonus(state, defender);
  return [Math.max(1, base - reduction), Math.max(1, base + DAMAGE_SPREAD - reduction)];
}

/**
 * Combat forecast shown before confirming an attack: hit chances, damage
 * ranges, whether the defender can counter, and mage splash victims.
 */
export function forecast(state, attacker, defender, fromX = attacker.x, fromY = attacker.y) {
  const [dMin, dMax] = damageRange(state, attacker, defender);
  const canCounter = inRange(state, defender, fromX, fromY);
  const [cMin, cMax] = canCounter ? damageRange(state, defender, attacker) : [0, 0];
  const splash = [];
  if (statsOf(attacker).splash) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const v = unitAt(state, defender.x + dx, defender.y + dy);
      if (v && v.id !== attacker.id) splash.push(v);
    }
  }
  return {
    hit: hitChance(state, attacker, defender, fromX, fromY), dMin, dMax,
    kills: dMin >= defender.hp, canCounter,
    counterHit: canCounter ? hitChance(state, defender, attacker) : 0, cMin, cMax,
    counterKills: canCounter && cMin >= attacker.hp,
    splash, splashDamage: statsOf(attacker).splash,
  };
}

function gainXp(state, unit, amount, events) {
  if (!unit.alive) return;
  unit.xp += amount;
  while (unit.xp >= XP_PER_LEVEL) {
    unit.xp -= XP_PER_LEVEL;
    unit.level += 1;
    unit.maxHp += LEVEL_HP;
    unit.hp = Math.min(unit.maxHp, unit.hp + LEVEL_HP);
    events.push({ type: 'levelup', unitId: unit.id, level: unit.level, x: unit.x, y: unit.y });
    state.log.push(`${unit.name} reached level ${unit.level}!`);
  }
}

function dealDamage(state, source, target, amount, events, kind) {
  target.hp -= amount;
  if (source) {
    if (source.side === 'player') state.stats.playerDamage += amount; else state.stats.enemyDamage += amount;
  }
  events.push({ type: kind, unitId: target.id, amount, x: target.x, y: target.y, hpAfter: Math.max(0, target.hp) });
  if (target.hp <= 0 && target.alive) {
    target.alive = false;
    target.hp = 0;
    if (source) {
      if (source.side === 'player') state.stats.playerKills += 1; else state.stats.enemyKills += 1;
      gainXp(state, source, XP_PER_KILL, events);
    }
    events.push({ type: 'die', unitId: target.id, x: target.x, y: target.y });
    state.log.push(`${target.name} fell!`);
  }
}

/** One strike (no counter logic): rolls hit, damage, mage splash. */
function strike(state, attacker, defender, events, isCounter) {
  const chance = hitChance(state, attacker, defender);
  if (nextFloat(state.rng) * 100 >= chance) {
    events.push({ type: 'miss', unitId: defender.id, attackerId: attacker.id, x: defender.x, y: defender.y, counter: isCounter });
    state.log.push(`${attacker.name} missed ${defender.name}.`);
    return;
  }
  const [dMin] = damageRange(state, attacker, defender);
  const amount = dMin + nextInt(state.rng, DAMAGE_SPREAD + 1);
  events.push({ type: 'attack', attackerId: attacker.id, defenderId: defender.id, counter: isCounter });
  dealDamage(state, attacker, defender, amount, events, 'hit');
  state.log.push(`${attacker.name} hit ${defender.name} for ${amount}.`);
  gainXp(state, attacker, XP_PER_HIT, events);
  // Mage storm splash: fixed damage to every unit beside the target.
  const splash = statsOf(attacker).splash;
  if (splash && !isCounter) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const v = unitAt(state, defender.x + dx, defender.y + dy);
      if (v && v.id !== attacker.id) dealDamage(state, attacker, v, splash, events, 'splash');
    }
  }
}

/** Full attack action: strike, then counterattack if the defender survives in range. */
export function applyAttack(state, attacker, defender) {
  const events = [];
  strike(state, attacker, defender, events, false);
  if (defender.alive && attacker.alive && inRange(state, defender, attacker.x, attacker.y)) {
    strike(state, defender, attacker, events, true);
  }
  attacker.acted = true;
  checkEnd(state, events);
  return events;
}

/** Cleric heal action. */
export function applyHeal(state, healer, target) {
  const events = [];
  const amount = Math.min(statsOf(healer).heal, target.maxHp - target.hp);
  target.hp += amount;
  state.stats.heals += amount;
  events.push({ type: 'heal', unitId: target.id, amount, x: target.x, y: target.y });
  state.log.push(`${healer.name} healed ${target.name} for ${amount}.`);
  gainXp(state, healer, XP_PER_HIT, events);
  healer.acted = true;
  return events;
}

/** Move a unit along a precomputed path (from moveRange). */
export function applyMove(state, unit, tile) {
  unit.x = tile.x;
  unit.y = tile.y;
  unit.moved = true;
  return [{ type: 'move', unitId: unit.id, path: tile.path }];
}

export function applyWait(state, unit) {
  unit.acted = true;
  return [{ type: 'wait', unitId: unit.id }];
}

/** Fort healing + fresh action flags for the side whose phase begins. */
export function beginPhase(state, side) {
  const events = [];
  state.phase = side;
  for (const u of aliveOf(state, side)) {
    u.acted = false;
    u.moved = false;
    const heal = terrainAt(state.map, u.x, u.y).heal || 0;
    if (heal && u.hp < u.maxHp) {
      const amount = Math.min(heal, u.maxHp - u.hp);
      u.hp += amount;
      events.push({ type: 'heal', unitId: u.id, amount, x: u.x, y: u.y, fort: true });
    }
  }
  return events;
}

/** End the current phase; increments the turn counter after the enemy phase. */
export function endPhase(state) {
  if (state.over) return [];
  if (state.phase === 'player') return beginPhase(state, 'enemy');
  state.turn += 1;
  if (state.turn > TURN_LIMIT) {
    state.over = true;
    state.winner = 'enemy';
    state.log.push('The turn limit was reached — the Ashen Company holds the field.');
    return [{ type: 'end', winner: 'enemy', reason: 'turnlimit' }];
  }
  return beginPhase(state, 'player');
}

export function checkEnd(state, events = []) {
  if (state.over) return events;
  if (aliveOf(state, 'enemy').length === 0) {
    state.over = true; state.winner = 'player';
    state.log.push('Victory! The Ashen Company is routed.');
    events.push({ type: 'end', winner: 'player' });
  } else if (aliveOf(state, 'player').length === 0) {
    state.over = true; state.winner = 'enemy';
    state.log.push('Defeat — every hero has fallen.');
    events.push({ type: 'end', winner: 'enemy' });
  }
  return events;
}

/** Campaign levels of surviving heroes, to carry into the next scenario. */
export function survivingLevels(state) {
  const levels = {};
  state.units.filter((u) => u.side === 'player').forEach((u, i) => { levels[i] = u.level; });
  return levels;
}
