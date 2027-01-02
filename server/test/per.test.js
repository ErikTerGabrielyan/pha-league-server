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
