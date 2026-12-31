import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './helpers.js';
import { openDb } from '../src/db/index.js';
import { createBackups } from '../src/backup.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const quiet = { log() {}, error() {}, warn() {} };
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-backup-')), 'fbl.sqlite');

test('a backup taken while the server runs brings back rosters, moves and results after a bad change', async () => {
  const file = tmp();
  let clock = Date.UTC(2027, 0, 1);
  const b = createBackups({ file, databaseUrl: '', commit: '', now: () => clock, log: quiet });
  assert.equal(b.onStart(), null); // nothing to copy on the very first start
  let db = await openDb({ databaseUrl: '', sqliteFile: file });
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  let league = createLeague(db, { resolveNames: null });
  await league.sign({ player: 'KeepMe_1', team: 'TOR', stars: 1, by: 'test' });
  const before = await league.publicLive();
  const saved = b.make('manual');
  assert.equal(saved.rows.games, 14);

  await db('roster').del();
  await db('stat_lines').del();
  await db('games').del();
  await db.destroy();
  b.requestRestore(saved.name, 'test');
  clock += 60_000;
  b.onStart();

  db = await openDb({ databaseUrl: '', sqliteFile: file });
  league = createLeague(db, { resolveNames: null });
  const after = await league.publicLive();
  assert.deepEqual([after.rosters, after.games, after.transactions], [before.rosters, before.games, before.transactions]);
  await db.destroy();
  // The broken state was kept too, and the restore doesn't run a second time.
  const undo = b.list().find((x) => x.reason === 'before-restore');
  assert.equal(b.check(b.find(undo.name).path).games, 0);
  b.onStart();
  assert.equal(b.list().filter((x) => x.reason === 'before-restore').length, 1);
});

test('one copy per version, daily copies once a day, and old ones are cleared', async () => {
  const file = tmp();
  await (await openDb({ databaseUrl: '', sqliteFile: file })).destroy();
  let clock = Date.UTC(2027, 0, 1);
  const at = (commit) => createBackups({ file, databaseUrl: '', commit, now: () => clock, log: quiet });
  assert.ok(at('abcdef1234').onStart());
  assert.equal(at('abcdef1234').onStart(), null);
  assert.ok(at('1234567890').onStart());
  const b = at('x');
  assert.ok(b.daily());
  assert.equal(b.daily(), null);
  for (let i = 0; i < 20; i++) {
    clock += 24 * 3600 * 1000;
    b.daily();
  }
  assert.equal(b.list().filter((x) => x.reason === 'daily').length, 14);
  assert.equal(b.list().filter((x) => x.reason === 'start').length, 2);
});

test('a missing or damaged backup is refused and leaves the database alone', async () => {
  const file = tmp();
  await (await openDb({ databaseUrl: '', sqliteFile: file })).destroy();
  const b = createBackups({ file, databaseUrl: '', commit: '', log: quiet });
  assert.throws(() => b.requestRestore('../../etc/passwd'), /no backup called/);
  const good = b.make('manual');
  fs.writeFileSync(good.path, 'not a database');
  assert.throws(() => b.requestRestore(good.name));
  fs.writeFileSync(path.join(b.dir, 'restore-request.json'), JSON.stringify({ name: good.name }));
  b.onStart();
  assert.ok(b.check(file));
  assert.equal(createBackups({ file: ':memory:', databaseUrl: '' }).onStart(), null);
});
