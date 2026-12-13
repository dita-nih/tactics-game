// ai.js — the battlefield commander used by the enemy army (and by the
// headless tests to pilot the heroes).
//
// For each unit the AI enumerates every reachable tile and every action from
// that tile (attack each target in range, heal each wounded ally, or wait),
// then scores the options:
//   * expected damage dealt, with a large bonus for a kill and extra weight
//     on finishing wounded units and on high-value targets (Clerics and
//     Mages first — removing support wins battles);
//   * mage splash value across clustered enemies;
//   * healing value, weighted by how wounded the ally is;
//   * position: terrain defense/evade of the destination, a penalty for
//     standing where several foes could strike next phase (threat map),
//     archers preferring maximum range and hills, wounded units retreating
//     toward their Cleric or a fort;
//   * focus fire emerges naturally: every unit prefers the same soft target.
// Ties are broken by a small seeded jitter so replays stay deterministic.

import { terrainAt, manhattan, key } from './config.js';
import {
  aliveOf, other, moveRange, attackTargetsFrom, healTargetsFrom,
  forecast, applyMove, applyAttack, applyHeal, applyWait, endPhase,
} from './logic.js';
import { statsOf } from './units.js';
import { nextFloat } from './rng.js';

const TARGET_VALUE = { cleric: 14, mage: 12, archer: 8, lancer: 6, blade: 5, knight: 3 };

/** Tiles the opposing side could attack next phase, with rough incoming damage. */
function threatMap(state, side) {
  const threat = new Map();
  for (const foe of aliveOf(state, other(side))) {
    const range = moveRange(state, foe);
    const st = statsOf(foe);
    const reach = new Set();
    for (const tile of range.values()) {
      for (let dx = -st.maxR - 1; dx <= st.maxR + 1; dx++) {
        for (let dy = -st.maxR - 1; dy <= st.maxR + 1; dy++) {
          const d = Math.abs(dx) + Math.abs(dy);
          if (d >= st.minR && d <= st.maxR + (foe.cls === 'archer' ? 1 : 0)) {
            reach.add(key(tile.x + dx, tile.y + dy));
          }
        }
      }
    }
    for (const k of reach) threat.set(k, (threat.get(k) || 0) + st.dmg);
  }
  return threat;
}

function positionScore(state, unit, x, y, threat) {
  const t = terrainAt(state.map, x, y);
  let score = t.def * 2.2 + t.evade * 0.12;
  if (t.heal && unit.hp < unit.maxHp) score += 4;
  if (unit.cls === 'archer' && state.map[y][x] === 'H') score += 5;
  const incoming = threat.get(key(x, y)) || 0;
  const frailty = unit.hp <= 10 ? 1.6 : unit.hp <= 16 ? 1.15 : 0.8;
  score -= incoming * 0.55 * frailty;
  // Stay near allies (mutual support, Knight aura) but do not clump for mages.
  let nearestAlly = 99;
  for (const a of aliveOf(state, unit.side)) {
    if (a.id === unit.id) continue;
    nearestAlly = Math.min(nearestAlly, manhattan(x, y, a.x, a.y));
  }
  if (nearestAlly > 4) score -= (nearestAlly - 4) * 1.2;
  if (nearestAlly === 1) score -= 1.5; // splash risk
  return score;
}

function attackScore(state, unit, x, y, target, threat) {
  const f = forecast(state, unit, target, x, y);
  const expected = (f.hit / 100) * ((f.dMin + f.dMax) / 2);
  let score = expected * 2.4;
  score += TARGET_VALUE[target.cls] || 4;
  if (target.boss) score += 10;
  if (f.kills) score += 30;
  else if (f.dMax >= target.hp) score += 12;
  score += (1 - target.hp / target.maxHp) * 10; // finish the wounded
  // Splash: value every extra victim, allies count against.
  for (const v of f.splash) {
    const val = f.splashDamage * 1.6 + (v.hp <= f.splashDamage ? 18 : 0);
    score += v.side === unit.side ? -val * 1.4 : val;
  }
  // Counterattack risk.
  if (f.canCounter && !f.kills) {
    score -= (f.counterHit / 100) * ((f.cMin + f.cMax) / 2) * 1.5;
    if (f.counterKills) score -= 16;
  }
  // Archers and mages prefer to strike from as far away as possible.
  if (unit.cls === 'archer' || unit.cls === 'mage') score += manhattan(x, y, target.x, target.y) * 0.8;
  score += positionScore(state, unit, x, y, threat);
  return score;
}

function healScore(state, unit, x, y, target, threat) {
  const missing = target.maxHp - target.hp;
  let score = Math.min(missing, statsOf(unit).heal) * 2.6;
  if (target.hp <= 8) score += 16; // save the dying first
  score += (TARGET_VALUE[target.cls] || 4) * 0.5;
  score += positionScore(state, unit, x, y, threat);
  return score;
}

function advanceScore(state, unit, x, y, threat) {
  // No attack available: move toward the nearest foe (or, when badly hurt,
  // toward the friendly Cleric / nearest fort).
  const foes = aliveOf(state, other(unit.side));
  let score = positionScore(state, unit, x, y, threat);
  const hurt = unit.hp <= unit.maxHp * 0.32;
  const cleric = aliveOf(state, unit.side).find((a) => a.cls === 'cleric' && a.id !== unit.id);
  if (hurt && (cleric || unit.cls !== 'cleric')) {
    let refuge = cleric ? manhattan(x, y, cleric.x, cleric.y) : 99;
    for (let fy = 0; fy < state.map.length; fy++) {
      for (let fx = 0; fx < state.map[fy].length; fx++) {
        if (state.map[fy][fx] === 'B') refuge = Math.min(refuge, manhattan(x, y, fx, fy));
      }
    }
    score -= refuge * 2.2;
    if (unit.cls === 'cleric') score += 6; // clerics fall back and keep healing
    return score;
  }
  if (unit.cls === 'cleric') {
    // Clerics shadow the army: stay near the most wounded ally.
    const wounded = aliveOf(state, unit.side).filter((a) => a.id !== unit.id && a.hp < a.maxHp);
    const anchor = wounded.sort((a, b) => a.hp - b.hp)[0] || aliveOf(state, unit.side).find((a) => a.id !== unit.id);
    if (anchor) score -= manhattan(x, y, anchor.x, anchor.y) * 1.6;
    return score;
  }
  let nearest = 99;
  for (const f of foes) nearest = Math.min(nearest, manhattan(x, y, f.x, f.y));
  score -= nearest * 2.0;
  // Knights lead the advance; archers hang back a step.
  if (unit.cls === 'archer') score -= Math.abs(nearest - 3) * 1.4;
  return score;
}

/** Choose (but do not apply) the best action for one unit. */
export function chooseAction(state, unit) {
  const threat = threatMap(state, unit.side);
  const range = moveRange(state, unit);
  let best = null;
  const consider = (score, tile, action) => {
    const jitter = nextFloat(state.rng) * 0.6;
    if (!best || score + jitter > best.score) best = { score: score + jitter, tile, action };
  };
  for (const tile of range.values()) {
    for (const target of attackTargetsFrom(state, unit, tile.x, tile.y)) {
      // Clerics only attack when nobody needs healing more.
      const s = attackScore(state, unit, tile.x, tile.y, target, threat) - (unit.cls === 'cleric' ? 14 : 0);
      consider(s, tile, { kind: 'attack', targetId: target.id });
    }
    for (const target of healTargetsFrom(state, unit, tile.x, tile.y)) {
      consider(healScore(state, unit, tile.x, tile.y, target, threat), tile, { kind: 'heal', targetId: target.id });
    }
    consider(advanceScore(state, unit, tile.x, tile.y, threat), tile, { kind: 'wait' });
  }
  return best;
}

/** Apply a chosen action; returns the event list for animation. */
export function applyAction(state, unit, choice) {
  const events = [];
  if (choice.tile.x !== unit.x || choice.tile.y !== unit.y) events.push(...applyMove(state, unit, choice.tile));
  const target = state.units.find((u) => u.id === choice.action.targetId);
  if (choice.action.kind === 'attack' && target && target.alive) events.push(...applyAttack(state, unit, target));
  else if (choice.action.kind === 'heal' && target && target.alive) events.push(...applyHeal(state, unit, target));
  else events.push(...applyWait(state, unit));
  return events;
}

/** Run one whole side's phase with the AI. Returns all events. */
export function runAiPhase(state, side) {
  const events = [];
  const order = aliveOf(state, side).sort((a, b) => statsOf(b).spd - statsOf(a).spd || a.id - b.id);
  for (const unit of order) {
    if (state.over) break;
    if (!unit.alive || unit.acted) continue;
    events.push(...applyAction(state, unit, chooseAction(state, unit)));
  }
  if (!state.over) events.push(...endPhase(state));
  return events;
}
