// render.js — canvas painting for Skyfall Tactics: terrain, unit sprites,
// tactical overlays and combat effects. All art is procedural. Terrain is
// baked once per scenario into an offscreen canvas with seeded per-tile
// texture; the board sits on a floating sky-isle slab with a rock rim and
// drifting cloud shadow so the battlefield reads as a place, not a grid.
// Units are 16x16 pixel sprites drawn large with a dark outline pass and a
// team-coloured base ring, so class and allegiance read at a glance.

import { COLS, ROWS, TILE } from './config.js';
import { visualRng, tileSeed } from './rng.js';

export const BOARD_W = COLS * TILE;
export const BOARD_H = ROWS * TILE;

// Sprite rows: '.' empty, 'S' skin, 'A' armour (side colour), 'a' armour
// shade, 'W' bright metal/wood, 'w' dark grip, 'H' helm/hair accent,
// 'B' boots, 'E' eye, 'G' gold trim.
const SPRITES = {
  blade: [
    '..........WW....',
    '.........WW.....',
    '....HH..WW......',
    '...HHHH.W.......',
    '...SSSSw........',
    '...SESS.........',
    '....SS..........',
    '..AAAAAA........',
    '.AAAAAAAA...W...',
    '.SAAAAAAS..WW...',
    '..aAAAAa....W...',
    '...AAAA.........',
    '...A..A.........',
    '...A..A.........',
    '..BB..BB........',
    '................',
  ],
  lancer: [
    '.............W..',
    '.............W..',
    '....HH.......W..',
    '...HHHH......W..',
    '...SSSS......w..',
    '...SESS......w..',
    '....SS.......w..',
    '..AAAAAA.....w..',
    '.AAAAAAAA....w..',
    '.SAAAAAAS....w..',
    '..aAAAAa.....w..',
    '...AAAA......w..',
    '...A..A......w..',
    '...A..A......w..',
    '..BB..BB.....w..',
    '................',
  ],
  archer: [
    '....HH.....ww...',
    '...HHHH...w..W..',
    '..HHHHHH.w....W.',
    '...SSSS..w....W.',
    '...SESS..w....W.',
    '....SS...w....W.',
    '..AAAAAA.w....W.',
    '.AAAAAAAAw....W.',
    '.SAAAAAASw....W.',
    '..aAAAAa.w....W.',
    '...AAAA..w....W.',
    '...A..A...w..W..',
    '...A..A....ww...',
    '...A..A.........',
    '..BB..BB........',
    '................',
  ],
  mage: [
    '.......HH.......',
    '......HHHH......',
    '.....HHHHHH.....',
    '....HHHHHHHH....',
    '...SSSSSS....G..',
    '...SESSES....W..',
    '....SSSS.....w..',
    '..AAAAAA.....w..',
    '.AAAAAAAA....w..',
    '.SAAAAAAS....w..',
    '..aAAAAa.....w..',
    '..AAAAAA.....w..',
    '..AAAAAA.....w..',
    '.AAAAAAAA....w..',
    '.AAAAAAAA....w..',
    '................',
  ],
  knight: [
    '..H..HH..H......',
    '..HH.HHHH.HH....',
    '...HHHHHH.......',
    '...SSSSSS.......',
    '...SESSES.......',
    '....SSSS........',
    '.AAAAAAAAAA.....',
    'AAAAAAAAAAAA.W..',
    'AAGAAAAAAAAGAW..',
    'AAAAAAAAAAAA....',
    'AaAAAAAAAAaA....',
    '.AAAAAAAAAA.....',
    '...AA..AA.......',
    '...AA..AA.......',
    '..BBB..BBB......',
    '................',
  ],
  cleric: [
    '....HH......GG..',
    '...HHHH.....GG..',
    '...SSSS.....G...',
    '...SESS.....W...',
    '....SS......W...',
    '..AAAAAA....W...',
    '.AAAAAAAA...W...',
    '.SAAAAAAS...W...',
    '..aAAAAa....W...',
    '..AAAAAA....W...',
    '..AAAAAA....W...',
    '..AAAAAA....W...',
    '.AAAAAAAA...W...',
    '.AAAAAAAA...W...',
    '.AAAAAAAA.......',
    '................',
  ],
};

// Heroes: bright teal + gold. Ashen Company: deep crimson + ember orange.
// High saturation on purpose — allegiance must survive a thumbnail glance.
const PALETTES = {
  player: { A: '#1fd0bd', a: '#0d7d74', H: '#ffd94d' },
  enemy: { A: '#f0453a', a: '#8f1f1a', H: '#ffab2e' },
};
const COMMON = { S: '#f6cfa3', W: '#eef4fb', w: '#6b4a2b', B: '#2c3038', E: '#1c1e26', G: '#ffd94d' };
const OUTLINE = 'rgba(18,24,20,0.85)';

/** One sprite pass; `silhouette` paints every filled cell in one colour. */
function paintSprite(ctx, rows, pal, x0, y0, px, silhouette) {
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      ctx.fillStyle = silhouette || pal[ch] || '#f0f';
      ctx.fillRect(x0 + c * px, y0 + r * px, px, px);
    }
  }
}

/** Draw one class sprite centred at (cx, cy); px = pixel size. */
export function drawSprite(ctx, cls, side, cx, cy, px = 3, dimmed = false, bob = 0) {
  const rows = SPRITES[cls];
  const pal = { ...COMMON, ...PALETTES[side] };
  const w = 16 * px;
  const x0 = Math.round(cx - w / 2);
  const y0 = Math.round(cy - w / 2 + bob);
  ctx.save();
  if (dimmed) ctx.globalAlpha = 0.55;
  // ground shadow, then a bold team ring so side reads before sprite detail
  ctx.fillStyle = 'rgba(16,26,16,0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + w / 2 - 1, w * 0.38, px * 1.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = side === 'player' ? 'rgba(31,208,189,0.95)' : 'rgba(240,69,58,0.95)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(cx, cy + w / 2 - 1, w * 0.40, px * 2.1, 0, 0, Math.PI * 2);
  ctx.stroke();
  // dark outline pass (four shifted silhouettes), then the colour pass
  paintSprite(ctx, rows, pal, x0 - 1.4, y0, px, OUTLINE);
  paintSprite(ctx, rows, pal, x0 + 1.4, y0, px, OUTLINE);
  paintSprite(ctx, rows, pal, x0, y0 - 1.4, px, OUTLINE);
  paintSprite(ctx, rows, pal, x0, y0 + 1.4, px, OUTLINE);
  paintSprite(ctx, rows, pal, x0, y0, px, null);
  ctx.restore();
}

/** Render a sprite into a small standalone canvas (turn-order bar icons). */
export function spriteCanvas(cls, side, size = 30) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  drawSprite(c.getContext('2d'), cls, side, size / 2, size / 2, size / 16);
  return c;
}

// ------------------------------------------------------------- terrain

function pine(ctx, tx, ty, s, rnd) {
  // layered pine: trunk, three canopy tiers with a lit right face, snow-free
  ctx.fillStyle = 'rgba(20,35,18,0.30)';
  ctx.beginPath(); ctx.ellipse(tx + 3 * s, ty + 11 * s, 10 * s, 3.4 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#4e341c';
  ctx.fillRect(tx - 2 * s, ty + 5 * s, 4 * s, 7 * s);
  const tiers = [[13, 5], [10, -3], [7, -10]];
  for (const [half, lift] of tiers) {
    ctx.fillStyle = '#205c2c';
    ctx.beginPath();
    ctx.moveTo(tx, ty + lift * s - 6 * s);
    ctx.lineTo(tx - half * s, ty + lift * s + 6 * s);
    ctx.lineTo(tx + half * s, ty + lift * s + 6 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2f7d3c';
    ctx.beginPath();
    ctx.moveTo(tx, ty + lift * s - 6 * s);
    ctx.lineTo(tx, ty + lift * s + 6 * s);
    ctx.lineTo(tx + half * s, ty + lift * s + 6 * s);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(190,240,170,0.5)';
    ctx.fillRect(tx - 1.2 * s, ty + lift * s - 5 * s, 2.4 * s, 3 * s);
  }
  void rnd;
}

function tileBase(ctx, ch, x, y) {
  const px = x * TILE, py = y * TILE;
  const rnd = visualRng(tileSeed(x, y, 7));
  const checker = (x + y) % 2 === 0;

  if (ch === 'W' || ch === 'b') {
    // river: deep centre, pale banks, moving sparkle dashes
    const grad = ctx.createLinearGradient(px, py, px + TILE, py);
    grad.addColorStop(0, '#2f6db3');
    grad.addColorStop(0.5, '#4b94d8');
    grad.addColorStop(1, '#2f6db3');
    ctx.fillStyle = grad;
    ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 9 + i * 17 + rnd() * 4;
      ctx.beginPath();
      ctx.moveTo(px + 5 + rnd() * 8, wy);
      ctx.quadraticCurveTo(px + TILE / 2, wy - 5, px + TILE - 7 - rnd() * 8, wy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 6 + rnd() * (TILE - 14), py + 5 + rnd() * (TILE - 10), 5, 2);
    if (ch === 'b') {
      // plank bridge with rails and posts
      ctx.fillStyle = '#a87c46';
      ctx.fillRect(px, py + 7, TILE, TILE - 14);
      ctx.fillStyle = '#c49a5e';
      ctx.fillRect(px, py + 9, TILE, TILE - 18);
      ctx.fillStyle = '#8a6534';
      for (let i = 0; i < 5; i++) ctx.fillRect(px + 3 + i * 11, py + 8, 2, TILE - 16);
      ctx.fillStyle = '#6e4f27';
      ctx.fillRect(px, py + 3, TILE, 5);
      ctx.fillRect(px, py + TILE - 8, TILE, 5);
      ctx.fillRect(px + 4, py + 1, 5, 9); ctx.fillRect(px + TILE - 9, py + 1, 5, 9);
      ctx.fillRect(px + 4, py + TILE - 10, 5, 9); ctx.fillRect(px + TILE - 9, py + TILE - 10, 5, 9);
    }
    return;
  }

  if (ch === 'C') {
    // cliff: stratified rock peak with a bright cap and a cast shadow
    ctx.fillStyle = '#6f6357';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(px + TILE / 2 + 5, py + TILE - 6, 20, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7d6f60';
    ctx.beginPath();
    ctx.moveTo(px + 3, py + TILE - 3); ctx.lineTo(px + TILE / 2 - 3, py + 6); ctx.lineTo(px + TILE - 3, py + TILE - 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#99897a';
    ctx.beginPath();
    ctx.moveTo(px + TILE / 2 - 3, py + 6); ctx.lineTo(px + TILE - 3, py + TILE - 3); ctx.lineTo(px + TILE / 2 + 2, py + TILE - 3); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(40,32,24,0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px + 10, py + TILE - 16); ctx.lineTo(px + TILE - 12, py + TILE - 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 17, py + TILE - 27); ctx.lineTo(px + TILE - 19, py + TILE - 27); ctx.stroke();
    ctx.fillStyle = '#f4efe4';
    ctx.beginPath();
    ctx.moveTo(px + TILE / 2 - 8, py + 15); ctx.lineTo(px + TILE / 2 - 3, py + 6); ctx.lineTo(px + TILE / 2 + 3, py + 15);
    ctx.lineTo(px + TILE / 2 - 1, py + 12); ctx.lineTo(px + TILE / 2 - 4, py + 16); ctx.closePath(); ctx.fill();
    return;
  }

  // ground: plains get a warm two-tone checker with grass tufts and dirt flecks
  const ground = ch === 'F' ? '#4e7d3a' : ch === 'H' ? '#b3a05f' : ch === 'B' ? '#7e8b94' : (checker ? '#86b863' : '#7aab57');
  ctx.fillStyle = ground;
  ctx.fillRect(px, py, TILE, TILE);
  if (ch === '.' || ch === 'F' || ch === 'H') {
    ctx.strokeStyle = 'rgba(46,90,32,0.5)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const gx = px + 5 + rnd() * (TILE - 10), gy = py + 8 + rnd() * (TILE - 12);
      ctx.beginPath();
      ctx.moveTo(gx, gy); ctx.lineTo(gx - 2, gy - 5);
      ctx.moveTo(gx + 2, gy); ctx.lineTo(gx + 3, gy - 6);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(120,92,52,0.20)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(px + 8 + rnd() * (TILE - 16), py + 8 + rnd() * (TILE - 16), 4 + rnd() * 5, 2.4, rnd(), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let i = 0; i < 6; i++) ctx.fillRect(px + rnd() * (TILE - 4), py + rnd() * (TILE - 4), 3, 2);

  if (ch === 'F') {
    pine(ctx, px + 15 + rnd() * 5, py + 24, 1.05, rnd);
    pine(ctx, px + 38 + rnd() * 5, py + 30, 1.25, rnd);
    pine(ctx, px + 26 + rnd() * 7, py + 45, 0.95, rnd);
    pine(ctx, px + 46, py + 14, 0.8, rnd);
  } else if (ch === 'H') {
    // shaded mound: dark skirt, lit crest, contour arcs
    ctx.fillStyle = 'rgba(90,74,32,0.35)';
    ctx.beginPath(); ctx.ellipse(px + TILE / 2, py + TILE / 2 + 12, 23, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c9b878';
    ctx.beginPath(); ctx.ellipse(px + TILE / 2, py + TILE / 2 + 4, 22, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e6d696';
    ctx.beginPath(); ctx.ellipse(px + TILE / 2 - 4, py + TILE / 2 - 2, 13, 9, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(96,80,36,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2 + 6, 17, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.fillStyle = '#8a7a44';
    ctx.fillRect(px + TILE / 2 - 1, py + TILE / 2 - 13, 2, 6);
    ctx.fillStyle = '#f0453a';
    ctx.beginPath();
    ctx.moveTo(px + TILE / 2 + 1, py + TILE / 2 - 13);
    ctx.lineTo(px + TILE / 2 + 10, py + TILE / 2 - 10);
    ctx.lineTo(px + TILE / 2 + 1, py + TILE / 2 - 7);
    ctx.closePath(); ctx.fill();
  } else if (ch === 'B') {
    // fort: stone keep with battlements, gate, lit window and banner
    ctx.fillStyle = 'rgba(20,28,34,0.30)';
    ctx.beginPath(); ctx.ellipse(px + TILE / 2 + 3, py + TILE - 5, 21, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9fb0bc';
    ctx.fillRect(px + 7, py + 15, TILE - 14, TILE - 20);
    ctx.fillStyle = '#c3d2dd';
    ctx.fillRect(px + 7, py + 15, 9, TILE - 20);
    ctx.fillStyle = '#7e8b94';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 8 + i * 11, py + 6, 8, 10);
    ctx.fillStyle = '#5d6a73';
    ctx.fillRect(px + TILE / 2 - 5, py + TILE - 19, 10, 14);
    ctx.fillStyle = '#ffd94d';
    ctx.fillRect(px + TILE / 2 - 2, py + 19, 4, 6);
    ctx.fillStyle = '#39424a';
    ctx.fillRect(px + TILE / 2 - 1, py + 1, 2, 8);
    ctx.fillStyle = '#1fd0bd';
    ctx.beginPath();
    ctx.moveTo(px + TILE / 2 + 1, py + 1);
    ctx.lineTo(px + TILE / 2 + 11, py + 4);
    ctx.lineTo(px + TILE / 2 + 1, py + 8);
    ctx.closePath(); ctx.fill();
  }
}

/** Pre-render the whole terrain layer for a scenario map. */
export function prerenderTerrain(map) {
  const c = document.createElement('canvas');
  c.width = BOARD_W; c.height = BOARD_H;
  const ctx = c.getContext('2d');
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) tileBase(ctx, map[y][x], x, y);
  ctx.strokeStyle = 'rgba(28,44,22,0.28)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) { ctx.beginPath(); ctx.moveTo(x * TILE + 0.5, 0); ctx.lineTo(x * TILE + 0.5, BOARD_H); ctx.stroke(); }
  for (let y = 0; y <= ROWS; y++) { ctx.beginPath(); ctx.moveTo(0, y * TILE + 0.5); ctx.lineTo(BOARD_W, y * TILE + 0.5); ctx.stroke(); }
  // sky-isle rim: rock edge + soft inner shadow so the slab floats
  ctx.strokeStyle = '#5d4c36';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, BOARD_W - 5, BOARD_H - 5);
  ctx.strokeStyle = 'rgba(255,240,200,0.35)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(6, 6, BOARD_W - 12, BOARD_H - 12);
  const vg = ctx.createRadialGradient(BOARD_W / 2, BOARD_H / 2, BOARD_H * 0.42, BOARD_W / 2, BOARD_H / 2, BOARD_H * 0.95);
  vg.addColorStop(0, 'rgba(10,16,10,0)');
  vg.addColorStop(1, 'rgba(10,16,10,0.16)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, BOARD_W, BOARD_H);
  return c;
}

// ------------------------------------------------------------- frame

function highlightTile(ctx, x, y, fill, stroke) {
  ctx.fillStyle = fill;
  ctx.fillRect(x * TILE + 1, y * TILE + 1, TILE - 2, TILE - 2);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4);
  }
}

function hpBar(ctx, unit, cx, topY) {
  const w = 40, h = 6;
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = 'rgba(12,16,12,0.85)';
  ctx.fillRect(cx - w / 2 - 1.5, topY - 1.5, w + 3, h + 3);
  ctx.fillStyle = frac > 0.5 ? '#57e07a' : frac > 0.25 ? '#ffc94d' : '#ff5a4d';
  ctx.fillRect(cx - w / 2, topY, w * frac, h);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(unit.hp), cx, topY + h + 10);
}

/** Rounded forecast chip floating over a unit: "8-10 dmg · 98%". */
function damageChip(ctx, x, y, text, tone, below = false) {
  const cx = x * TILE + TILE / 2;
  const cy = below ? y * TILE + TILE + 4 : y * TILE - 4;
  ctx.save();
  ctx.font = 'bold 13px sans-serif';
  const w = ctx.measureText(text).width + 16;
  const h = 20;
  ctx.fillStyle = tone === 'good' ? 'rgba(16,84,66,0.94)' : 'rgba(110,22,18,0.94)';
  ctx.strokeStyle = tone === 'good' ? '#2ee6c8' : '#ff8a7a';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, below ? cy : cy - h, w, h, 6);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(text, cx, below ? cy + 14 : cy - 6);
  ctx.restore();
}

/**
 * Draw one frame. `view` carries interaction state:
 * { terrain, selectedId, moveTiles, attackBand:Set, targets:Set, healTargets:Set,
 *   path, cursor:{x,y}, effects, floaters, damageChips, time,
 *   animOffsets:Map(id->[dx,dy,alpha]) }
 */
export function drawFrame(ctx, state, view) {
  ctx.clearRect(0, 0, BOARD_W, BOARD_H);
  ctx.drawImage(view.terrain, 0, 0);
  const t = view.time;

  if (view.moveTiles) {
    for (const tile of view.moveTiles.values()) {
      if (view.selected && tile.x === view.selected.x && tile.y === view.selected.y) continue;
      highlightTile(ctx, tile.x, tile.y, 'rgba(64,140,255,0.42)', 'rgba(150,200,255,0.85)');
    }
  }
  if (view.attackBand) {
    for (const k of view.attackBand) {
      const [x, y] = k.split(',').map(Number);
      if (view.moveTiles && view.moveTiles.has(k)) {
        ctx.strokeStyle = 'rgba(255,80,70,0.95)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x * TILE + 5, y * TILE + 5, TILE - 10, TILE - 10);
      } else {
        highlightTile(ctx, x, y, 'rgba(255,70,60,0.30)', 'rgba(255,120,110,0.55)');
      }
    }
  }
  if (view.targets) {
    for (const k of view.targets) {
      const [x, y] = k.split(',').map(Number);
      const pulse = 0.55 + 0.25 * Math.sin(t * 6);
      highlightTile(ctx, x, y, `rgba(255,60,50,${pulse})`, '#ffb3ab');
      // corner brackets make targets pop even at thumbnail size
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      const bx = x * TILE + 4, by = y * TILE + 4, bw = TILE - 8, L = 10;
      for (const [cx2, cy2, sx, sy] of [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bw, 1, -1], [bx + bw, by + bw, -1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(cx2 + sx * L, cy2); ctx.lineTo(cx2, cy2); ctx.lineTo(cx2, cy2 + sy * L);
        ctx.stroke();
      }
    }
  }
  if (view.healTargets) {
    for (const k of view.healTargets) {
      const [x, y] = k.split(',').map(Number);
      highlightTile(ctx, x, y, 'rgba(90,230,140,0.45)', '#b8ffd2');
    }
  }
  if (view.splashPreview) {
    for (const k of view.splashPreview) {
      const [x, y] = k.split(',').map(Number);
      highlightTile(ctx, x, y, 'rgba(190,120,255,0.4)', '#e3c2ff');
    }
  }
  if (view.path && view.path.length > 1) {
    // path as a bold arrow ribbon with a chevron head, not faint dots
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    view.path.forEach(([x, y], i) => {
      const px2 = x * TILE + TILE / 2, py2 = y * TILE + TILE / 2;
      if (i === 0) ctx.moveTo(px2, py2); else ctx.lineTo(px2, py2);
    });
    ctx.stroke();
    const [lx, ly] = view.path[view.path.length - 1];
    const [qx, qy] = view.path[view.path.length - 2];
    const ang = Math.atan2(ly - qy, lx - qx);
    const hx = lx * TILE + TILE / 2, hy = ly * TILE + TILE / 2;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(hx + Math.cos(ang) * 11, hy + Math.sin(ang) * 11);
    ctx.lineTo(hx + Math.cos(ang + 2.5) * 9, hy + Math.sin(ang + 2.5) * 9);
    ctx.lineTo(hx + Math.cos(ang - 2.5) * 9, hy + Math.sin(ang - 2.5) * 9);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  const units = [...state.units].filter((u) => u.alive || (view.animOffsets && view.animOffsets.has(u.id)))
    .sort((a, b) => a.y - b.y || a.id - b.id);
  for (const u of units) {
    const off = (view.animOffsets && view.animOffsets.get(u.id)) || [0, 0, 1];
    const cx = u.x * TILE + TILE / 2 + off[0];
    const cy = u.y * TILE + TILE / 2 + off[1];
    const bob = u.alive && !u.acted ? Math.sin(t * 2.4 + u.id * 1.7) * 1.6 : 0;
    if (view.selected && u.id === view.selected.id) {
      const r = 25 + Math.sin(t * 5) * 2;
      ctx.strokeStyle = '#ffe95e';
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.arc(cx, cy + 4, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,233,94,0.5)';
      ctx.beginPath(); ctx.arc(cx, cy + 4, r + 4.5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save();
    ctx.globalAlpha = off[2];
    drawSprite(ctx, u.cls, u.side, cx, cy - 3, 3.35, u.acted && state.phase === u.side, bob);
    ctx.restore();
    if (u.alive) {
      hpBar(ctx, u, cx, u.y * TILE + TILE - 10 + off[1]);
      // class initial badge: B/L/A/M/K/C reads even when sprites blur
      const badge = { blade: 'B', lancer: 'L', archer: 'A', mage: 'M', knight: 'K', cleric: 'C' }[u.cls] || '?';
      ctx.fillStyle = u.side === 'player' ? '#0d7d74' : '#8f1f1a';
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(cx + 19, u.y * TILE + 9 + off[1], 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(badge, cx + 19, u.y * TILE + 12.5 + off[1]);
      if (u.level > 1) {
        ctx.fillStyle = '#ffd94d';
        for (let i = 0; i < Math.min(4, u.level - 1); i++) ctx.fillRect(cx - 16 + i * 6, u.y * TILE + TILE - 18 + off[1], 4, 4);
      }
      if (u.boss) {
        ctx.fillStyle = '#ffd94d';
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('♛', cx + 20, u.y * TILE + 15 + off[1]);
      }
    }
  }

  for (const chip of view.damageChips || []) damageChip(ctx, chip.x, chip.y, chip.text, chip.tone, chip.below);

  // combat effects
  for (const fx of view.effects || []) {
    const age = t - fx.t0;
    if (age < 0 || age > fx.dur) continue;
    const p = age / fx.dur;
    const cx = fx.x * TILE + TILE / 2, cy = fx.y * TILE + TILE / 2;
    if (fx.kind === 'slash') {
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 10 + p * 20, -0.8 + p * 1.6, 0.6 + p * 1.6);
      ctx.stroke();
      ctx.restore();
    } else if (fx.kind === 'burst') {
      const rnd = visualRng(fx.seed || 1);
      ctx.save();
      ctx.globalAlpha = (1 - p) * 0.35;
      ctx.fillStyle = fx.color || '#c99aff';
      ctx.beginPath(); ctx.arc(cx, cy, 8 + p * 26, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 24; i++) {
        const ang = rnd() * Math.PI * 2;
        const dist = p * (16 + rnd() * 34);
        ctx.globalAlpha = 1 - p;
        ctx.fillStyle = i % 3 ? (fx.color || '#c99aff') : '#ffffff';
        ctx.fillRect(cx + Math.cos(ang) * dist - 2.5, cy + Math.sin(ang) * dist - 2.5, 5, 5);
      }
      ctx.restore();
    } else if (fx.kind === 'sparkle') {
      ctx.save();
      ctx.fillStyle = '#8ff5b0';
      for (let i = 0; i < 7; i++) {
        const sx = cx + Math.sin(i * 2.4 + p * 3) * 14;
        const sy = cy + 16 - p * 34 - (i % 3) * 5;
        ctx.globalAlpha = 1 - p;
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }
      ctx.restore();
    } else if (fx.kind === 'ring') {
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = fx.color || '#ffe95e';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy + 4, 8 + p * 26, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  // floating combat numbers
  ctx.textAlign = 'center';
  for (const f of view.floaters || []) {
    const age = t - f.t0;
    if (age < 0 || age > 1.1) continue;
    const p = age / 1.1;
    ctx.save();
    ctx.globalAlpha = 1 - p * p;
    ctx.font = `bold ${f.big ? 26 : 20}px sans-serif`;
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = 'rgba(20,20,20,0.85)';
    const fx = f.x * TILE + TILE / 2, fy = f.y * TILE + 18 - p * 30;
    ctx.strokeText(f.text, fx, fy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, fx, fy);
    ctx.restore();
  }

  if (view.cursor) {
    const { x, y } = view.cursor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    const m = 5, L = 12;
    const corners = [[x * TILE + m, y * TILE + m, 1, 1], [(x + 1) * TILE - m, y * TILE + m, -1, 1], [x * TILE + m, (y + 1) * TILE - m, 1, -1], [(x + 1) * TILE - m, (y + 1) * TILE - m, -1, -1]];
    for (const [cx2, cy2, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx2 + sx * L, cy2); ctx.lineTo(cx2, cy2); ctx.lineTo(cx2, cy2 + sy * L);
      ctx.stroke();
    }
  }
}
