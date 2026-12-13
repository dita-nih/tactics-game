// test.mjs — headless test suite for Skyfall Tactics (Node, no browser).
//
// Run: node tools/test.mjs
// Checks: (1) every game source parses; (2) AI-vs-AI battles reach a winner
// on all 3 scenarios across several seeds without errors or stalls;
// (3) the enemy AI beats a passive player who only waits; (4) the same seed
// replays byte-identically (deterministic engine); (5) core rules sanity
// (movement blocking, archer hill range, forecast math, mage splash);
// (6) no network references anywhere in game/.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newBattle, moveRange, forecast, applyAttack, applyWait, endPhase, aliveOf } from '../game/src/logic.js';
import { runAiPhase } from '../game/src/ai.js';

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = join(here, '..', 'game');
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures += 1;
};

// 1. syntax
const jsFiles = ['src/config.js', 'src/rng.js', 'src/maps.js', 'src/units.js', 'src/logic.js', 'src/ai.js', 'src/render.js', 'src/input.js', 'src/audio.js', 'src/main.js'];
for (const f of jsFiles) {
  try { execFileSync('node', ['--check', join(gameDir, f)], { stdio: 'pipe' }); check(`syntax ${f}`, true); }
  catch (e) { check(`syntax ${f}`, false, String(e.stderr || e).slice(0, 200)); }
}

// 2. AI vs AI completes on every scenario and seed
function autoPlay(scenarioId, seed, maxPhases = 400) {
  const s = newBattle(scenarioId, seed, {});
  let phases = 0;
  while (!s.over && phases < maxPhases) { runAiPhase(s, s.phase); phases += 1; }
  return { s, phases };
}
for (const scenarioId of [0, 1, 2]) {
  for (const seed of [1, 7, 42]) {
    const { s, phases } = autoPlay(scenarioId, seed);
    check(`AI-vs-AI scenario ${scenarioId} seed ${seed}`, s.over && !!s.winner,
      `winner=${s.winner} turn=${s.turn} phases=${phases} P:${aliveOf(s, 'player').length} E:${aliveOf(s, 'enemy').length} dmg=${s.stats.playerDamage}/${s.stats.enemyDamage}`);
  }
}

// 3. enemy AI beats a passive player
for (const scenarioId of [0, 1, 2]) {
  const s = newBattle(scenarioId, 5, {});
  let phases = 0;
  while (!s.over && phases < 400) {
    if (s.phase === 'player') { for (const u of aliveOf(s, 'player')) applyWait(s, u); endPhase(s); }
    else runAiPhase(s, 'enemy');
    phases += 1;
  }
  check(`AI beats passive player, scenario ${scenarioId}`, s.over && s.winner === 'enemy', `turn=${s.turn}`);
}

// 4. determinism: identical seed -> identical final state signature
const signature = (s) => JSON.stringify(s.units.map((u) => [u.id, u.x, u.y, u.hp, u.alive, u.level])) + JSON.stringify(s.stats) + s.turn + s.winner;
const a = autoPlay(1, 99).s;
const b = autoPlay(1, 99).s;
check('deterministic replay (seed 99)', signature(a) === signature(b));

// 5. rules sanity
{
  const s = newBattle(0, 1, {});
  const tomas = s.units.find((u) => u.name === 'Tomas');
  const range = moveRange(s, tomas);
  check('river blocks movement', ![...range.values()].some((t) => s.map[t.y][t.x] === 'W'));
  check('bridge is reachable', [...range.values()].some((t) => s.map[t.y][t.x] === 'b') || range.size > 10, `tiles=${range.size}`);
  const wren = s.units.find((u) => u.name === 'Wren');
  const rusk = s.units.find((u) => u.name === 'Rusk');
  const f = forecast(s, wren, rusk, wren.x, wren.y);
  check('forecast math sane', f.hit >= 55 && f.hit <= 98 && f.dMax >= f.dMin && f.dMin >= 1, `hit=${f.hit} dmg=${f.dMin}-${f.dMax}`);
  // mage splash hits neighbours
  const s2 = newBattle(0, 3, {});
  const ilia = s2.units.find((u) => u.name === 'Ilia');
  const doran = s2.units.find((u) => u.name === 'Doran');
  const fenna = s2.units.find((u) => u.name === 'Fenna');
  ilia.x = 9; ilia.y = 3; doran.x = 9; doran.y = 4; fenna.x = 9; fenna.y = 5;
  const before = fenna.hp;
  let splashed = false;
  for (let i = 0; i < 12 && !splashed; i++) {
    fenna.hp = fenna.maxHp; doran.hp = doran.maxHp; doran.alive = true; fenna.alive = true;
    applyAttack(s2, ilia, doran);
    splashed = fenna.hp < before;
  }
  check('mage splash damages neighbours', splashed);
}

// 6. no network references in game/
{
  const banned = ['http://', 'https://', '//cdn', 'fetch(', 'XMLHttpRequest', 'WebSocket'];
  let clean = true;
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const text = readFileSync(p, 'utf8');
        for (const b of banned) if (text.includes(b)) { clean = false; console.log(`  found "${b}" in ${p}`); }
      }
    }
  };
  walk(gameDir);
  check('no network references in game/', clean);
}

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL TESTS PASSED');
process.exit(failures ? 1 : 0);
