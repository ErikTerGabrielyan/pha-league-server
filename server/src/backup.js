// Copies of the league database (SQLite), kept next to it in a "backups" folder on the same volume.
//   - one before each new version of the server first opens the database (before any table changes)
//   - one every day, one whenever staff run /backup now, and one before a test season is deleted
// Restoring never throws data away: the current database is copied first, so a restore can itself be undone.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';

const DAY_MS = 24 * 3600 * 1000;
const KEEP = { start: 10, daily: 14, manual: 10, 'before-restore': 5, 'before-delete': 5 };
const NAME = /^\d{8}-\d{6}-(start|daily|manual|before-restore|before-delete)(-[0-9a-z]{1,12})?\.sqlite$/;
const MUST_HAVE = ['teams', 'roster', 'transactions', 'games', 'account_links'];

export function createBackups({ file = config.sqliteFile, databaseUrl = config.databaseUrl, commit = process.env.RAILWAY_GIT_COMMIT_SHA || '', now = () => Date.now(), log = console } = {}) {
  const enabled = !databaseUrl && file !== ':memory:';
  const dir = path.join(path.dirname(path.resolve(file)), 'backups');
  const request = path.join(dir, 'restore-request.json');

  function list() {
    if (!enabled || !fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => NAME.test(f))
      .map((f) => ({ name: f, reason: f.match(NAME)[1], at: Date.UTC(+f.slice(0, 4), +f.slice(4, 6) - 1, +f.slice(6, 8), +f.slice(9, 11), +f.slice(11, 13), +f.slice(13, 15)), bytes: fs.statSync(path.join(dir, f)).size }))
      .sort((a, b) => b.at - a.at || (a.name < b.name ? 1 : -1));
  }

  /** Opens a copy read-only and makes sure it is a whole, readable league database. */
  function check(full) {
    const db = new Database(full, { readonly: true, fileMustExist: true });
    try {
      const ok = db.pragma('integrity_check', { simple: true });
      if (ok !== 'ok') throw new Error(`the copy is damaged (${ok})`);
      const have = new Set(db.prepare("select name from sqlite_master where type = 'table'").all().map((r) => r.name));
      const missing = MUST_HAVE.filter((t) => !have.has(t));
      if (missing.length) throw new Error(`the copy has no ${missing.join(', ')} table`);
      return Object.fromEntries(MUST_HAVE.map((t) => [t, db.prepare(`select count(*) c from "${t}"`).get().c]));
    } finally {
      db.close();
    }
  }

  function make(reason = 'manual', tag = '') {
    if (!enabled) throw new Error('Backups here only cover the SQLite database.');
    if (!fs.existsSync(file)) throw new Error('There is no database to back up yet.');
    fs.mkdirSync(dir, { recursive: true });
    let at = now();
    let name;
    do {
      const stamp = new Date(at).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      name = `${stamp}-${reason}${tag ? `-${tag}` : ''}.sqlite`;
      at += 1000;
    } while (fs.existsSync(path.join(dir, name)));
    const full = path.join(dir, name);
    const part = `${full}.part`;
    fs.rmSync(part, { force: true });
    const src = new Database(file, { fileMustExist: true, timeout: 10_000 });
    try {
      src.prepare('vacuum into ?').run(part); // a consistent copy, even while the server is running
    } finally {
      src.close();
    }
    let rows;
    try {
      rows = check(part);
    } catch (err) {
      fs.rmSync(part, { force: true });
      throw err;
    }
    fs.renameSync(part, full);
    for (const old of list().filter((b) => b.reason === reason).slice(KEEP[reason])) fs.rmSync(path.join(dir, old.name), { force: true });
    return { name, reason, at: at - 1000, bytes: fs.statSync(full).size, rows, path: full };
  }

  function find(name) {
    const hit = list().find((b) => b.name === String(name).trim());
    if (!hit) throw new Error(`There is no backup called "${name}".`);
    return { ...hit, path: path.join(dir, hit.name) };
  }

  /** Asks for a restore. It happens at the next start, before anything has the database open. */
  function requestRestore(name, by = null) {
    const b = find(name);
    const rows = check(b.path);
    fs.writeFileSync(request, JSON.stringify({ name: b.name, by, at: now() }));
    return { ...b, rows };
  }

  /** Runs before the database is opened: carry out a restore that was asked for, then keep a copy for this version. */
  function onStart() {
    if (!enabled) return null;
    if (fs.existsSync(request)) {
      let name = null;
      try {
        name = JSON.parse(fs.readFileSync(request, 'utf8')).name;
        const b = find(name);
        check(b.path);
        if (fs.existsSync(file)) make('before-restore');
        const next = `${file}.restoring`;
        fs.copyFileSync(b.path, next);
        for (const side of ['-journal', '-wal', '-shm']) fs.rmSync(file + side, { force: true });
        fs.renameSync(next, file);
        log.log(`[backup] restored ${b.name}`);
      } catch (err) {
        log.error(`[backup] could not restore ${name}: ${err.message}. The database was left as it was.`);
      }
      fs.rmSync(request, { force: true }); // once only, so a bad request can't loop
    }
    if (!fs.existsSync(file)) return null;
    const tag = commit.slice(0, 7).toLowerCase();
    // One copy per version: a server that keeps restarting must not push the good copies out.
    if (tag && list().some((b) => b.name.endsWith(`-start-${tag}.sqlite`))) return null;
    const b = make('start', tag);
    log.log(`[backup] saved ${b.name} before opening the database`);
    return b;
  }

  function daily() {
    const last = list().find((b) => b.reason === 'daily');
    if (last && now() - last.at < DAY_MS - 60_000) return null;
    const b = make('daily');
    log.log(`[backup] saved ${b.name}`);
    return b;
  }

  function startDaily() {
    if (!enabled) return null;
    const tick = () => {
      try {
        daily();
      } catch (err) {
        log.error(`[backup] daily copy failed: ${err.message}`);
      }
    };
    tick();
    const timer = setInterval(tick, 3600 * 1000);
    timer.unref?.();
    return timer;
  }

  return { enabled, dir, list, make, find, check, requestRestore, onStart, daily, startDaily };
}
