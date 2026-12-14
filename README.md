# Skyfall Tactics — 3 Campaign Battles, 6 Classes, Terrain Combat & Damage Forecasts

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/dita-nih/tactics-game/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/dita-nih/tactics-game/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

A complete turn-based tactics game for the browser: command six heroes across
three campaign battles against Warlord Cinder's Ashen Company on the drifting
sky-isles. Grid movement with terrain, six distinct unit classes, combat
forecasts with counterattacks, a competent enemy AI, XP and levels that carry
through the campaign, synthesized sound and music — all in plain HTML/CSS/JS
with no build step and no network requests.

## How to play

Open `game/index.html` in a desktop browser (or run `node serve.ts` and visit
http://localhost:8080), then pick **Play Campaign** or a scenario.

- Click a hero to see their **movement range (blue)** and **attack range (red)**.
- Click a blue tile to move (hover shows the path), then click a red enemy to
  open the **combat forecast**: hit chance, damage range, counterattack risk,
  and mage splash victims. Click again or press **Attack!** to strike.
- Clerics click a wounded ally to heal. **Wait** ends a hero's turn,
  **Undo Move** takes back a move before acting, **End Turn** hands over to
  the enemy AI.
- Win by routing the entire enemy army; lose if every hero falls or 40 turns pass.
- Keyboard: arrows/WASD move the cursor, Enter confirms, Esc cancels,
  Tab jumps to the next ready hero, E ends the turn, H help, M mute.

## Features

- **6 classes**: Blade (balanced), Lancer (range 1–2, +4 vs Knights), Archer
  (range 2–3, +1 from hills), Mage (storm splash), Knight (Guard aura),
  Cleric (heals 10).
- **Terrain tactics**: forests grant cover and defense, hills boost accuracy
  and archer range, forts heal, rivers and cliffs block movement, bridges
  create chokepoints.
- **Enemy AI** that focus-fires, finishes wounded heroes, hunts Clerics and
  Mages, uses cover and hills, keeps archers at range, retreats to heal, and
  avoids standing in your threat range.
- **3-scenario campaign** (Ember Ford → Thornwood Ambush → Crown of the
  Sky-Isle) with a boss fight, scenario select with unlocks, and hero levels
  carried between battles.
- **Deterministic engine**: all randomness flows from a seeded mulberry32
  stream, so battles are reproducible; the headless test suite plays full
  AI-vs-AI battles from seeds.
- **Procedural everything**: pixel-art sprites and terrain are drawn in code,
  all sound and music are WebAudio synthesis — zero asset files.

## Project structure

```
game/index.html     page shell and overlays (title, help, results)
game/style.css      sky-isle theme and layout
game/src/config.js  board geometry, terrain rules, combat constants
game/src/rng.js     seeded deterministic RNG (mulberry32)
game/src/maps.js    the three campaign scenarios
game/src/units.js   unit classes and rosters
game/src/logic.js   battle engine: movement, combat, forecasts, turn flow
game/src/ai.js      enemy commander (also pilots heroes in tests)
game/src/render.js  canvas terrain, sprites, highlights, effects
game/src/input.js   mouse and keyboard controls
game/src/audio.js   WebAudio sound effects and music
game/src/main.js    screens, HUD, interaction, animation, screenshot hooks
main.ts             make.fun entry program (copies game/ + screenshots/, writes dossier.json)
serve.ts            local static server for development
tools/test.mjs      headless test suite (syntax, AI battles, determinism)
screenshots/        entry screenshots (first by name is the cover)
shots.json          screenshot deep links (?shot=cover|battle|forecast|victory)
```

## Development

```
node serve.ts            # play locally at http://localhost:8080
node tools/test.mjs      # run the headless test suite
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # build the entry output
```

## License

MIT — see `LICENSE`.
