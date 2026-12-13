// render.js — canvas drawing: terrain, pixel-art unit sprites, highlights
// and combat effects. Everything is procedural (no image files): terrain
// tiles are painted once into an offscreen canvas with per-tile seeded
// texture, and each unit class has a 16x16 pixel sprite defined as text
// rows, tinted teal for heroes and crimson for the Ashen Company.

import { COLS, ROWS, TILE, key } from './config.js';
import { visualRng, tileSeed } from './rng.js';

export const BOARD_W = COLS * TILE;
export const BOARD_H = ROWS * TILE;

// Sprite rows: '.' empty, 'S' skin, 'A' armour (side colour), 'a' armour
// shade, 'W' bright metal/wood, 'w' dark grip, 'H' helm/hair accent,
// 'B' boots, 'E' eye, 'G' gold trim, 'R' robe shade.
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

const PALETTES = {
  player: { A: '#2fb3a6', a: '#177a70', H: '#f4c542', R: '#177a70' },
  enemy: { A: '#e0524d', a: '#a02c28', H: '#ff9f43', R: '#a02c28' },
};
const COMMON = { S: '#f2c79b', W: '#dfe6ee', w: '#6b4a2b', B: '#3a3f4a', E: '#22242c', G: '#ffd94d' };

/** Draw one class sprite centred at (cx, cy); px = pixel size. */
export function drawSprite(ctx, cls, side, cx, cy, px = 3, dimmed = false, bob = 0) {
  const rows = SPRITES[cls];
  const pal = { ...COMMON, ...PALETTES[side] };
  const w = 16 * px;
  const x0 = Math.round(cx - w / 2);
  const y0 = Math.round(cy - w / 2 + bob);
  ctx.save();
  if (dimmed) ctx.globalAlpha = 0.55;
  // soft ground shadow
  ctx.fillStyle = 'rgba(20,30,20,0.28)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + w / 2 - 2, w * 0.34, px * 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      ctx.fillStyle = pal[ch] || '#f0f';
      ctx.fillRect(x0 + c * px, y0 + r * px, px, px);
    }
  }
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

function tileBase(ctx, ch, x, y) {
  const px = x * TILE, py = y * TILE;
  const rnd = visualRng(tileSeed(x, y, 7));
  const checker = (x + y) % 2 === 0;
  const plains = checker ? '#7cab5e' : '#74a357';
  if (ch === 'W' || ch === 'b') {
    ctx.fillStyle = '#3d7fc4';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 10 + i * 16 + rnd() * 4;
      ctx.beginPath();
      ctx.moveTo(px + 4 + rnd() * 8, wy);
      ctx.quadraticCurveTo(px + TILE / 2, wy - 4, px + TILE - 6 - rnd() * 8, wy);
      ctx.stroke();
    }
    if (ch === 'b') {
      ctx.fillStyle = '#b08954';
      ctx.fillRect(px, py + 6, TILE, TILE - 12);
      ctx.fillStyle = '#966f3d';
      for (let i = 0; i < 4; i++) ctx.fillRect(px, py + 12 + i * 11, TILE, 2);
      ctx.fillStyle = '#7c5a30';
      ctx.fillRect(px, py + 4, TILE, 4);
      ctx.fillRect(px, py + TILE - 8, TILE, 4);
    }
    return;
  }
  if (ch === 'C') {
    ctx.fillStyle = '#8a7f74';
    ctx.fillRect(px, py, TILE, TILE);
    ctx.fillStyle = '#75685c';
    ctx.beginPath();
    ctx.moveTo(px + 4, py + TILE - 4); ctx.lineTo(px + TILE / 2, py + 8); ctx.lineTo(px + TILE - 4, py + TILE - 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9c8f82';
    ctx.beginPath();
    ctx.moveTo(px + TILE / 2, py + 8); ctx.lineTo(px + TILE - 4, py + TILE - 4); ctx.lineTo(px + TILE / 2, py + TILE - 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8e2d8';
    ctx.fillRect(px + TILE / 2 - 3, py + 8, 6, 5);
    return;
  }
  ctx.fillStyle = ch === 'F' ? '#5d8a47' : ch === 'H' ? '#a8a06a' : ch === 'B' ? '#8f9aa3' : plains;
  ctx.fillRect(px, py, TILE, TILE);
  // speckle texture
  ctx.fillStyle = 'rgba(0,0,0,0.07)';
  for (let i = 0; i < 7; i++) ctx.fillRect(px + rnd() * (TILE - 4), py + rnd() * (TILE - 4), 3, 2);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let i = 0; i < 5; i++) ctx.fillRect(px + rnd() * (TILE - 4), py + rnd() * (TILE - 4), 3, 2);
  if (ch === 'F') {
    const tree = (tx, ty, s) => {
      ctx.fillStyle = '#5d4023';
      ctx.fillRect(tx - 2, ty + 6 * s, 4, 6 * s);
      ctx.fillStyle = '#2f6b33';
      ctx.beginPath(); ctx.moveTo(tx, ty - 12 * s); ctx.lineTo(tx - 9 * s, ty + 8 * s); ctx.lineTo(tx + 9 * s, ty + 8 * s); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3c8542';
      ctx.beginPath(); ctx.moveTo(tx, ty - 12 * s); ctx.lineTo(tx, ty + 8 * s); ctx.lineTo(tx + 9 * s, ty + 8 * s); ctx.closePath(); ctx.fill();
    };
    tree(px + 16 + rnd() * 6, py + 22, 1);
    tree(px + 36 + rnd() * 6, py + 30, 1.15);
    tree(px + 26 + rnd() * 8, py + 44, 0.9);
  } else if (ch === 'H') {
    ctx.strokeStyle = 'rgba(90,80,40,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2 + 6, 16, Math.PI, 0); ctx.stroke();
    ctx.beginPath(); ctx.arc(px + TILE / 2, py + TILE / 2 + 8, 9, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(px + TILE / 2 - 4, py + TILE / 2 - 8, 5, 0, Math.PI * 2); ctx.fill();
  } else if (ch === 'B') {
    ctx.fillStyle = '#aeb8c0';
    ctx.fillRect(px + 6, py + 14, TILE - 12, TILE - 20);
    ctx.fillStyle = '#8f9aa3';
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 8 + i * 11, py + 6, 7, 9);
    ctx.fillStyle = '#6e7880';
    ctx.fillRect(px + TILE / 2 - 4, py + TILE - 18, 8, 12);
    ctx.fillStyle = '#ffd94d';
    ctx.fillRect(px + TILE / 2 - 1, py + 16, 2, 5);
  }
}

/** Pre-render the whole terrain layer for a scenario map. */
export function prerenderTerrain(map) {
  const c = document.createElement('canvas');
  c.width = BOARD_W; c.height = BOARD_H;
  const ctx = c.getContext('2d');
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) tileBase(ctx, map[y][x], x, y);
  ctx.strokeStyle = 'rgba(30,45,25,0.25)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) { ctx.beginPath(); ctx.moveTo(x * TILE + 0.5, 0); ctx.lineTo(x * TILE + 0.5, BOARD_H); ctx.stroke(); }
  for (let y = 0; y <= ROWS; y++) { ctx.beginPath(); ctx.moveTo(0, y * TILE + 0.5); ctx.lineTo(BOARD_W, y * TILE + 0.5); ctx.stroke(); }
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
  const w = 38, h = 5;
  const frac = Math.max(0, unit.hp / unit.maxHp);
  ctx.fillStyle = 'rgba(15,20,15,0.75)';
  ctx.fillRect(cx - w / 2 - 1, topY - 1, w + 2, h + 2);
  ctx.fillStyle = frac > 0.5 ? '#57d977' : frac > 0.25 ? '#ffc94d' : '#ff5a4d';
  ctx.fillRect(cx - w / 2, topY, w * frac, h);
}

/**
 * Draw one frame. `view` carries interaction state:
 * { terrain, selectedId, moveTiles, attackBand:Set, targets:Set, healTargets:Set,
 *   path, cursor:{x,y}, effects, floaters, time, animOffsets:Map(id->[dx,dy,alpha]) }
 */
export function drawFrame(ctx, state, view) {
  ctx.clearRect(0, 0, BOARD_W, BOARD_H);
  ctx.drawImage(view.terrain, 0, 0);
  const t = view.time;

  if (view.moveTiles) {
    for (const tile of view.moveTiles.values()) {
      if (view.selected && tile.x === view.selected.x && tile.y === view.selected.y) continue;
      highlightTile(ctx, tile.x, tile.y, 'rgba(64,140,255,0.42)', 'rgba(140,190,255,0.8)');
    }
  }
  if (view.attackBand) {
    for (const k of view.attackBand) {
      const [x, y] = k.split(',').map(Number);
      if (view.moveTiles && view.moveTiles.has(k)) {
        // overlap of move + attack range: blue fill stays, red inset border marks the strike zone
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
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    view.path.forEach(([x, y], i) => {
      if (i === 0) return;
      ctx.beginPath();
      ctx.arc(x * TILE + TILE / 2, y * TILE + TILE / 2, i === view.path.length - 1 ? 6 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const units = [...state.units].filter((u) => u.alive || (view.animOffsets && view.animOffsets.has(u.id)))
    .sort((a, b) => a.y - b.y || a.id - b.id);
  for (const u of units) {
    const off = (view.animOffsets && view.animOffsets.get(u.id)) || [0, 0, 1];
    const cx = u.x * TILE + TILE / 2 + off[0];
    const cy = u.y * TILE + TILE / 2 + off[1];
    const bob = u.alive && !u.acted ? Math.sin(t * 2.4 + u.id * 1.7) * 1.6 : 0;
    if (view.selected && u.id === view.selected.id) {
      const r = 24 + Math.sin(t * 5) * 2;
      ctx.strokeStyle = '#ffe95e';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy + 4, r, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,233,94,0.5)';
      ctx.beginPath(); ctx.arc(cx, cy + 4, r + 4, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save();
    ctx.globalAlpha = off[2];
    drawSprite(ctx, u.cls, u.side, cx, cy - 2, 3, u.acted && state.phase === u.side, bob);
    ctx.restore();
    if (u.alive) {
      hpBar(ctx, u, cx, u.y * TILE + TILE - 9 + off[1]);
      if (u.level > 1) {
        ctx.fillStyle = '#ffd94d';
        for (let i = 0; i < Math.min(4, u.level - 1); i++) ctx.fillRect(cx - 16 + i * 6, u.y * TILE + TILE - 16 + off[1], 4, 4);
      }
      if (u.boss) {
        ctx.fillStyle = '#ffd94d';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('♛', cx + 18, u.y * TILE + 14 + off[1]);
      }
    }
  }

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
    ctx.font = `bold ${f.big ? 24 : 19}px sans-serif`;
    ctx.lineWidth = 4;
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
