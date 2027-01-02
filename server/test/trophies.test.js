import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TROPHIES, trophyCase } from '../src/trophies.js';

test('every trophy has its picture', () => {
  for (const [icon] of TROPHIES) assert.ok(fs.existsSync(new URL(`../media/assets/trophies/${icon}.webp`, import.meta.url)), icon);
});

test('each award shows once, most important first, and one without a trophy comes last', () => {
  const won = trophyCase({
    awards: [{ award: 'Golden Boot', season: 'S9' }, { award: 'Most Valuable Player', season: 'S23' }, { award: 'Most Valuable Player', season: 'S4' }, { award: 'Finals MVP', season: 'S4' }],
    allStar: 3, // an old page without the seasons
    hof: { class: 6 },
  });
  assert.deepEqual(won.map((t) => [t.icon, t.label, t.count, t.seasons]), [
    ['mvp', 'MVP', 2, ['S4', 'S23']],
    ['finals_mvp', 'Finals MVP', 1, ['S4']],
    ['hall_of_fame', 'Hall of Fame', 1, []],
    ['all_star', 'All-Star', 3, []],
    [null, 'Golden Boot', 1, ['S9']],
  ]);
  assert.equal(won[2].note, 'Class 6');
  assert.deepEqual(trophyCase({}), []);
});
