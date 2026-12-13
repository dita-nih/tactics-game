// maps.js — the three campaign scenarios: terrain grids and deployments.
//
// Terrain characters (see config.js): '.' plain, 'F' forest, 'H' hill,
// 'B' fort, 'W' river (impassable), 'C' cliff (impassable), 'b' bridge.
// Deployments list [rosterIndex, x, y] for the player and
// [classId, name, x, y, level?, boss?] for the enemy. The campaign runs
// Ember Ford (learn the bridge fight), Thornwood Ambush (forest cover and
// flanking), then Crown of the Sky-Isle (cliffs, forts and a boss Knight).
// Victory is always "rout the enemy army"; defeat is losing every hero.

export const SCENARIOS = [
  {
    id: 0,
    title: 'Ember Ford',
    subtitle: 'Hold the bridge against the Ashen Company',
    brief: 'Ashen raiders have seized the far bank. Cross the Ember Ford, use the forest cover on both banks, and rout them before they burn the mill.',
    map: [
      '....F..W..F..',
      '..H....W.....',
      '.....F.W..H..',
      '..F....W.....',
      '.......b.....',
      '.B.....b...B.',
      '.....F.W.....',
      '..H....W..F..',
      '....F..W.....',
      '.......W..H..',
    ],
    player: [[0, 1, 4], [1, 2, 5], [2, 1, 3], [3, 2, 6], [4, 1, 5], [5, 0, 4]],
    enemy: [
      ['blade', 'Rusk', 10, 4], ['lancer', 'Varga', 9, 5], ['archer', 'Hollis', 11, 3],
      ['mage', 'Sable', 11, 6], ['knight', 'Doran', 9, 4], ['cleric', 'Fenna', 12, 5],
    ],
  },
  {
    id: 1,
    title: 'Thornwood Ambush',
    subtitle: 'Fight through the haunted pines',
    brief: 'The Ashen Company waits in the Thornwood. Forest tiles grant cover and defense — take them, keep Wren on the hills, and watch for the ambush from the south treeline.',
    map: [
      'F..F....F..F.',
      '.FF..H...FF..',
      '..F..FF....H.',
      'F....FF..F...',
      '...B......B..',
      '.F...FF...F..',
      '..H..FF....F.',
      '....F....FF..',
      '.FF....H...F.',
      'F..F....F..F.',
    ],
    player: [[0, 1, 4], [1, 2, 5], [2, 1, 6], [3, 0, 5], [4, 2, 4], [5, 1, 3], [6, 3, 5]],
    enemy: [
      ['blade', 'Rusk', 10, 4], ['lancer', 'Varga', 11, 5], ['archer', 'Hollis', 9, 2],
      ['mage', 'Sable', 11, 7], ['knight', 'Doran', 10, 5], ['cleric', 'Fenna', 12, 4],
      ['blade', 'Marek', 8, 8], ['archer', 'Odile', 9, 7],
    ],
  },
  {
    id: 2,
    title: 'Crown of the Sky-Isle',
    subtitle: 'Break the Ashen Crown on the floating isle',
    brief: 'Above the clouds, Warlord Cinder holds the Sky-Isle crown. Cliffs split the field and both armies hold forts. Defeat Cinder and rout his guard to end the war.',
    map: [
      '..H..C...C.H.',
      '.....C.B.C...',
      '.F...C...C.F.',
      '...F.....F...',
      '.B....H....B.',
      '...F.....F...',
      '.F...C...C.F.',
      '.....C.B.C...',
      '..H..C...C.H.',
      '....F...F....',
    ],
    player: [[0, 1, 4], [1, 2, 5], [2, 1, 3], [3, 2, 6], [4, 1, 5], [5, 0, 4], [6, 3, 4], [7, 1, 6]],
    enemy: [
      ['knight', 'Warlord Cinder', 11, 4, 3, true], ['blade', 'Rusk', 10, 5, 2],
      ['lancer', 'Varga', 9, 3, 2], ['archer', 'Hollis', 11, 2, 2],
      ['mage', 'Sable', 11, 7, 2], ['cleric', 'Fenna', 12, 5, 2],
      ['blade', 'Marek', 9, 6, 1], ['archer', 'Odile', 10, 8, 1], ['knight', 'Doran', 10, 4, 2],
    ],
  },
];
