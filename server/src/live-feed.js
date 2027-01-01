// Live game coverage. The arena posts a small batch every second (positions 4 times a second, plays, box score);
// this keeps each game in memory, relays it to everyone watching on the website, and stores a finished game so it
// can be watched again. It never writes to games or stat_lines: official results still come only from /v1/results.
// Contract: docs/LIVE-API.md.
import { EventEmitter } from 'node:events';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { LeagueError } from './league.js';
import { config } from './config.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const bad = (message) => new LeagueError('bad_request', message);
const num = (v, lo, hi) => {
  const x = Number(v);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : 0;
};
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v : []);

const PLAY_TYPES = new Set(['goal', 'save', 'miss', 'takeaway', 'interception', 'turnover', 'timeout', 'period', 'final']);
const BOX = ['pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga'];
const MAX_FRAMES = 4 * 60 * 120; // two hours of game
const MAX_PLAYS = 3000;
const MAX_VIEWERS = 1000;
const MAX_CLIPS = 80;
const MAX_CLIP_FRAMES = 400;

export function createLiveFeed(db, opts = {}) {
  const now = opts.now ?? (() => Date.now());
  const staleMs = opts.staleMs ?? 120_000; // no word from the arena for this long: the game is off the live list
  const keepMs = opts.keepMs ?? 600_000; // how long a finished game's stream stays open
  const checkpointMs = opts.checkpointMs ?? 60_000;
  const aliases = opts.teamAliases ?? config.teamAliases ?? {};
  const logger = opts.logger ?? console;
  const events = new EventEmitter();
  const games = new Map(); // id -> game
  const opening = new Map(); // id -> promise, so two first batches can't open a game twice
  let viewers = 0;
  let ready = null;

  function tables() {
    ready ??= (async () => {
      if (!(await db.schema.hasTable('live_clips')))
        await db.schema.createTable('live_clips', (t) => {
          t.string('game', 40).notNullable(); // live_games.id
          t.integer('n').notNullable(); // the goal's number in the play-by-play
          t.binary('data').notNullable(); // gzipped JSON: the close-up around that goal
          t.primary(['game', 'n']);
        });
      if (await db.schema.hasTable('live_games')) return;
      await db.schema.createTable('live_games', (t) => {
        t.string('id', 40).primary();
        t.string('job', 40); // the Roblox server it was played on, to match the official result
        t.string('home', 6).notNullable();
        t.string('away', 6).notNullable();
        t.string('status', 12).notNullable(); // live | final | stopped
        t.bigInteger('started_at').notNullable();
        t.bigInteger('updated_at').notNullable();
        t.string('result_id', 32).index(); // games.id once the official result is in
        t.binary('data').notNullable(); // gzipped JSON: roster, frames, plays, box
      });
    })().catch((err) => {
      ready = null;
      throw err;
    });
    return ready;
  }

  // Only the league's current teams. A custom name must not create a team, and matches between past teams (the
  // arena's casual match-ups use their jerseys) aren't league games.
  async function teamCode(name) {
    const key = text(name, 64).toLowerCase();
    if (!key) return null;
    const rows = (await db('teams').select('code', 'name', 'active')).filter((t) => t.active);
    const current = (code) => rows.find((t) => t.code === code)?.code;
    const named = current(aliases[key]) ?? rows.find((t) => t.name.toLowerCase() === key)?.code;
    if (named) return named;
    // A renamed team: the arena may still send the old name.
    const was = await db('team_names').where({ name_key: key }).first();
    return (was && current(was.code)) ?? null;
  }

  // The website files everyone under one name per Roblox account, so an old or new username shows as that name.
  let names = { at: 0, byId: new Map() };
  async function siteNames() {
    if (now() - names.at < 300_000) return names.byId;
    const byId = new Map();
    const row = await db('league_archive').where({ key: 'league' }).first();
    const archive = row ? JSON.parse(row.json) : {};
    const known = new Map((archive.players ?? []).map((p) => [p.name.toLowerCase(), p.name]));
    for (const [key, a] of Object.entries(archive.avatars ?? {})) if (a?.id && known.has(key)) byId.set(String(a.id), known.get(key)); // keys are lowercase site names
    for (const r of await db('roster').whereNotNull('roblox_user_id').orderBy('joined_at', 'asc')) byId.set(String(r.roblox_user_id), r.player_name);
    names = { at: now(), byId };
    return byId;
  }

  // ------------------------------------------------------------------ one game
  const teamOf = (g, side) => (side === 'H' ? g.home : g.away);
  const nameAt = (g, i) => g.roster[i - 1]?.name ?? null;

  /** A stored frame as the website reads it. Stored: [t, period, clock, home, away, bx, bz, height, holder, [i, x, z, ...]] */
  function snapOf(g, f) {
    const p = [];
    for (let i = 0; i + 2 < f[9].length; i += 3) if (nameAt(g, f[9][i])) p.push([nameAt(g, f[9][i]), f[9][i + 1], f[9][i + 2]]);
    return { t: f[0], st: g.status === 'final' ? 'final' : 'live', pd: f[1], ck: f[2], sc: { [g.home]: f[3], [g.away]: f[4] }, b: [f[5], f[6], f[7], nameAt(g, f[8])], p };
  }

  /** Who is on the field in this frame, by team. */
  function lineupsOf(g, f) {
    const out = { [g.home]: [], [g.away]: [] };
    for (let i = 0; i < f[9].length; i += 3) {
      const r = g.roster[f[9][i] - 1];
      if (r) out[teamOf(g, r.side)].push({ name: r.name, pos: r.gk ? 'GK' : 'F' });
    }
    return out;
  }

  /** Someone who played both roles gets two rows, like the official box score. */
  function boxOf(g) {
    const out = { [g.home]: [], [g.away]: [] };
    for (const r of g.box) {
      const rows = out[teamOf(g, r.side)];
      const kept = r.gk || r.sv + r.ga > 0;
      const fielded = !kept || r.pts + r.sa + r.tka > 0;
      if (fielded) rows.push({ name: r.name, pos: 'F', pts: r.pts, ast: r.ast, sm: r.sm, sa: r.sa, tka: r.tka, int: r.int, to: r.to });
      if (kept) rows.push({ name: r.name, pos: 'GK', sv: r.sv, ga: r.ga, ast: fielded ? 0 : r.ast, int: fielded ? 0 : r.int, to: fielded ? 0 : r.to });
    }
    return out;
  }

  const last = (g) => g.frames[g.frames.length - 1] ?? null;
  const initOf = (g) => {
    const f = last(g);
    return { id: g.id, home: g.home, away: g.away, lineups: f ? lineupsOf(g, f) : { [g.home]: [], [g.away]: [] }, plays: g.plays, box: boxOf(g), snap: f ? snapOf(g, f) : null };
  };
  const lineupKey = (g) => (last(g) ? JSON.stringify(lineupsOf(g, last(g))) : '');

  const sse = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  function send(g, chunk) {
    if (!chunk) return;
    for (const res of g.viewers) {
      // Someone whose connection can't keep up is dropped; the page reconnects by itself.
      if (res.writableLength > 1_000_000) res.destroy();
      else res.write(chunk);
    }
  }

  async function open(id, body) {
    await tables();
    const [home, away] = await Promise.all([teamCode(body.game?.home), teamCode(body.game?.away)]);
    if (!home || !away || home === away) {
      throw new LeagueError('no_team', `Live coverage needs two league teams, got "${text(body.game?.home, 64)}" and "${text(body.game?.away, 64)}".`);
    }
    const g = { id, job: text(body.game?.job, 40), home, away, status: 'live', startedAt: now(), at: now(), savedAt: now(), roster: [], frames: [], plays: [], box: [], clips: [], filming: null, viewers: new Set(), resultId: null };
    // The server restarted mid-game: pick up from the last save, and the arena sends the plays after that again.
    const row = await db('live_games').where({ id }).first();
    if (row) {
      const d = JSON.parse(await gunzip(row.data));
      Object.assign(g, { home: row.home, away: row.away, status: row.status === 'final' ? 'final' : 'live', startedAt: Number(row.started_at), resultId: row.result_id, roster: d.roster, frames: d.frames, plays: d.plays, box: d.box, clips: d.clips ?? [] });
    }
    games.set(id, g);
    return g;
  }

  async function dataOf(g, { from = -Infinity, to = Infinity } = {}) {
    return {
      id: g.id, home: g.home, away: g.away, status: g.status, startedAt: g.startedAt, result: g.resultId,
      roster: g.roster, frames: g.frames.filter((f) => f[0] >= from && f[0] <= to), plays: g.plays, box: g.box, clips: g.clips, boxScore: boxOf(g),
    };
  }

  async function save(g) {
    await tables();
    g.savedAt = now();
    const row = { job: g.job, home: g.home, away: g.away, status: g.status, started_at: g.startedAt, updated_at: g.at, result_id: g.resultId, data: await gzip(JSON.stringify(await dataOf(g))) };
    await db('live_games').insert({ id: g.id, ...row }).onConflict('id').merge(row);
  }

  // ------------------------------------------------------------------ close-ups around goals, for replay videos
  const deg = (v, by) => r1(num(v, -by, by));
  /** One person: [who, x, z, height, facing, camera or 0]. The camera: [facing, pitch, offset x, z, up, field of view]. */
  const person = (p) => [Math.trunc(num(p[0], 1, 80)), r2(num(p[1], -60, 300)), r2(num(p[2], -40, 230)), r2(num(p[3], -20, 200)), deg(p[4], 180),
    Array.isArray(p[5]) ? [deg(p[5][0], 180), deg(p[5][1], 90), ...[2, 3, 4].map((i) => r1(num(p[5][i], -150, 150))), Math.trunc(num(p[5][5], 1, 120))] : 0];

  /** A close-up arrives in pieces. One that lost a piece (the server restarted halfway) is dropped. */
  async function film(g, c) {
    if (!c || typeof c !== 'object') return;
    const play = g.plays[c.n - 1];
    if (play?.type !== 'goal' || g.clips.includes(play.n) || g.clips.length >= MAX_CLIPS) return;
    if (!c.from) g.filming = { n: play.n, frames: [] };
    const f = g.filming;
    if (f?.n !== play.n || Number(c.from) !== f.frames.length) return;
    for (const x of list(c.frames).slice(0, 80)) {
      if (!Array.isArray(x) || f.frames.length >= MAX_CLIP_FRAMES) continue;
      f.frames.push([Math.round(num(x[0], 0, 86_400) * 1000) / 1000, Math.trunc(num(x[1], 0, 80)), r2(num(x[2], -60, 300)), r2(num(x[3], -40, 230)), r2(num(x[4], -5, 200)),
        ...[5, 6, 7].map((i) => r1(num(x[i], -1000, 1000))), list(x[8]).slice(0, 30).filter(Array.isArray).map(person)]);
    }
    if (!c.done) return;
    g.filming = null;
    const data = await gzip(JSON.stringify({ game: g.id, home: g.home, away: g.away, play, roster: g.roster, frames: f.frames }));
    await db('live_clips').insert({ game: g.id, n: play.n, data }).onConflict(['game', 'n']).merge({ data });
    g.clips.push(play.n);
    events.emit('clip', { id: g.id, n: play.n });
  }

  /** GET /public/games/:id/clips/:n - the close-up of one goal, by live ID or by the official game's ID. */
  async function clip(req, res) {
    await tables();
    const game = [...games.values()].find((x) => x.resultId === req.params.id)?.id ?? (await db('live_games').select('id').where({ result_id: req.params.id }).first())?.id ?? req.params.id;
    const row = await db('live_clips').where({ game, n: Math.trunc(num(req.params.n, 0, MAX_PLAYS)) }).first();
    if (!row) return res.status(404).json({ error: 'no_clip', message: 'There is no close-up of that play.' });
    res.type('json').send(await gunzip(row.data));
  }

  // ------------------------------------------------------------------ from the arena
  /** Take one batch. Safe to send twice: frames and plays the server already has are skipped. */
  async function ingest(id, body) {
    id = String(id ?? '');
    if (!/^[A-Za-z0-9-]{6,40}$/.test(id)) throw bad('The live game ID is missing or malformed.');
    const b = body ?? {};
    let g = games.get(id);
    if (!g) {
      if (!opening.has(id)) opening.set(id, open(id, b).finally(() => opening.delete(id)));
      g = await opening.get(id);
    }
    if (g.status !== 'live') return { ok: true, plays: g.plays.length, ended: true };
    const byId = await siteNames();

    const before = lineupKey(g);
    list(b.roster).slice(0, 80).forEach((r, i) => {
      const rid = /^[1-9]\d{0,19}$/.test(String(r?.[1])) ? String(r[1]) : null;
      g.roster[i] = { name: (rid && byId.get(rid)) || text(r?.[0], 40) || `Player ${i + 1}`, id: rid, side: r?.[2] === 'A' ? 'A' : 'H', gk: !!Number(r?.[3]) };
    });

    const fresh = [];
    for (const f of list(b.frames).slice(0, 80)) {
      if (!Array.isArray(f) || !Array.isArray(f[9])) continue;
      const t = r2(num(f[0], 0, 86_400));
      if (g.frames.length >= MAX_FRAMES || (g.frames.length && t <= last(g)[0])) continue;
      const spots = [];
      for (let i = 0; i + 2 < f[9].length && i < 90; i += 3) spots.push(Math.trunc(num(f[9][i], 1, 80)), r1(num(f[9][i + 1], -60, 300)), r1(num(f[9][i + 2], -40, 230)));
      const frame = [t, Math.trunc(num(f[1], 1, 9)), r1(num(f[2], 0, 86_400)), Math.trunc(num(f[3], 0, 999)), Math.trunc(num(f[4], 0, 999)), r1(num(f[5], -60, 300)), r1(num(f[6], -40, 230)), r1(num(f[7], 0, 200)), Math.trunc(num(f[8], 0, 80)), spots];
      g.frames.push(frame);
      fresh.push(frame);
    }

    const plays = [];
    for (const p of list(b.plays).slice(0, 200)) {
      if (Number(p?.n) !== g.plays.length + 1 || g.plays.length >= MAX_PLAYS || !PLAY_TYPES.has(p.type)) continue;
      const play = { n: g.plays.length + 1, t: r2(num(p.t, 0, 86_400)), pd: Math.trunc(num(p.pd, 1, 9)), ck: r1(num(p.ck, 0, 86_400)), type: p.type };
      if (p.side === 'H' || p.side === 'A') play.team = teamOf(g, p.side);
      for (const k of ['p', 'q', 'a']) if (nameAt(g, p[k])) play[k] = nameAt(g, p[k]);
      if (p.pts) play.pts = Math.trunc(num(p.pts, 0, 9));
      if (p.dist) play.dist = Math.round(num(p.dist, 0, 400));
      if (p.own) play.own = true;
      if (Array.isArray(p.sc)) play.sc = { [g.home]: Math.trunc(num(p.sc[0], 0, 999)), [g.away]: Math.trunc(num(p.sc[1], 0, 999)) };
      if (p.text) play.text = text(p.text, 80);
      g.plays.push(play);
      plays.push(play);
    }

    await film(g, b.clip);

    let boxed = false;
    if (Array.isArray(b.box)) {
      g.box = b.box.slice(0, 80).map((r) => {
        const rid = String(r?.[1] ?? '');
        return { name: byId.get(rid) ?? text(r?.[0], 40), side: r?.[2] === 'A' ? 'A' : 'H', gk: !!Number(r?.[3]), ...Object.fromEntries(BOX.map((k, i) => [k, Math.trunc(num(r?.[4 + i], 0, 999))])) };
      });
      boxed = true;
    }
    g.at = now();
    if (b.final) g.status = b.final === 'stopped' ? 'stopped' : 'final';

    // A new lineup (a sub, or the first frame) restarts the viewers' picture; otherwise only what's new goes out.
    if (fresh.length && lineupKey(g) !== before) send(g, sse('init', initOf(g)));
    else send(g, fresh.map((f) => sse('snap', snapOf(g, f))).join('') + plays.map((p) => sse('play', p)).join('') + (boxed ? sse('box', boxOf(g)) : ''));
    if (g.status !== 'live') {
      send(g, sse('end', { status: g.status }));
      await save(g);
      events.emit('ended', { id: g.id, home: g.home, away: g.away, status: g.status });
    } else if (now() - g.savedAt >= checkpointMs) {
      save(g).catch((err) => logger.error('[live] could not save the game in progress', err));
    }
    return { ok: true, plays: g.plays.length };
  }

  /** The official result came in: remember which live game it was, so its page can offer the replay. */
  async function linkResult(gameId, { home, away }) {
    await tables();
    const job = String(gameId).split('-').pop();
    const g = [...games.values()].filter((x) => x.job === job && x.home === home && x.away === away && !x.resultId).pop();
    const row = g ?? (await db('live_games').select('id').where({ job, home, away }).whereNull('result_id').where('updated_at', '>', now() - 3_600_000).orderBy('updated_at', 'desc').first());
    if (!row) return null;
    if (g) g.resultId = String(gameId);
    await db('live_games').where({ id: row.id }).update({ result_id: String(gameId) });
    return row.id;
  }

  // ------------------------------------------------------------------ to the website
  const isLive = (g) => g.status === 'live' && now() - g.at < staleMs && g.frames.length > 0;

  /** Add games being played, and replay links, to the /public/live payload. */
  async function decorate(live) {
    await tables();
    const finals = live.games.filter((g) => g.status === 'final').map((g) => g.id);
    const seen = new Map();
    for (let i = 0; i < finals.length; i += 500) for (const r of await db('live_games').select('id', 'result_id').whereIn('result_id', finals.slice(i, i + 500))) seen.set(r.result_id, r.id);
    for (const g of live.games) if (seen.has(g.id)) g.replay = seen.get(g.id);
    for (const g of games.values()) {
      if (!isLive(g)) continue;
      const f = last(g);
      const at = new Date(g.startedAt);
      const tz = { timeZone: 'America/New_York' };
      live.games.push({
        id: g.id, season: live.season, week: null, tz: 'ET', venue: null, home: g.home, away: g.away, status: 'live', stream: true,
        date: new Intl.DateTimeFormat('en-CA', { ...tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at),
        time: new Intl.DateTimeFormat('en-GB', { ...tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(at),
        score: { [g.home]: f[3], [g.away]: f[4] }, period: f[1], clock: f[2], box: boxOf(g),
      });
    }
    return live;
  }

  /** GET /public/games/:id/stream (server-sent events) */
  function stream(req, res) {
    const g = games.get(req.params.id);
    if (!g) return res.status(404).json({ error: 'no_game', message: 'That game is not being played right now.' });
    if (viewers >= MAX_VIEWERS) return res.status(503).json({ error: 'busy', message: 'Too many people are watching.' });
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: 3000\n\n${sse('init', initOf(g))}`);
    if (g.status !== 'live') res.write(sse('end', { status: g.status }));
    viewers++;
    g.viewers.add(res);
    res.on('close', () => {
      viewers--;
      g.viewers.delete(res);
    });
  }

  /** GET /public/games/:id/replay[?from=&to=] - by live ID or by the official game's ID. */
  async function replay(req, res) {
    const id = req.params.id;
    const g = games.get(id) ?? [...games.values()].find((x) => x.resultId === id);
    if (g) {
      const at = (v, d) => (v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
      return res.json(await dataOf(g, { from: at(req.query.from, -Infinity), to: at(req.query.to, Infinity) }));
    }
    await tables();
    const row = await db('live_games').where({ id }).orWhere({ result_id: id }).first();
    if (!row) return res.status(404).json({ error: 'no_game', message: 'There is no replay for that game.' });
    if (/\bgzip\b/.test(req.get('Accept-Encoding') ?? '')) {
      res.set({ 'Content-Encoding': 'gzip', 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' });
      return res.end(row.data);
    }
    res.type('json').send(await gunzip(row.data));
  }

  // Keep idle connections open, and let go of games that ended or went quiet.
  const timer = setInterval(() => {
    for (const g of games.values()) {
      send(g, ': still here\n\n');
      const quiet = now() - g.at;
      if (g.status === 'live' ? quiet < staleMs : quiet < keepMs) continue;
      games.delete(g.id);
      if (g.status === 'live') {
        g.status = 'stopped'; // the server closed or lost its connection; a new batch reopens it from the save
        send(g, sse('end', { status: 'stopped' }));
        save(g).catch((err) => logger.error('[live] could not save a stopped game', err));
      }
      for (const res of g.viewers) res.end();
    }
  }, opts.sweepMs ?? 15_000);
  timer.unref();

  /** Save every game in progress, e.g. when Railway is about to restart the server. */
  const saveAll = () => Promise.allSettled([...games.values()].filter((g) => g.status === 'live').map(save));

  return { ingest, linkResult, decorate, stream, replay, clip, saveAll, events, stop: () => clearInterval(timer) };
}
