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
  assert.equal(total(player('ReallySaltyCrackers'), 'gk', 'sv'), 2871);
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
