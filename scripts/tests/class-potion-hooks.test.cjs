const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
// A combat class without usePotion falls back to the default role, which never drinks.
for (const cls of ['mage','priest','ranger','rogue','warrior','paladin'])
  test(cls + ' drinks potions itself', () => {
    const src = fs.readFileSync('runtime/characters/classes/' + cls + '.ts', 'utf8') + (cls === 'warrior' ? fs.readFileSync('runtime/characters/classes/warrior-combat.ts', 'utf8') : '');
    assert.match(src, /usePotion/);
  });
