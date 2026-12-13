// units.js — the six unit classes and the named rosters of both armies.
//
// Each class has a distinct battlefield job:
//   Blade   balanced melee swordfighter, the line holder.
//   Lancer  long spear, attacks at range 1-2 and pierces Knights (+4 damage).
//   Archer  bow, range 2-3 (3-4 from a hill), helpless in melee.
//   Mage    storm magic: every attack splashes onto the target's neighbours.
//   Knight  armoured tank; adjacent allies take 2 less damage (Guard aura).
//   Cleric  heals allies for 10 HP at range 1-2; only a weak staff attack.
//
// `spd` only orders the turn-order bar and breaks AI ties; phases are
// side-based (all of one army acts, then the other), like classic tactics.

export const CLASSES = {
  blade: {
    name: 'Blade', hp: 26, move: 5, minR: 1, maxR: 1, dmg: 9, def: 2, spd: 6,
    blurb: 'Balanced swordfighter. Holds the line anywhere.',
  },
  lancer: {
    name: 'Lancer', hp: 24, move: 6, minR: 1, maxR: 2, dmg: 8, def: 2, spd: 7,
    blurb: 'Spear reach 1-2. +4 damage vs Knights. Fastest legs.',
  },
  archer: {
    name: 'Archer', hp: 18, move: 5, minR: 2, maxR: 3, dmg: 8, def: 0, spd: 8,
    blurb: 'Bow range 2-3, +1 from a hill. Cannot fight up close.',
  },
  mage: {
    name: 'Mage', hp: 17, move: 4, minR: 1, maxR: 2, dmg: 7, def: 0, spd: 4,
    splash: 4, blurb: 'Storm magic splashes 4 damage onto neighbours.',
  },
  knight: {
    name: 'Knight', hp: 34, move: 4, minR: 1, maxR: 1, dmg: 10, def: 4, spd: 3,
    blurb: 'Armoured tank. Adjacent allies take 2 less damage.',
  },
  cleric: {
    name: 'Cleric', hp: 18, move: 5, minR: 1, maxR: 2, dmg: 3, def: 1, spd: 5,
    heal: 10, blurb: 'Heals an ally for 10 HP at range 1-2.',
  },
};

// Roster entries: [classId, name]. Player heroes keep their names (and their
// earned levels) across the campaign; enemy squads are named per scenario.
export const PLAYER_ROSTER = [
  ['blade', 'Sera'],
  ['lancer', 'Tomas'],
  ['archer', 'Wren'],
  ['mage', 'Ilia'],
  ['knight', 'Bram'],
  ['cleric', 'Mina'],
  ['blade', 'Kaito'],
  ['archer', 'Pell'],
];

/** Build a fresh unit object for a battle. */
export function makeUnit(id, side, classId, name, x, y, level = 1) {
  const c = CLASSES[classId];
  const bonusHp = (level - 1) * 3;
  return {
    id, side, cls: classId, name, x, y,
    hp: c.hp + bonusHp, maxHp: c.hp + bonusHp,
    level, xp: 0,
    acted: false, moved: false, alive: true,
    boss: false,
  };
}

/** Effective stats of a unit at its current level. */
export function statsOf(unit) {
  const c = CLASSES[unit.cls];
  return {
    move: c.move, minR: c.minR, maxR: c.maxR,
    dmg: c.dmg + Math.floor((unit.level - 1) / 2), def: c.def, spd: c.spd,
    heal: c.heal || 0, splash: c.splash || 0,
  };
}
