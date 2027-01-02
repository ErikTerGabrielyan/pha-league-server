import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildProfiles } from '../src/profiles.js';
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

test('a title without a list of winners counts for the owner, and a Finals MVP who played there', () => {
  const row = (name, t) => ({ name, f: [{ s: 2, t, gp: 5, pts: 1 }] });
  const feed = {
    teams: { AAA: { name: 'New Name' }, BBB: { name: 'Bees' } }, pastNames: { AAA: ['old name'] },
    players: [row('Star', 'AAA'), row('Mate', 'AAA'), row('Boss', 'BBB'), row('Guest', 'BBB')],
    champions: [{ s: 2, team: 'Old Name', owner: 'Boss', mvp: 'Star', coMvp: 'Guest' }, { s: 1, team: 'Bees', owner: 'Boss', mvp: 'Star' }],
    champRosters: { 1: ['Mate'] },
  };
  const { find } = buildProfiles(feed);
  const titles = (name) => find({ name }).titles.map((t) => t.s);
  assert.deepEqual(['Star', 'Mate', 'Boss', 'Guest'].map(titles), [[2], [1], [2], []]); // a listed season goes by its list
});
