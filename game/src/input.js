// input.js — mouse and keyboard controls.
//
// Mouse: click a hero to select it, click a blue tile to move (with a path
// preview on hover), click a red enemy to open the combat forecast and
// click again (or press Attack) to strike. Keyboard: arrows/WASD move the
// cursor, Enter confirms the tile under the cursor, Esc cancels, Tab cycles
// to the next hero who can still act, E or Space ends the phase, H opens
// help, M mutes. All game decisions stay in main.js; this file only turns
// raw events into tile coordinates and named commands.

import { TILE, COLS, ROWS } from './config.js';

export function attachInput(canvas, handlers) {
  const toTile = (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * COLS);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * ROWS);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return { x, y };
  };

  canvas.addEventListener('mousemove', (ev) => {
    const tile = toTile(ev);
    if (tile) handlers.onHover(tile.x, tile.y);
  });
  canvas.addEventListener('click', (ev) => {
    const tile = toTile(ev);
    if (tile) handlers.onTile(tile.x, tile.y);
  });
  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    handlers.onCancel();
  });

  window.addEventListener('keydown', (ev) => {
    const k = ev.key;
    const lower = k.toLowerCase();
    if (k === 'ArrowLeft' || lower === 'a') { handlers.onCursor(-1, 0); ev.preventDefault(); }
    else if (k === 'ArrowRight' || lower === 'd') { handlers.onCursor(1, 0); ev.preventDefault(); }
    else if (k === 'ArrowUp' || lower === 'w') { handlers.onCursor(0, -1); ev.preventDefault(); }
    else if (k === 'ArrowDown' || lower === 's') { handlers.onCursor(0, 1); ev.preventDefault(); }
    else if (k === 'Enter') { handlers.onConfirm(); ev.preventDefault(); }
    else if (k === 'Escape') handlers.onCancel();
    else if (k === 'Tab') { handlers.onNextUnit(); ev.preventDefault(); }
    else if (lower === 'e' || k === ' ') { handlers.onEndPhase(); ev.preventDefault(); }
    else if (lower === 'h') handlers.onHelp();
    else if (lower === 'm') handlers.onMute();
  });

  return { TILE };
}
