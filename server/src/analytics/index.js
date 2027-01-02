// Advanced analytics: usage, shot and save maps, shot difficulty, goals over expected, plus/minus with the best duos,
// trios and lines, matchups, pressure shots, lockdown ratings and play style tags. Contract: docs/ANALYTICS-API.md.
//
// On only with ADVANCED_STATS=true. Kept apart from the official stats: it reads games, stat_lines and live_games, and
// writes only its own table, analytics_games. None of it is sent to the arena, so the in-game stat sheet can't show it.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { LeagueError } from '../league.js';
import { readGame, TRACK_VERSION } from './track.js';
import { buildModel, difficulty, distance, goalAngle, openGoal, pressureOf, zoneOf, ZONES } from './model.js';

const gunzip = promisify(zlib.gunzip);
const key = (s) => String(s ?? '').trim().toLowerCase();
const n = (v) => Number(v ?? 0) || 0;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const pct = (a, b) => (b > 0 ? r1((a / b) * 100) : null);

// How much somebody must have played before a number is shown or ranked.
export const MIN = { usage: 30, shots: 15, faced: 20, guarded: 15, together: 15, minutes: 30, zone: 4 }; // usage, together, minutes: in minutes
const GAME = 20; // plus/minus is shown per full game: two 10-minute halves
const TTL = 60_000;

export async function migrateAnalytics(db) {
  if (await db.schema.hasTable('analytics_games')) return;
  await db.schema.createTable('analytics_games', (t) => {
    t.string('live_id', 40).primary(); // live_games.id
    t.string('result_id', 32).notNullable().index(); // games.id
    t.integer('version').notNullable(); // TRACK_VERSION that made it
    t.bigInteger('made_at').notNullable();
    t.text('json').notNullable(); // readGame()'s answer
  });
}

export function createAnalytics({ db, league, stats = null, now = () => Date.now(), logger = console }) {
  let syncing = null;
  const books = new Map(); // season -> { at, sig, promise }

  // ---------------------------------------------------------------- from live coverage to saved shots and lineups
  /** Work out every finished, official game that hasn't been yet. One at a time: a game is a few MB while it's read. */
  function sync() {
    syncing ??= (async () => {
      let made = 0;
      if (await db.schema.hasTable('live_games')) {
        const todo = await db('live_games as l')
          .join('games as g', 'g.id', 'l.result_id')
          .leftJoin('analytics_games as a', 'a.live_id', 'l.id')
          .where('l.status', 'final')
          .where('g.status', 'final')
          .where((q) => q.whereNull('a.live_id').orWhere('a.version', '<', TRACK_VERSION))
          .select('l.id', 'l.result_id');
        for (const { id, result_id } of todo) {
          let out;
          try {
            const row = await db('live_games').where({ id }).first('data');
            out = readGame(JSON.parse(await gunzip(row.data)));
            if (out.missed) logger.warn?.(`[analytics] ${id}: ${out.missed} shots had no release in the pictures`);
          } catch (err) {
            logger.error(`[analytics] could not read ${id}: ${err.message}`);
            out = { players: [], shots: [], lineups: [], missed: 0, failed: true };
          }
          const save = { result_id, version: TRACK_VERSION, made_at: now(), json: JSON.stringify(out) };
          await db('analytics_games').insert({ live_id: id, ...save }).onConflict('live_id').merge(save);
          made++;
        }
      }
      if (made) books.clear();
      return made;
    })().finally(() => { syncing = null; });
    return syncing;
  }

  // ---------------------------------------------------------------- one season, worked out
  async function seasonOf(v) {
    if (v === undefined || v === null || v === '') {
      const s = await league.currentSeason();
      // The league keeps test seasons from the public, so until a real one starts there is nothing to show unless it's asked for.
      const test = await db('seasons').where({ number: s.number, is_test: true }).first('number');
      return test ? 'none' : s.number;
    }
    if (v === 'all') return 'all';
    const s = Number(v);
    if (!Number.isInteger(s)) throw new LeagueError('bad_request', 'season must be a number or "all".');
    return s;
  }

  async function book(season) {
    const s = await seasonOf(season);
    const hit = books.get(s);
    if (hit && now() - hit.at < TTL) return hit.promise;
    await sync();
    // Working a season out takes around a second, so it's only done again when a result has come in or changed.
    const [g, l, a] = await Promise.all([db('games').where({ status: 'final' }).count({ c: '*' }).max({ m: 'updated_at' }).first(), db('stat_lines').count({ c: '*' }).max({ m: 'id' }).first(), db('analytics_games').count({ c: '*' }).max({ m: 'made_at' }).first()]);
    const sig = JSON.stringify([g, l, a]);
    const old = books.get(s);
    if (old?.sig === sig) { old.at = now(); return old.promise; }
    const promise = build(s);
    books.set(s, { at: now(), sig, promise });
    if (books.size > 4) books.delete(books.keys().next().value);
    promise.catch(() => books.delete(s));
    return promise;
  }

  async function build(s) {
    const season = s === 'none' ? -1 : s; // no game has it
    const tests = db('seasons').where({ is_test: true }).select('number');
    const games = await db('games').where({ status: 'final' }).modify((q) => (season === 'all' ? q.whereNotIn('season', tests) : q.where({ season }))).select('id', 'season', 'home', 'away', 'starts_at');
    const byId = new Map(games.map((g) => [g.id, g]));
    const inSeason = (q, col) => q.whereIn(col, db('games').where({ status: 'final' }).modify((x) => (season === 'all' ? x.whereNotIn('season', tests) : x.where({ season }))).select('id'));
    const lines = await inSeason(db('stat_lines'), 'game_id').orderBy('id');
    const tracked = await inSeason(db('analytics_games'), 'result_id').select('live_id', 'result_id', 'json').orderBy('made_at');

    // One name per Roblox account: the one on their newest stat line.
    const nameOf = new Map();
    for (const l of lines) if (l.roblox_user_id) nameOf.set(String(l.roblox_user_id), l.player_name);
    const people = new Map();
    // The name the website files them under: box scores may spell it differently or have an old username.
    const listed = new Map();
    for (const p of (await stats?.players().catch(() => null))?.players ?? []) for (const x of [...p.aka, p.name]) listed.set(key(x), p.name);
    const person = (id, name, team) => {
      const was = (id && nameOf.get(String(id))) || name;
      const shown = listed.get(key(was)) ?? was;
      const k = key(shown);
      if (!people.has(k)) people.set(k, { key: k, name: shown, id: null, team: null, teams: new Set(), games: new Set(), min: 0, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0, u: null, track: { games: 0, secs: 0, ball: 0, touches: 0, pf: 0, pa: 0, teamPf: 0, teamPa: 0, teamSecs: 0 }, took: [], faced: [], guarded: [] });
      const p = people.get(k);
      if (id) p.id = String(id);
      if (team) { p.team = team; p.teams.add(team); }
      return p;
    };

    usage(lines, person);

    // Tracked games
    const shots = [];
    const lineups = [];
    let games_ = 0;
    const done = new Set();
    for (const row of tracked) {
      if (done.has(row.result_id)) continue; // a result has one game
      done.add(row.result_id);
      const t = JSON.parse(row.json);
      if (!t.players.length) continue;
      games_++;
      const ps = t.players.map((x) => person(x.id, x.name, x.team));
      const ours = {};
      for (const l of t.lineups) {
        const o = (ours[l.team] ??= { secs: 0, pf: 0, pa: 0 });
        o.secs += l.secs; o.pf += l.pf; o.pa += l.pa;
        const f = l.f.map((i) => ps[i]);
        const gk = l.gk === null ? null : ps[l.gk];
        lineups.push({ ...l, f, gk });
        for (const p of new Set([...f, ...(gk ? [gk] : [])])) { p.track.pf += l.pf; p.track.pa += l.pa; }
      }
      t.players.forEach((x, i) => {
        const o = ps[i].track;
        o.games++; o.secs += x.secs; o.ball += x.ball; o.touches += x.touches;
        o.teamPf += ours[x.team]?.pf ?? 0; o.teamPa += ours[x.team]?.pa ?? 0; o.teamSecs += ours[x.team]?.secs ?? 0;
      });
      for (const s of t.shots) {
        const shot = { ...s, game: row.result_id, live: row.live_id, by: ps[s.p], assist: s.a === null ? null : ps[s.a], keeper: s.gk === null ? null : ps[s.gk], defender: s.near === null ? null : ps[s.near] };
        shot.open = openGoal(shot);
        shot.zone = zoneOf(shot);
        shot.pressure = pressureOf(shot);
        shots.push(shot);
      }
    }
    const model = buildModel(shots);
    for (const s of shots) {
      s.chance = model.chance(s);
      s.onChance = model.chanceOn(s);
      if (s.keeper) s.keeper.faced.push(s);
    }
    // A good keeper makes every defender in front of them look good, so the keeper's part is taken out first.
    const saver = new Map([...people.values()].filter((p) => p.faced.length).map((p) => [p, sum(p.faced.filter((s) => s.r !== 'miss'), (s) => s.onChance - (s.r === 'goal' ? 1 : 0)) / (p.faced.length + 30)]));
    const zones = Object.fromEntries(ZONES.map((z) => [z.id, { shots: 0, goals: 0, pts: 0, on: 0, saved: 0 }]));
    for (const s of shots) {
      s.bare = Math.min(0.99, Math.max(0.01, model.chanceBare(s) - (saver.get(s.keeper) ?? 0)));
      s.by.took.push(s);
      if (s.defender && s.gap < 25) s.defender.guarded.push(s);
      tally(zones[s.zone], s);
    }
    const b = { season: s === 'none' ? null : s, games: games.length, tracked: games_, byId, people, shots, lineups, model, zones };
    b.rows = [...people.values()].map((p) => summary(p)).filter((r) => r.games > 0 || r.minutes > 0);
    tags(b);
    b.byKey = new Map(b.rows.map((r) => [key(r.name), r]));
    return b;
  }

  // ---------------------------------------------------------------- the numbers
  /**
   * Usage from box scores, so it works for games without tracking too. A player's share of everything the team did with
   * the ball, per minute they played: three field players sharing evenly would each be near 33%.
   */
  function usage(lines, person) {
    const byGame = new Map();
    for (const l of lines) {
      if (!byGame.has(l.game_id)) byGame.set(l.game_id, new Map());
      const g = byGame.get(l.game_id);
      if (!g.has(l.team)) g.set(l.team, new Map());
      const t = g.get(l.team);
      const p = person(l.roblox_user_id, l.player_name, l.team);
      if (!t.has(p)) t.set(p, { min: 0, field: false, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0 });
      const o = t.get(p); // someone who also took a turn in goal has two lines
      for (const k of Object.keys(o)) if (k !== 'field') o[k] += n(l[k]);
      if (l.pos !== 'GK') o.field = true;
    }
    for (const [id, teams] of byGame) {
      const all = [...teams.values()].flatMap((t) => [...t.values()]);
      const length = Math.max(...all.map((o) => o.min), ...[...teams.values()].map((t) => [...t.values()].reduce((s, o) => s + o.min, 0) / 4));
      for (const t of teams.values()) {
        const sum = { min: 0, pts: 0, ast: 0, sa: 0, to: 0 };
        for (const o of t.values()) for (const k of Object.keys(sum)) sum[k] += o[k];
        // Some old reports lost the minutes of whoever left early. Shares per minute would be wrong, so that team's game is left out.
        const whole = length > 0 && sum.min / 4 >= length * 0.9;
        for (const [p, o] of t) {
          if (o.min > 0 || o.sa + o.to + o.ast + o.pts + o.tka + o.int + o.sv + o.ga > 0) p.games.add(id);
          for (const k of ['min', 'pts', 'ast', 'sm', 'sa', 'tka', 'int', 'to', 'sv', 'ga']) p[k] += o[k];
          if (!whole || !o.field || !o.min) continue;
          p.u ??= { min: 0, ends: 0, load: 0, pts: 0, ast: 0, sa: 0, to: 0, team: { ends: 0, load: 0, pts: 0, ast: 0, sa: 0, to: 0 } };
          const on = Math.min(1, o.min / length); // the team's totals for the time they were on
          p.u.min += o.min;
          p.u.ends += o.sa + o.to; p.u.team.ends += (sum.sa + sum.to) * on;
          p.u.load += o.sa + o.to + o.ast; p.u.team.load += (sum.sa + sum.to + sum.ast) * on;
          for (const k of ['pts', 'ast', 'sa', 'to']) { p.u[k] += o[k]; p.u.team[k] += sum[k] * on; }
        }
      }
    }
  }

  function tally(z, s) {
    z.shots++; z.pts += s.pts;
    if (s.r === 'goal') z.goals++;
    if (s.r !== 'miss') z.on++;
    if (s.r === 'save') z.saved++;
  }
  const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
  const goalsIn = (list) => list.filter((s) => s.r === 'goal').length;

  /** Shots, goals, and the goals an average player would have scored from the same chances. */
  function shooting(list) {
    if (!list.length) return null;
    const goals = goalsIn(list);
    const expected = sum(list, (s) => s.chance);
    return { shots: list.length, goals, pts: sum(list, (s) => s.pts), pct: pct(goals, list.length), expectedPct: pct(expected, list.length), expected: r1(expected), over: r1(goals - expected), distance: r1(sum(list, distance) / list.length), difficulty: Math.round((1 - expected / list.length) * 100) };
  }
  function keeping(list) {
    const on = list.filter((s) => s.r !== 'miss');
    if (!on.length) return null;
    const goals = goalsIn(on);
    const expected = sum(on, (s) => s.onChance);
    return { shots: on.length, saves: on.length - goals, allowed: goals, savePct: pct(on.length - goals, on.length), expectedSavePct: pct(on.length - expected, on.length), prevented: r1(expected - goals) };
  }
  /** 50 is an average defender. 15 average shots are mixed in, so a few lucky ones don't make a star. */
  function lockdown(list) {
    if (!list.length) return null;
    const goals = goalsIn(list);
    const expected = sum(list, (s) => s.bare);
    const per = (expected - goals) / (list.length + 15);
    return { shots: list.length, goals, pct: pct(goals, list.length), expectedPct: pct(expected, list.length), prevented: r1(expected - goals), rating: Math.round(Math.min(99, Math.max(1, 50 + per * 250))) };
  }

  function summary(p) {
    const t = p.track;
    const out = { name: p.name, id: p.id, team: p.team, games: p.games.size, minutes: r1(p.min || t.secs / 60), pts: p.pts, ast: p.ast, sm: p.sm, sa: p.sa, tka: p.tka, int: p.int, to: p.to, sv: p.sv, ga: p.ga, tags: [] };
    const u = p.u;
    out.usage = u && u.min >= MIN.usage && u.team.ends > 0
      ? { usg: pct(u.ends, u.team.ends), load: pct(u.load, u.team.load), shots: pct(u.sa, u.team.sa), points: pct(u.pts, u.team.pts), assists: pct(u.ast, u.team.ast), turnovers: pct(u.to, u.ends), minutes: r1(u.min) }
      : null;
    if (!t.games) return { ...out, tracked: null, shooting: null, pressure: null, keeping: null, lockdown: null, plusMinus: null };
    out.tracked = { games: t.games, minutes: r1(t.secs / 60), ballPct: pct(t.ball, t.secs), touches: t.secs ? r1((t.touches / t.secs) * 60 * GAME) : null };
    out.shooting = shooting(p.took);
    out.pressure = p.took.length ? Object.fromEntries(['tight', 'near', 'open'].map((k) => [k, shooting(p.took.filter((s) => s.pressure === k))])) : null;
    out.keeping = keeping(p.faced);
    out.lockdown = lockdown(p.guarded);
    const offSecs = t.teamSecs - t.secs;
    const net = t.pf - t.pa;
    const per = t.secs ? (net / t.secs) * 60 * GAME : null;
    const off = offSecs > 300 ? (((t.teamPf - t.teamPa) - net) / offSecs) * 60 * GAME : null; // the team without them, once that's 5 minutes
    out.plusMinus = { total: net, perGame: per === null ? null : r1(per), off: off === null ? null : r1(off), swing: off === null || per === null ? null : r1(per - off), minutes: r1(t.secs / 60) };
    return out;
  }

  /** Style tags: the top fifth of the league at something, if they're also better than average and have played enough. */
  function tags(b) {
    const give = (tag, list, value, good) => {
      const able = list.map((r) => [r, value(r)]).filter(([, v]) => v !== null && Number.isFinite(v)).sort((x, y) => y[1] - x[1]);
      for (const [r, v] of able.slice(0, Math.ceil(able.length / 5))) if (able.length >= 5 && good(v)) r.tags.push(tag);
    };
    const field = b.rows.filter((r) => r.minutes >= MIN.minutes && r.usage);
    give('Sniper', b.rows.filter((r) => (r.shooting?.shots ?? 0) >= MIN.shots), (r) => r.shooting.over / (r.shooting.shots + 15), (v) => v > 0.02);
    give('Playmaker', field, (r) => r.usage.assists, (v) => v > 38);
    give('Ball Hawk', field, (r) => ((r.tka + r.int) / r.minutes) * GAME, (v) => v > 0);
    give('Lockdown', b.rows.filter((r) => (r.lockdown?.shots ?? 0) >= MIN.guarded), (r) => r.lockdown.rating, (v) => v >= 55);
    give('Brick Wall', b.rows.filter((r) => (r.keeping?.shots ?? 0) >= MIN.faced), (r) => r.keeping.prevented / (r.keeping.shots + 15), (v) => v > 0.02);
  }

  // ---------------------------------------------------------------- what the website, hub and bot read
  const head = (b) => ({ season: b.season, league: { games: b.games, tracked: b.tracked, shots: b.model.shots } });
  const has = (b, name, id) => {
    const r = (id && b.rows.find((x) => x.id === String(id))) || b.byKey.get(key(name));
    if (!r) throw new LeagueError('no_player', "There are no advanced stats for that player this season.");
    return r;
  };
  const shotOut = (s) => ({ game: s.game, n: s.n, pd: s.pd, ck: s.ck, by: s.by.name, team: s.team, keeper: s.keeper?.name ?? null, defender: s.defender?.name ?? null, gap: s.gap, u: s.u, v: s.v, ku: s.ku ?? null, kv: s.kv ?? null, r: s.r, pts: s.pts, distance: Math.round(distance(s)), angle: Math.round(goalAngle(s)), open: Math.round(s.open * 100), chance: Math.round(s.chance * 100), level: difficulty(s.chance), zone: s.zone, pressure: s.pressure });

  /** Each zone against the league's rate there. Six league-average shots are mixed in before a zone is called hot. */
  function zoneMap(b, list, kind) {
    return ZONES.map((z) => {
      const mine = list.filter((s) => s.zone === z.id && (kind === 'shots' || s.r !== 'miss'));
      const lg = b.zones[z.id];
      const made = goalsIn(mine);
      const good = kind === 'shots' ? made : mine.length - made;
      const rate = kind === 'shots' ? (lg.shots ? lg.goals / lg.shots : null) : lg.on ? lg.saved / lg.on : null;
      const edge = rate === null || !mine.length ? 0 : (good + 6 * rate) / (mine.length + 6) - rate;
      return { id: z.id, name: z.name, shots: mine.length, goals: made, pts: sum(mine, (s) => s.pts), pct: pct(good, mine.length), league: rate === null ? null : r1(rate * 100), heat: mine.length < MIN.zone ? null : edge > 0.05 ? 'hot' : edge < -0.05 ? 'cold' : 'even' };
    });
  }

  /** Groups of players who shared the field. size 2 or 3: field players. 4: the whole line, with the keeper. */
  function combosOf(b, size, { team, least = MIN.together, name } = {}) {
    const groups = new Map();
    for (const l of b.lineups) {
      if (team && l.team !== team) continue;
      const f = [...new Set(l.f)];
      const sets = size === 4 ? (l.gk && f.length === 3 ? [[...f, l.gk]] : []) : size === 3 ? (f.length === 3 ? [f] : []) : f.flatMap((x, i) => f.slice(i + 1).map((y) => [x, y]));
      for (const set of sets) {
        const ids = (size === 4 ? set.slice(0, 3) : set).map((p) => p.key).sort();
        const k = `${l.team}|${ids.join('|')}|${size === 4 ? set[3].key : ''}`;
        if (!groups.has(k)) groups.set(k, { team: l.team, players: [...set].sort((x, y) => (size === 4 ? (x === set[3]) - (y === set[3]) : 0) || (x.key < y.key ? -1 : 1)).map((p) => p.name), secs: 0, pf: 0, pa: 0, gf: 0, ga: 0 });
        const g = groups.get(k);
        for (const x of ['secs', 'pf', 'pa', 'gf', 'ga']) g[x] += l[x];
      }
    }
    return [...groups.values()]
      .filter((g) => g.secs >= least * 60 && (!name || g.players.some((p) => key(p) === key(name))))
      .map(({ secs, ...g }) => ({ ...g, minutes: r1(secs / 60), net: g.pf - g.pa, perGame: r1(((g.pf - g.pa) / secs) * 60 * GAME) }))
      .sort((x, y) => y.perGame - x.perGame || y.minutes - x.minutes);
  }

  /** How one person did against another: shooting at them in goal, and shooting with them as the closest defender. */
  function against(b, a, d) {
    const A = b.people.get(key(a)), D = b.people.get(key(d));
    return { shooter: A.name, other: D.name, inGoal: shooting(A.took.filter((s) => s.keeper === D)), guardedBy: shooting(A.took.filter((s) => s.defender === D && s.gap < 25)) };
  }
  function versus(list, pick) {
    const by = new Map();
    for (const s of list) { const p = pick(s); if (p) by.set(p, [...(by.get(p) ?? []), s]); }
    return [...by].map(([p, l]) => ({ name: p.name, team: p.team, ...shooting(l) })).sort((x, y) => y.shots - x.shots).slice(0, 12);
  }

  async function players({ season } = {}) {
    const b = await book(season);
    const seasons = (await db('games').where({ status: 'final' }).whereNotIn('season', db('seasons').where({ is_test: true }).select('number')).distinct('season')).map((r) => r.season).sort((x, y) => y - x);
    return { ...head(b), seasons, min: MIN, players: [...b.rows].sort((x, y) => y.minutes - x.minutes) };
  }
  async function player({ season, name, id } = {}) {
    const b = await book(season);
    const r = has(b, name, id);
    const p = b.people.get(key(r.name));
    return {
      ...head(b), ...r,
      shotMap: p.took.length ? { shots: p.took.map(shotOut), zones: zoneMap(b, p.took, 'shots') } : null,
      saveMap: p.faced.length ? { shots: p.faced.map(shotOut), zones: zoneMap(b, p.faced, 'saves') } : null,
      vsKeepers: versus(p.took, (s) => s.keeper),
      vsDefenders: versus(p.took.filter((s) => s.gap !== null && s.gap < 25), (s) => s.defender),
      vsShooters: versus(p.faced, (s) => s.by),
      duos: combosOf(b, 2, { name: r.name }).slice(0, 8),
      trios: combosOf(b, 3, { name: r.name }).slice(0, 5),
    };
  }
  async function combos({ season, size = 2, team } = {}) {
    size = Number(size);
    if (![2, 3, 4].includes(size)) throw new LeagueError('bad_request', 'size must be 2, 3 or 4.');
    const b = await book(season);
    return { ...head(b), size, minutes: MIN.together, combos: combosOf(b, size, { team }).slice(0, 100) };
  }
  async function matchup({ season, a, b: other } = {}) {
    const b = await book(season);
    const x = has(b, a), y = has(b, other);
    return { ...head(b), a: x, b: y, aShooting: against(b, x.name, y.name), bShooting: against(b, y.name, x.name) };
  }
  /** The hardest goals of the season, for Discord and the website. */
  async function hardest({ season, top = 10 } = {}) {
    const b = await book(season);
    return { ...head(b), goals: b.shots.filter((s) => s.r === 'goal').sort((x, y) => x.chance - y.chance).slice(0, top).map(shotOut) };
  }

  return { sync, players, player, combos, matchup, hardest, clear: () => books.clear() };
}
