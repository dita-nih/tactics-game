// main.js — Skyfall Tactics application: screens, interaction, animation.
//
// Owns everything the player sees and touches: the title/scenario-select
// screen, help and result overlays, the battle HUD (turn-order bar, unit
// card, combat forecast, log), the select → move → attack interaction, the
// animation queue that turns logic events into movement and combat effects,
// the enemy phase driver, and the deterministic ?shot= deep links used to
// capture the entry screenshots. Rules live in logic.js; this file never
// decides combat outcomes itself.

import { COLS, ROWS, TILE, TERRAIN, key, manhattan } from './config.js';
import { SCENARIOS } from './maps.js';
import { CLASSES, statsOf } from './units.js';
import {
  newBattle, unitAt, aliveOf, moveRange, rangeBand, inRange, attackTargetsFrom,
  healTargetsFrom, forecast, applyMove, applyAttack, applyHeal, applyWait,
  endPhase, checkEnd, survivingLevels,
} from './logic.js';
import { chooseAction, applyAction, runAiPhase } from './ai.js';
import { prerenderTerrain, drawFrame, spriteCanvas, BOARD_W, BOARD_H } from './render.js';
import { attachInput } from './input.js';
import { sfx, setMuted, startMusic } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
canvas.width = BOARD_W;
canvas.height = BOARD_H;

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1) || 1;

// --------------------------------------------------------------- state

let state = null;
let terrainCanvas = null;
let screen = 'title'; // title | battle | result
let selected = null;
let moveTiles = null;
let attackBandSet = null;
let targetSet = null;
let healSet = null;
let pendingTarget = null; // enemy unit in forecast
let pendingHeal = null;
let movedFrom = null; // {x,y} before the selected unit moved (undo)
let cursor = { x: 1, y: 4 };
let hover = null;
let busy = false;
let campaignLevels = {};
let startLevels = {};
let unlocked = Number(localStorage.getItem('skyfall-unlocked') || 0);
let logShown = 0;

const view = {
  terrain: null, selected: null, moveTiles: null, attackBand: null, targets: null,
  healTargets: null, splashPreview: null, path: null, cursor, effects: [], floaters: [],
  animOffsets: new Map(), time: 0,
};

// --------------------------------------------------------------- clock & animation

let clock = 0;
let lastStamp = 0;
const animations = [];

function animate(dur, fn) {
  return new Promise((resolve) => animations.push({ start: clock, dur, fn, resolve }));
}
const wait = (dur) => animate(dur, () => {});

function frame(stamp) {
  if (!SHOT) {
    if (lastStamp) clock += Math.min(0.05, (stamp - lastStamp) / 1000);
    lastStamp = stamp;
  }
  view.time = clock;
  for (let i = animations.length - 1; i >= 0; i--) {
    const a = animations[i];
    const p = Math.min(1, (clock - a.start) / a.dur);
    a.fn(p);
    if (p >= 1) { animations.splice(i, 1); a.resolve(); }
  }
  view.effects = view.effects.filter((fx) => clock - fx.t0 <= fx.dur);
  view.floaters = view.floaters.filter((f) => clock - f.t0 <= 1.1);
  if (state) drawFrame(ctx, state, view);
  if (!SHOT) requestAnimationFrame(frame);
}

function addFx(kind, x, y, extra = {}) {
  view.effects.push({ kind, x, y, t0: clock, dur: 0.5, seed: (x * 31 + y * 17 + view.effects.length) | 0, ...extra });
}
function addFloater(text, x, y, color, big = false) {
  view.floaters.push({ text, x, y, color, big, t0: clock });
}

const unitById = (id) => state.units.find((u) => u.id === id);

/** Turn logic events into animation, sound and floating numbers. */
async function playEvents(events) {
  for (const ev of events) {
    if (ev.type === 'move') {
      const u = unitById(ev.unitId);
      sfx.move();
      const path = ev.path;
      const fx0 = u.x, fy0 = u.y;
      await animate(path.length * 0.09, (p) => {
        const f = p * (path.length - 1);
        const i = Math.min(path.length - 2, Math.floor(f));
        const frac = f - i;
        const px = (path[i][0] + (path[i + 1][0] - path[i][0]) * frac - fx0) * TILE;
        const py = (path[i][1] + (path[i + 1][1] - path[i][1]) * frac - fy0) * TILE;
        view.animOffsets.set(u.id, [px, py, 1]);
      });
      view.animOffsets.delete(u.id);
    } else if (ev.type === 'attack') {
      const a = unitById(ev.attackerId), d = unitById(ev.defenderId);
      if (a.cls === 'archer') sfx.bow(); else if (a.cls === 'mage') sfx.magic();
      else if (a.cls === 'lancer') sfx.spear(); else sfx.sword();
      const dx = Math.sign(d.x - a.x) * 13, dy = Math.sign(d.y - a.y) * 13;
      await animate(0.22, (p) => {
        const k = Math.sin(p * Math.PI);
        view.animOffsets.set(a.id, [dx * k, dy * k, 1]);
      });
      view.animOffsets.delete(a.id);
    } else if (ev.type === 'hit' || ev.type === 'splash') {
      sfx.hit();
      addFx(ev.type === 'splash' ? 'burst' : 'slash', ev.x, ev.y, { color: '#c99aff' });
      addFloater(`-${ev.amount}`, ev.x, ev.y, ev.type === 'splash' ? '#d9b3ff' : '#ffb04d', ev.amount >= 9);
      const u = unitById(ev.unitId);
      await animate(0.18, (p) => view.animOffsets.set(u.id, [Math.sin(p * 22) * 3 * (1 - p), 0, 1]));
      view.animOffsets.delete(u.id);
    } else if (ev.type === 'miss') {
      sfx.miss();
      addFloater('MISS', ev.x, ev.y, '#cfd6e4');
      await wait(0.22);
    } else if (ev.type === 'heal') {
      sfx.heal();
      addFx('sparkle', ev.x, ev.y, { dur: 0.7 });
      addFloater(`+${ev.amount}`, ev.x, ev.y, '#7dff9e');
      await wait(0.3);
    } else if (ev.type === 'die') {
      sfx.die();
      const u = unitById(ev.unitId);
      await animate(0.45, (p) => view.animOffsets.set(u.id, [0, p * 8, 1 - p]));
      view.animOffsets.delete(u.id);
    } else if (ev.type === 'levelup') {
      sfx.levelup();
      addFx('ring', ev.x, ev.y, { dur: 0.7 });
      addFloater(`LEVEL ${ev.level}!`, ev.x, ev.y, '#ffd94d', true);
      await wait(0.35);
    }
    refreshHud();
  }
}

// --------------------------------------------------------------- HUD

function unitCardHtml(u) {
  if (!u) return '<p class="muted">Select a hero, or hover any unit to inspect it.</p>';
  const c = CLASSES[u.cls];
  const st = statsOf(u);
  const terr = TERRAIN[state.map[u.y][u.x]];
  const range = rangeBand(state, u);
  const status = !u.alive ? 'Fallen' : u.acted ? 'Acted' : u.moved ? 'Moved' : 'Ready';
  const hpPct = Math.round((u.hp / u.maxHp) * 100);
  return `
    <div class="card-head"><span class="side-dot ${u.side}"></span><strong>${u.name}</strong>
      <span class="muted">${c.name}${u.boss ? ' · BOSS' : ''} · Lv ${u.level}</span></div>
    <div class="hpbar"><div class="hpfill ${u.side}" style="width:${hpPct}%"></div><span>${u.hp} / ${u.maxHp} HP</span></div>
    <div class="stats">
      <span>Move <b>${st.move}</b></span><span>Range <b>${range.minR}-${range.maxR}</b></span>
      <span>Dmg <b>${st.dmg}</b></span><span>Def <b>${st.def}</b></span><span>Spd <b>${st.spd}</b></span>
    </div>
    <p class="muted">${c.blurb}</p>
    <p class="muted">Terrain: <b>${terr.name}</b>${terr.def ? ` (+${terr.def} def)` : ''}${terr.evade ? `, ${terr.evade}% evade` : ''}${terr.heal ? `, heals ${terr.heal}/turn` : ''} · ${status}</p>`;
}

function forecastHtml(att, def) {
  const f = forecast(state, att, def);
  const counter = f.canCounter
    ? `<div class="fc-row"><span>${def.name} counters</span><b>${f.counterHit}% · ${f.cMin}-${f.cMax} dmg${f.counterKills ? ' · <em class="bad">lethal!</em>' : ''}</b></div>`
    : `<div class="fc-row"><span>${def.name} counters</span><b>cannot reach</b></div>`;
  const splash = f.splash.length
    ? `<div class="fc-row"><span>Storm splash ${f.splashDamage}</span><b>${f.splash.map((v) => v.name).join(', ')}</b></div>` : '';
  return `
    <h3>Combat Forecast</h3>
    <div class="fc-row"><span>${att.name} → ${def.name}</span><b>${f.hit}% hit</b></div>
    <div class="fc-row"><span>Damage</span><b>${f.dMin}-${f.dMax}${f.kills ? ' · <em class="good">lethal!</em>' : ''}</b></div>
    ${counter}${splash}`;
}

function refreshHud() {
  if (!state) return;
  const sc = SCENARIOS[state.scenarioId];
  $('scenario-name').textContent = `${sc.title}`;
  $('turn-badge').textContent = `Turn ${state.turn}`;
  const phaseEl = $('phase-badge');
  phaseEl.textContent = state.over ? (state.winner === 'player' ? 'VICTORY' : 'DEFEAT')
    : state.phase === 'player' ? 'PLAYER PHASE' : 'ENEMY PHASE';
  phaseEl.className = 'badge ' + (state.phase === 'player' && !state.over ? 'player' : 'enemy');
  $('objective').textContent = `Objective: rout the Ashen Company — ${aliveOf(state, 'enemy').length} enemies remain · ${aliveOf(state, 'player').length} heroes standing`;

  // turn-order bar: fastest first, acted units dimmed
  const bar = $('turn-order');
  bar.innerHTML = '';
  const order = [...state.units].sort((a, b) => statsOf(b).spd - statsOf(a).spd || a.id - b.id);
  for (const u of order) {
    const chip = document.createElement('div');
    chip.className = 'chip ' + u.side + (u.acted && u.alive ? ' acted' : '') + (!u.alive ? ' dead' : '')
      + (selected && selected.id === u.id ? ' selected' : '');
    chip.title = `${u.name} (${CLASSES[u.cls].name}) ${u.hp}/${u.maxHp} HP`;
    chip.appendChild(spriteCanvas(u.cls, u.side, 30));
    const hp = document.createElement('div');
    hp.className = 'chip-hp';
    hp.innerHTML = `<i style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></i>`;
    chip.appendChild(hp);
    bar.appendChild(chip);
  }

  const inspect = pendingTarget || selected || (hover && unitAt(state, hover.x, hover.y)) || unitAt(state, cursor.x, cursor.y);
  $('unit-card').innerHTML = unitCardHtml(inspect && inspect.alive ? inspect : inspect);
  const fc = $('forecast');
  if (pendingTarget && selected) {
    fc.innerHTML = forecastHtml(selected, pendingTarget);
    fc.classList.remove('hidden');
    // mirror the forecast onto the board: damage chip over the defender,
    // counter chip over the attacker when the defender can answer
    const f = forecast(state, selected, pendingTarget);
    view.damageChips = [{
      x: pendingTarget.x, y: pendingTarget.y,
      text: `${f.dMin}-${f.dMax} dmg · ${f.hit}%${f.kills ? ' · LETHAL' : ''}`,
      tone: 'good',
    }];
    if (f.canCounter) {
      view.damageChips.push({
        x: selected.x, y: selected.y,
        text: `counter ${f.cMin}-${f.cMax} · ${f.counterHit}%`,
        tone: 'bad',
        below: true, // attacker and defender are adjacent: stack, don't overlap
      });
    }
  } else {
    fc.classList.add('hidden');
    view.damageChips = null;
  }

  $('btn-attack').classList.toggle('hidden', !pendingTarget);
  $('btn-heal').classList.toggle('hidden', !pendingHeal);
  $('btn-wait').classList.toggle('hidden', !(selected && !pendingTarget && !pendingHeal));
  $('btn-undo').classList.toggle('hidden', !(selected && movedFrom));
  $('btn-end').disabled = busy || state.over || state.phase !== 'player';

  const logEl = $('log');
  const fresh = state.log.slice(logShown);
  if (fresh.length) {
    logShown = state.log.length;
    for (const line of fresh) {
      const p = document.createElement('p');
      p.textContent = line;
      logEl.appendChild(p);
    }
    while (logEl.children.length > 30) logEl.removeChild(logEl.firstChild);
    logEl.scrollTop = logEl.scrollHeight;
  }
}

function showBanner(text, cls) {
  const b = $('banner');
  b.textContent = text;
  b.className = 'show ' + cls;
  if (!SHOT) setTimeout(() => b.classList.remove('show'), 1100);
}

// --------------------------------------------------------------- selection & ranges

function computeRanges() {
  view.selected = selected;
  if (!selected) {
    moveTiles = attackBandSet = targetSet = healSet = null;
    view.moveTiles = view.attackBand = view.targets = view.healTargets = view.path = null;
    view.splashPreview = null;
    return;
  }
  moveTiles = selected.moved ? new Map([[key(selected.x, selected.y), { x: selected.x, y: selected.y, cost: 0, path: [[selected.x, selected.y]] }]])
    : moveRange(state, selected);
  view.moveTiles = moveTiles;
  const band = rangeBand(state, selected);
  attackBandSet = new Set();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const d = manhattan(selected.x, selected.y, x, y);
    if (d >= band.minR && d <= band.maxR) attackBandSet.add(key(x, y));
  }
  view.attackBand = attackBandSet;
  targetSet = new Set(attackTargetsFrom(state, selected, selected.x, selected.y).map((e) => key(e.x, e.y)));
  view.targets = targetSet;
  healSet = new Set(healTargetsFrom(state, selected, selected.x, selected.y).map((a) => key(a.x, a.y)));
  view.healTargets = healSet;
  updatePathPreview();
  updateSplashPreview();
}

function updatePathPreview() {
  view.path = null;
  if (!selected || selected.moved || !hover || !moveTiles) return;
  const tile = moveTiles.get(key(hover.x, hover.y));
  if (tile && tile.path.length > 1) view.path = tile.path;
}

function updateSplashPreview() {
  view.splashPreview = null;
  if (!pendingTarget || !selected || !statsOf(selected).splash) return;
  const set = new Set();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = pendingTarget.x + dx, y = pendingTarget.y + dy;
    if (x >= 0 && y >= 0 && x < COLS && y < ROWS) set.add(key(x, y));
  }
  view.splashPreview = set;
}

function selectUnit(u) {
  selected = u;
  pendingTarget = null;
  pendingHeal = null;
  movedFrom = null;
  cursor = { x: u.x, y: u.y };
  view.cursor = cursor;
  sfx.select();
  computeRanges();
  refreshHud();
}

function deselect() {
  selected = null;
  pendingTarget = null;
  pendingHeal = null;
  movedFrom = null;
  computeRanges();
  refreshHud();
}

// --------------------------------------------------------------- player actions

async function doMove(tile) {
  busy = true;
  movedFrom = { x: selected.x, y: selected.y };
  const events = applyMove(state, selected, tile);
  computeRanges();
  await playEvents(events);
  busy = false;
  computeRanges();
  refreshHud();
}

async function doAttack() {
  if (!pendingTarget || !selected) return;
  busy = true;
  const events = applyAttack(state, selected, pendingTarget);
  pendingTarget = null;
  await playEvents(events);
  busy = false;
  deselect();
  afterPlayerAction();
}

async function doHeal() {
  if (!pendingHeal || !selected) return;
  busy = true;
  const events = applyHeal(state, selected, pendingHeal);
  pendingHeal = null;
  await playEvents(events);
  busy = false;
  deselect();
  afterPlayerAction();
}

function doWait() {
  if (!selected) return;
  applyWait(state, selected);
  deselect();
  afterPlayerAction();
}

function doUndo() {
  if (!selected || !movedFrom) return;
  selected.x = movedFrom.x;
  selected.y = movedFrom.y;
  selected.moved = false;
  movedFrom = null;
  pendingTarget = null;
  pendingHeal = null;
  sfx.select();
  computeRanges();
  refreshHud();
}

function afterPlayerAction() {
  if (state.over) { showResult(); return; }
  if (aliveOf(state, 'player').every((u) => u.acted)) {
    setTimeout(() => { if (!state.over && state.phase === 'player') endPlayerPhase(); }, 350);
  }
}

async function endPlayerPhase() {
  if (busy || state.over || state.phase !== 'player') return;
  busy = true;
  deselect();
  endPhase(state);
  showBanner('ENEMY PHASE', 'enemy');
  sfx.horn();
  refreshHud();
  await wait(0.7);
  const order = aliveOf(state, 'enemy').sort((a, b) => statsOf(b).spd - statsOf(a).spd || a.id - b.id);
  for (const u of order) {
    if (state.over) break;
    if (!u.alive || u.acted) continue;
    const events = applyAction(state, u, chooseAction(state, u));
    await playEvents(events);
    await wait(0.12);
  }
  busy = false;
  if (state.over) { showResult(); return; }
  const healEvents = endPhase(state);
  showBanner(`PLAYER PHASE — TURN ${state.turn}`, 'player');
  sfx.horn();
  await playEvents(healEvents);
  refreshHud();
  if (state.over) showResult();
}

// --------------------------------------------------------------- input handling

function onTile(x, y) {
  if (screen !== 'battle' || busy || !state || state.over || state.phase !== 'player') return;
  cursor = { x, y };
  view.cursor = cursor;
  const clicked = unitAt(state, x, y);
  if (selected) {
    if (pendingTarget && clicked && clicked.id === pendingTarget.id) { doAttack(); return; }
    if (pendingHeal && clicked && clicked.id === pendingHeal.id) { doHeal(); return; }
    if (clicked && clicked.side === 'enemy' && targetSet && targetSet.has(key(x, y))) {
      pendingTarget = clicked;
      pendingHeal = null;
      sfx.select();
      updateSplashPreview();
      refreshHud();
      return;
    }
    if (clicked && clicked.side === 'player' && healSet && healSet.has(key(x, y))) {
      pendingHeal = clicked;
      pendingTarget = null;
      sfx.select();
      refreshHud();
      return;
    }
    if (clicked && clicked.side === 'player' && !clicked.acted && clicked.id !== selected.id && !movedFrom) {
      selectUnit(clicked);
      return;
    }
    if (!selected.moved && moveTiles && moveTiles.has(key(x, y)) && !(x === selected.x && y === selected.y)) {
      doMove(moveTiles.get(key(x, y)));
      return;
    }
    if (x === selected.x && y === selected.y) return;
    sfx.error();
    return;
  }
  if (clicked && clicked.side === 'player' && !clicked.acted) selectUnit(clicked);
  else refreshHud();
}

function onCancel() {
  if (screen !== 'battle' || busy) return;
  if (pendingTarget || pendingHeal) {
    pendingTarget = null; pendingHeal = null;
    updateSplashPreview(); refreshHud();
  } else if (selected && movedFrom) doUndo();
  else if (selected) deselect();
}

function onNextUnit() {
  if (screen !== 'battle' || busy || !state || state.phase !== 'player') return;
  const ready = aliveOf(state, 'player').filter((u) => !u.acted);
  if (!ready.length) return;
  const idx = selected ? ready.findIndex((u) => u.id === selected.id) : -1;
  selectUnit(ready[(idx + 1) % ready.length]);
}

// --------------------------------------------------------------- screens

function showScreen(name) {
  screen = name;
  $('title-screen').classList.toggle('hidden', name !== 'title');
  $('result-screen').classList.toggle('hidden', name !== 'result');
  $('battle-ui').classList.toggle('hidden', name === 'title');
}

function buildScenarioCards() {
  const wrap = $('scenario-cards');
  wrap.innerHTML = '';
  SCENARIOS.forEach((sc, i) => {
    const card = document.createElement('button');
    card.className = 'scenario-card' + (i > unlocked ? ' locked' : '');
    card.innerHTML = `<span class="sc-num">Scenario ${i + 1}</span><strong>${sc.title}</strong>
      <span>${sc.subtitle}</span><span class="muted">${i > unlocked ? 'Win the previous scenario to unlock' : sc.brief}</span>`;
    card.disabled = i > unlocked;
    card.addEventListener('click', () => startScenario(i, campaignLevels));
    wrap.appendChild(card);
  });
}

function startScenario(id, levels = {}) {
  startLevels = { ...levels };
  state = newBattle(id, SEED + id * 101, levels);
  terrainCanvas = prerenderTerrain(state.map);
  view.terrain = terrainCanvas;
  logShown = 0;
  $('log').innerHTML = '';
  selected = null; movedFrom = null; pendingTarget = null; pendingHeal = null;
  busy = false;
  cursor = { x: state.units[0].x, y: state.units[0].y };
  view.cursor = cursor;
  view.effects = []; view.floaters = []; view.animOffsets.clear();
  computeRanges();
  showScreen('battle');
  showBanner(`${SCENARIOS[id].title.toUpperCase()} — PLAYER PHASE`, 'player');
  sfx.horn();
  startMusic();
  refreshHud();
}

function showResult() {
  const won = state.winner === 'player';
  if (won) {
    sfx.victory();
    campaignLevels = survivingLevels(state);
    unlocked = Math.max(unlocked, Math.min(SCENARIOS.length - 1, state.scenarioId + 1));
    localStorage.setItem('skyfall-unlocked', String(unlocked));
  } else sfx.defeat();
  const heroes = aliveOf(state, 'player').length;
  const total = state.units.filter((u) => u.side === 'player').length;
  $('result-title').textContent = won ? 'VICTORY!' : 'DEFEAT';
  $('result-title').className = won ? 'win' : 'lose';
  $('result-text').textContent = won
    ? (state.scenarioId === SCENARIOS.length - 1
      ? 'Warlord Cinder has fallen and the Crown of the Sky-Isle is yours. The drifting isles are free!'
      : `${SCENARIOS[state.scenarioId].title} is won. Your heroes keep their levels for the next battle.`)
    : 'The Ashen Company holds the field. Regroup and try again, commander.';
  $('result-stats').innerHTML = `
    <span>Turns <b>${state.turn}</b></span>
    <span>Heroes standing <b>${heroes}/${total}</b></span>
    <span>Enemies routed <b>${state.stats.playerKills}</b></span>
    <span>Damage dealt <b>${state.stats.playerDamage}</b></span>
    <span>Healing <b>${state.stats.heals}</b></span>`;
  $('btn-next').classList.toggle('hidden', !(won && state.scenarioId < SCENARIOS.length - 1));
  showScreen('result');
  refreshHud();
}

// --------------------------------------------------------------- screenshot deep links

function place(u, x, y, hp) { u.x = x; u.y = y; if (hp !== undefined) u.hp = hp; }
const byName = (name) => state.units.find((u) => u.name === name);

function setupShot(name) {
  clock = 2.0;
  view.time = clock;
  const hideBanner = () => $('banner').classList.remove('show');
  if (name === 'cover') {
    // Crown of the Sky-Isle, mid-clash: cliffs split the field, both forts
    // held, Warlord Cinder in Bram's reach with the forecast open, storm
    // splash and fresh damage numbers on the board.
    startScenario(2, { 0: 2, 1: 2, 2: 2, 3: 1, 4: 2, 5: 1, 6: 1, 7: 1 });
    hideBanner();
    state.turn = 5;
    place(byName('Bram'), 9, 4, 24); // Knight selected, guarding the pass
    place(byName('Sera'), 8, 5, 19);
    place(byName('Tomas'), 7, 3, 16);
    place(byName('Wren'), 6, 4); // Archer on the hill: range 2-4
    place(byName('Ilia'), 6, 6, 13);
    place(byName('Mina'), 7, 5, 15);
    place(byName('Kaito'), 8, 3, 21);
    place(byName('Pell'), 5, 5, 12);
    place(byName('Warlord Cinder'), 10, 4, 26); // boss, forecast target
    place(byName('Doran'), 10, 5, 20);
    place(byName('Rusk'), 9, 6, 14);
    place(byName('Varga'), 9, 3, 18);
    place(byName('Hollis'), 11, 2);
    place(byName('Sable'), 11, 7, 11);
    place(byName('Fenna'), 12, 5);
    place(byName('Marek'), 9, 7, 9);
    place(byName('Odile'), 10, 8);
    view.effects = [
      { kind: 'burst', x: 10, y: 5, t0: 1.82, dur: 0.5, seed: 11, color: '#c99aff' },
      { kind: 'slash', x: 9, y: 6, t0: 1.86, dur: 0.5 },
      { kind: 'sparkle', x: 6, y: 6, t0: 1.8, dur: 0.6 },
    ];
    view.floaters = [
      { text: '-9', x: 10, y: 5, color: '#d9b3ff', big: true, t0: 1.84 },
      { text: '-6', x: 9, y: 6, color: '#ffb04d', big: false, t0: 1.88 },
      { text: '+10', x: 6, y: 6, color: '#8ff5b0', big: false, t0: 1.82 },
    ];
    state.log.push('Wren snipes from the hill — Hollis driven back.');
    state.log.push('Ilia storms the pass: splash catches Doran.');
    state.log.push('Mina mends Ilia (+10). Bram advances on Warlord Cinder — forecast open.');
    logShown = 0; $('log').innerHTML = '';
    selected = byName('Bram');
    cursor = { x: 10, y: 4 };
    view.cursor = cursor;
    hover = { x: 10, y: 4 };
    computeRanges();
    pendingTarget = byName('Warlord Cinder');
    refreshHud();
  } else if (name === 'battle') {
    startScenario(0, {});
    view.cursor = null;
    state.turn = 4;
    state.phase = 'enemy';
    place(byName('Sera'), 6, 4, 9);
    place(byName('Bram'), 6, 5, 18);
    place(byName('Tomas'), 5, 4, 14);
    place(byName('Wren'), 4, 3, 11);
    place(byName('Ilia'), 5, 6);
    place(byName('Mina'), 4, 5);
    place(byName('Sable'), 8, 4); // Mage mid-cast: storm burst on Sera
    place(byName('Rusk'), 8, 5, 12);
    place(byName('Doran'), 9, 4, 22);
    place(byName('Varga'), 9, 6);
    place(byName('Hollis'), 10, 2);
    place(byName('Fenna'), 11, 5);
    byName('Sable').acted = false;
    view.animOffsets.set(byName('Sable').id, [-11, 0, 1]); // mid-cast lunge toward the heroes
    view.effects = [
      { kind: 'burst', x: 6, y: 4, t0: 1.78, dur: 0.5, seed: 42, color: '#c99aff' },
      { kind: 'burst', x: 6, y: 5, t0: 1.82, dur: 0.5, seed: 7, color: '#c99aff' },
      { kind: 'ring', x: 6, y: 4, t0: 1.8, dur: 0.6, color: '#e3c2ff' },
      { kind: 'slash', x: 5, y: 4, t0: 1.85, dur: 0.5 },
    ];
    view.floaters = [
      { text: '-7', x: 6, y: 4, color: '#ffb04d', big: true, t0: 1.8 },
      { text: '-4', x: 6, y: 5, color: '#d9b3ff', big: false, t0: 1.84 },
      { text: '-8', x: 5, y: 4, color: '#ffb04d', big: false, t0: 1.88 },
    ];
    state.log.push('Sable unleashes storm magic on the bridgehead!');
    logShown = 0; $('log').innerHTML = '';
    showBanner('ENEMY PHASE', 'enemy');
    refreshHud();
  } else if (name === 'forecast') {
    startScenario(1, {});
    hideBanner();
    state.turn = 2;
    place(byName('Wren'), 5, 1); // Archer on the hill: range 2-4
    place(byName('Sera'), 4, 4, 21);
    place(byName('Tomas'), 5, 5);
    place(byName('Ilia'), 3, 5, 10);
    place(byName('Bram'), 5, 4);
    place(byName('Mina'), 4, 3);
    place(byName('Kaito'), 6, 5, 20);
    place(byName('Hollis'), 8, 1, 13); // forecast target
    place(byName('Rusk'), 9, 4);
    place(byName('Doran'), 10, 5);
    place(byName('Varga'), 10, 4, 16);
    place(byName('Sable'), 11, 7);
    place(byName('Fenna'), 12, 4);
    place(byName('Marek'), 8, 8);
    place(byName('Odile'), 9, 7);
    selected = byName('Wren');
    cursor = { x: 8, y: 1 };
    view.cursor = cursor;
    computeRanges();
    pendingTarget = byName('Hollis');
    refreshHud();
  } else if (name === 'victory') {
    startScenario(2, { 0: 3, 1: 3, 2: 2, 3: 2, 4: 3, 5: 2, 6: 2, 7: 2 });
    hideBanner();
    state.turn = 9;
    place(byName('Sera'), 9, 4, 14);
    place(byName('Tomas'), 8, 5, 11);
    place(byName('Wren'), 7, 3, 9);
    place(byName('Ilia'), 8, 6, 6);
    place(byName('Bram'), 10, 4, 17);
    place(byName('Mina'), 7, 5, 12);
    place(byName('Kaito'), 9, 6, 8);
    place(byName('Pell'), 6, 4, 5);
    for (const u of state.units) if (u.side === 'enemy') { u.alive = false; u.hp = 0; }
    state.stats = { playerDamage: 168, enemyDamage: 94, playerKills: 9, enemyKills: 0, heals: 37 };
    state.over = true;
    state.winner = 'player';
    view.effects = [{ kind: 'ring', x: 9, y: 4, t0: 1.8, dur: 0.7 }, { kind: 'ring', x: 10, y: 4, t0: 1.85, dur: 0.7 }];
    view.floaters = [{ text: 'LEVEL 4!', x: 9, y: 4, color: '#ffd94d', big: true, t0: 1.85 }];
    showResult();
    refreshHud();
  }
  drawFrame(ctx, state, view);
  window.__shotReady = true;
}

// --------------------------------------------------------------- wiring

attachInput(canvas, {
  onHover(x, y) {
    hover = { x, y };
    updatePathPreview();
    refreshHud();
  },
  onTile,
  onCancel,
  onCursor(dx, dy) {
    cursor = { x: Math.max(0, Math.min(COLS - 1, cursor.x + dx)), y: Math.max(0, Math.min(ROWS - 1, cursor.y + dy)) };
    view.cursor = cursor;
    hover = { ...cursor };
    updatePathPreview();
    refreshHud();
  },
  onConfirm() { onTile(cursor.x, cursor.y); },
  onNextUnit,
  onEndPhase() { endPlayerPhase(); },
  onHelp() { $('help-screen').classList.toggle('hidden'); },
  onMute() { toggleMute(); },
});

function toggleMute() {
  const now = setMuted(!($('btn-mute').dataset.muted === '1'));
  $('btn-mute').dataset.muted = now ? '1' : '0';
  $('btn-mute').textContent = now ? '🔇 Sound Off' : '🔊 Sound On';
}

$('btn-attack').addEventListener('click', doAttack);
$('btn-heal').addEventListener('click', doHeal);
$('btn-wait').addEventListener('click', doWait);
$('btn-undo').addEventListener('click', doUndo);
$('btn-end').addEventListener('click', endPlayerPhase);
$('btn-help').addEventListener('click', () => $('help-screen').classList.remove('hidden'));
$('btn-help-close').addEventListener('click', () => $('help-screen').classList.add('hidden'));
$('btn-mute').addEventListener('click', toggleMute);
$('btn-restart').addEventListener('click', () => startScenario(state.scenarioId, startLevels));
$('btn-menu').addEventListener('click', () => { buildScenarioCards(); showScreen('title'); });
$('btn-next').addEventListener('click', () => startScenario(state.scenarioId + 1, campaignLevels));
$('btn-replay').addEventListener('click', () => startScenario(state.scenarioId, startLevels));
$('btn-result-menu').addEventListener('click', () => { buildScenarioCards(); showScreen('title'); });
$('btn-play').addEventListener('click', () => startScenario(0, campaignLevels));
$('btn-how').addEventListener('click', () => $('help-screen').classList.remove('hidden'));

// Headless test hook: lets tools/test.mjs drive whole battles without a UI.
window.__game = {
  get state() { return state; },
  startScenario,
  forecast,
  /** Run AI-vs-AI to completion; returns the outcome summary. */
  autoPlay(scenarioId = 0, seed = 1, maxPhases = 300) {
    const s = newBattle(scenarioId, seed, {});
    let phases = 0;
    while (!s.over && phases < maxPhases) {
      runAiPhase(s, s.phase);
      phases += 1;
    }
    return {
      winner: s.winner, turn: s.turn, phases, over: s.over,
      playerAlive: aliveOf(s, 'player').length, enemyAlive: aliveOf(s, 'enemy').length,
      stats: s.stats,
    };
  },
  /** Passive heroes (always wait) vs the enemy AI: the AI must win. */
  passiveTest(scenarioId = 0, seed = 1, maxPhases = 300) {
    const s = newBattle(scenarioId, seed, {});
    let phases = 0;
    while (!s.over && phases < maxPhases) {
      if (s.phase === 'player') {
        for (const u of aliveOf(s, 'player')) applyWait(s, u);
        endPhase(s);
      } else runAiPhase(s, 'enemy');
      phases += 1;
    }
    return { winner: s.winner, turn: s.turn, over: s.over, playerAlive: aliveOf(s, 'player').length };
  },
};

buildScenarioCards();
if (SHOT) {
  setupShot(SHOT);
  // repaint a few times so the headless capture always sees the final frame
  setTimeout(() => drawFrame(ctx, state, view), 120);
  setTimeout(() => drawFrame(ctx, state, view), 400);
} else {
  showScreen('title');
  requestAnimationFrame(frame);
}
