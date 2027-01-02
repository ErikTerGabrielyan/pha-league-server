import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { value, gamePer, rowPer, totalPer, soften, CAP } from '../src/per.js';

const lib = () => {
  const page = vm.createContext({ window: {}, document: {}, console, Intl, Date, Promise });
  vm.runInContext(fs.readFileSync(new URL('../media/templates/lib.js', import.meta.url), 'utf8'), page);
  return page.window.FBL ?? vm.runInContext('FBL', page);
};

const lines = [
  { min: 14.47, pts: 14, sm: 14, sa: 22, ast: 0, tka: 1, int: 4, to: 0, sv: 0, ga: 0 },
  { min: 20, pts: 0, sm: 0, sa: 0, ast: 3, tka: 0, int: 0, to: 0, sv: 19, ga: 7 },
  { min: 3, pts: 1, sm: 1, sa: 1, ast: 0, tka: 0, int: 0, to: 1, sv: 0, ga: 0 },
  { min: 20, pts: 2, sm: 2, sa: 9, ast: 1, tka: 2, int: 5, to: 6, sv: 0, ga: 0 },
];

test('the graphics and the server work PER out the same way', () => {
  const FBL = lib();
  for (const l of lines) {
    assert.ok(Math.abs(FBL.value(l) - value(l)) < 1e-9);
    assert.ok(Math.abs(FBL.per(l) - gamePer(l)) < 0.051);
  }
});

test('single games bend toward the cap and never pass it', () => {
  assert.equal(soften(12), 12);
  assert.ok(soften(1000) <= CAP);
  assert.ok(gamePer(lines[0]) > 25 && gamePer(lines[0]) < CAP);
});

test('seasons need minutes, turnovers and shots, and 40 minutes played', () => {
  assert.equal(rowPer({ s: 21, pts: 40, ast: 10, tka: 5, int: 9, gp: 6 }), null); // old sheet: no minutes
  assert.equal(rowPer({ s: 25, pts: 40, ast: 10, tka: 5, int: 9, min: 120, gp: 6 }), null); // no turnovers or shots
  assert.equal(rowPer({ s: 0, pts: 4, ast: 1, tka: 1, int: 2, to: 1, fgm: 4, fga: 9, min: 30, gp: 2 }), null); // under 40
  assert.equal(typeof rowPer({ s: 0, pts: 20, ast: 5, tka: 4, int: 9, to: 6, fgm: 20, fga: 50, min: 100, gp: 5 }), 'number');
  assert.equal(typeof rowPer({ s: 25, sv: 80, ga: 50, ast: 2, min: 90, gp: 5 }, true), 'number');
});

test('a player who keeps and plays the field gets one PER over both', () => {
  const f = [{ pts: 20, ast: 5, tka: 4, int: 9, to: 6, fgm: 20, fga: 50, min: 100 }];
  const gk = [{ sv: 40, ga: 30, ast: 1, min: 60 }];
  const t = totalPer(f, gk);
  assert.ok(t.f !== null && t.gk !== null && t.all !== null);
  assert.ok(t.all >= Math.min(t.f, t.gk) && t.all <= Math.max(t.f, t.gk));
});

test('game day text puts PER after the averages, and keeps the older season reading right', async () => {
  const { perGame } = await import('../src/storylines.js');
  const stats = [{ key: 'pts', label: 'Points', value: 7.6 }, { key: 'int', label: 'Interceptions', value: 3.8 }, { key: 'per', label: 'PER', value: 21.5 }];
  assert.equal(perGame({ stats }), '7.6 points and 3.8 interceptions a game, with a 21.5 PER');
  assert.equal(perGame({ stats, season: 'Season 29' }), '7.6 points and 3.8 interceptions a game in Season 29, with a 21.5 PER');
  assert.equal(perGame({ stats: stats.slice(0, 2) }), '7.6 points and 3.8 interceptions a game');
});

test('a benched line gets no grade; a line that played does', () => {
  const FBL = lib();
  assert.equal(FBL.grade({ min: 0, pts: 0, ast: 0 }), '—');
  assert.notEqual(FBL.grade({ min: 0, pts: 3, ast: 1 }), '—'); // minutes missing but clearly played
  assert.match(FBL.grade({ min: 20, pts: 0 }), /^[A-F]/);
});

test('season PER skips lines saved with 0 minutes', () => {
  const row = { pts: 10, ast: 2, tka: 1, int: 3, to: 2, fgm: 10, fga: 20, min: 60, perValue: 20, perMin: 60 };
  assert.equal(rowPer(row), rowPer({ ...row, pts: 99 })); // extra points from a 0:00 line don't count
});
