import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildProfiles } from '../src/profiles.js';

const data = JSON.parse(fs.readFileSync(new URL('../seed/league.json', import.meta.url), 'utf8'));
const total = (p, part, k) => p[part].reduce((n, r) => n + (r[k] ?? 0), 0);
const player = (n) => data.players.find((p) => p.name === n);

test('the history runs through Season 30 and every champion has a final', () => {
  assert.deepEqual(data.champions.map((c) => c.s), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.ok(data.champions.every((c) => c.result && c.mvp));
  assert.equal(data.awards['30'].length, 9);
  assert.equal(data.awards['31'], undefined);
});

test('nicknames and misspellings count for the real player', () => {
  for (const n of ['lillard', 'RSC', 'scoduer', '8/20', 'ReallySaltyCrackers67.00', 'bobe_rt(downsetment)']) assert.equal(player(n), undefined, n);
  assert.equal(total(player('buklau_01'), 'f', 'pts'), 1657);
  assert.equal(player('bobe_rt').f.find((r) => r.s === 14).pts, 112);
  assert.equal(total(player('ReallySaltyCrackers'), 'gk', 'sv'), 3062); // with the 191 under archangxel in S19
});

test('profiles build from the corrected history', () => {
  assert.ok(buildProfiles(data));
});

test('a Hall of Famer whose class and team were never written down still counts', () => {
  assert.deepEqual(data.hof.at(-1), { class: '', player: '306mystic', team: '' });
  const all = buildProfiles(data);
  assert.equal(all.find({ name: '306mystic' }).hof, true);
  assert.equal(all.find({ name: 'Arciinin' }).hof, 14);
  assert.equal(all.find({ name: 'LunarRyan' }).hof, 13);
  assert.equal(data.hof.length, 26);
});

test('everyone named on a championship roster or team photo has the title', () => {
  const { find } = buildProfiles(data);
  const titles = (name) => find({ name }).titles.map((t) => t.s).sort((a, b) => a - b);
  assert.deepEqual(data.champRosters['28'], ['GoatedErik', 'Optibloxxer', 'toncah', 'nihaIszn', 'HonorableMatthew9000', 'awzstratics', 'm4rkllee', 'chloetraoyl']);
  assert.deepEqual(data.champRosters['29'], ['GoatedErik', 'scodeur', 'Arciinin', 'awzstratics', 'plunga', 'HonorableMatthew9000', 'AurexOfAsylia', 'CrazyTimeMan']);
  for (const n of ['awzstratics', 'Teal_NOOB', 'ImmortalAwzy']) assert.deepEqual(titles(n), [10, 26, 28, 29], n); // one player
  assert.equal(total(player('awzstratics'), 'gk', 'sv'), 409);
  assert.ok(titles('GoatedErik').includes(28));
  assert.deepEqual(titles('ReallySaltyCrackers'), [4, 6, 8, 19, 22]); // written as archangxel in S4, S6, S8 and S19
  assert.deepEqual(titles('306mystic'), [6, 13, 20, 30]);
  assert.equal(player('archangxel'), undefined);
  for (const [s, names] of Object.entries(data.champRosters)) assert.equal(new Set(names.map((n) => find({ name: n }).key ?? find({ name: n }).name)).size, names.length, `S${s} lists someone twice`);
});
