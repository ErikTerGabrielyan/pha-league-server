import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createApi } from '../src/api.js';
import { createLiveFeed } from '../src/live-feed.js';
import { createAnalytics, migrateAnalytics } from '../src/analytics/index.js';
import { readGame } from '../src/analytics/track.js';
import { buildModel, openGoal, zoneOf } from '../src/analytics/model.js';
import { combosCard, mapCard, usageCard } from '../src/analytics/pictures.js';
import { ANALYTICS_COMMANDS, createAnalyticsBot } from '../src/bot/analytics-commands.js';
import { addSampleSeason, sampleGame } from '../scripts/sample-season.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let db, league, analytics, games, server, base;
before(async () => {
  db = await freshDb();
  league = createLeague(db, { resolveNames: null });
  await db('seasons').insert([{ number: 1, name: 'Season 1', is_current: true, is_test: false }, { number: 0, name: 'Test Season', is_test: true, is_current: false }]);
  for (const code of ['PHI', 'TOR', 'KYO', 'NOR']) await db('teams').insert({ code, slug: code.toLowerCase(), name: code, abbreviation: code, active: true });
  const live = createLiveFeed(db);
  await live.decorate({ games: [], season: 1 }); // makes live_games
  live.stop();
  await migrateAnalytics(db);
  games = await addSampleSeason(db, { season: 1, minutes: 10 });
  analytics = createAnalytics({ db, league });
  const app = createApi({ linking: createLinking(db), league, analytics, gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});
const get = async (path) => { const r = await fetch(base + path); return { status: r.status, body: await r.json() }; };

// A hand-made game: H attacks x = 240. 1-3 and keeper 4 against 5-7 and keeper 8.
const roster = ['H1', 'H2', 'H3', 'HK', 'A1', 'A2', 'A3', 'AK'].map((name, i) => ({ name, id: String(i + 1), side: i < 4 ? 'H' : 'A', gk: i % 4 === 3 }));
const SPOTS = { 1: [180, 94], 2: [150, 60], 3: [150, 130], 4: [5, 94], 5: [190, 100], 6: [120, 60], 7: [120, 130], 8: [235, 90] };
const frame = (t, holder, { spots = SPOTS, ball = null, ck = Math.floor(t), score = [0, 0] } = {}) => [t, 1, ck, ...score, ...(ball ?? spots[holder] ?? [120, 94]), 1, holder, Object.entries(spots).flatMap(([i, p]) => [Number(i), ...p])];
const made = (o) => ({ home: 'PHI', away: 'TOR', roster, keepers: [[0, 4, 8]], ...o });

test('every shot in a season is found, with who shot it, from where, and where the keeper stood', () => {
  let ties = 0;
  for (const g of games) {
    const r = readGame(g.game);
    assert.equal(r.missed, 0);
    assert.equal(r.shots.length, g.truth.length);
    r.shots.forEach((s, i) => {
      const t = g.truth[i];
      assert.deepEqual([r.players[s.p].name, s.r], [t.shooter, t.r]);
      // Positions come to a tenth of a stud, so of two defenders just as close either may be named.
      assert.ok(Math.abs(s.gap - t.gap) < 0.2);
      if (r.players[s.near].name !== t.defender) ties++;
      assert.ok(Math.hypot(s.u - t.u, s.v - t.v) < 0.3 && Math.hypot(s.ku - t.ku, s.kv - t.kv) < 0.3);
    });
  }
  assert.ok(ties <= 3, `${ties} defenders differ`);
});

test('a shot between two pictures is put halfway, and an extra picture at the release is used as it is', () => {
  const later = { ...SPOTS, 1: [184, 94] };
  const shot = (ball) => readGame(made({ frames: [frame(1, 1), frame(1.25, 0, { spots: later, ball }), frame(2, 8)], plays: [{ n: 1, t: 2, type: 'save', team: 'TOR', p: 'AK', q: 'H1' }] })).shots[0];
  assert.equal(shot([210, 94]).u, 58); // 240 - 182
  assert.equal(shot([185, 94]).u, 56); // 240 - 184
});

test('a shooter who picks up their own miss: the shot is where it was taken, not the rebound', () => {
  const back = { ...SPOTS, 1: [225, 120] };
  const r = readGame(made({ frames: [frame(1, 1), frame(1.25, 0, { ball: [210, 105] }), frame(2, 0, { spots: back, ball: [230, 125] }), frame(2.25, 1, { spots: back })], plays: [{ n: 1, t: 2.4, type: 'miss', team: 'PHI', p: 'H1' }] }));
  assert.equal(r.shots[0].u, 60);
});

test("left and right are the shooter's own, whichever goal they attack", () => {
  const one = (holder, spot, team, name) => readGame(made({ frames: [frame(1, holder, { spots: { ...SPOTS, [holder]: spot } }), frame(1.25, 0, { spots: { ...SPOTS, [holder]: spot } })], plays: [{ n: 1, t: 1.5, type: 'miss', team, p: name }] })).shots[0];
  assert.deepEqual([one(1, [190, 124], 'PHI', 'H1')].map((s) => [s.u, s.v])[0], [50, 30]); // facing x = 240, +z is on the right
  assert.deepEqual([one(5, [50, 64], 'TOR', 'A1')].map((s) => [s.u, s.v])[0], [50, 30]);
  assert.equal(zoneOf({ u: 50, v: 30 }), 'mid-R');
});

test('plus/minus counts goals for whoever was on, through a sub, a blink and an own goal', () => {
  const sub = [...roster, { name: 'H9', id: '9', side: 'H', gk: false }];
  const { 3: _out, ...rest } = SPOTS;
  const after = { ...rest, 9: [150, 130] };
  const frames = [];
  for (let t = 0; t < 60; t += 1) frames.push(frame(t, 2, { spots: t === 20 ? rest : t < 30 ? SPOTS : after })); // H3 is missing for one picture at 20
  const r = readGame(made({ roster: sub, frames, plays: [
    { n: 1, t: 20.5, type: 'goal', team: 'PHI', p: 'H2', pts: 3 },
    { n: 2, t: 40.5, type: 'goal', team: 'TOR', p: 'H2', pts: 1, own: true },
  ] }));
  const home = r.lineups.filter((l) => l.team === 'PHI').map((l) => [l.f.map((i) => r.players[i].name).join(), r.players[l.gk].name, l.pf, l.pa, l.secs]);
  assert.deepEqual(home, [['H1,H2,H3', 'HK', 3, 0, 30], ['H1,H2,H9', 'HK', 0, 1, 29]]);
  assert.equal(r.shots.length, 0 + 1); // the own goal is nobody's shot
});

test('a stopped clock counts for nobody, and two keepers in one game each get their own shots', () => {
  const frames = [frame(1, 1), frame(1.25, 0, { ball: [200, 94] }), frame(2, 8)];
  const swapped = { ...SPOTS, 7: [236, 94], 8: [150, 30] };
  frames.push(frame(10, 1, { spots: swapped, ck: 2 }), frame(10.25, 0, { spots: swapped, ck: 2, ball: [200, 94] }));
  const r = readGame(made({ keepers: [[0, 4, 8], [9, 4, 7]], frames, plays: [{ n: 1, t: 2, type: 'save', team: 'TOR', p: 'AK', q: 'H1' }, { n: 2, t: 10.6, type: 'goal', team: 'PHI', p: 'H1', pts: 1 }] }));
  assert.deepEqual(r.shots.map((s) => r.players[s.gk].name), ['AK', 'A3']);
  assert.ok(r.players.every((p) => p.secs <= 2));
});

test('a harder shot has a lower chance: farther, tighter, a better placed keeper, a close defender', () => {
  const m = buildModel([]);
  const s = { u: 45, v: 0, ku: 10, kv: 8, gap: 40 };
  const c = m.chance(s);
  assert.ok(m.chance({ ...s, u: 90 }) < c);
  assert.ok(m.chance({ ...s, u: 20, v: 40 }) < c);
  assert.ok(m.chance({ ...s, kv: 0 }) < c);
  assert.ok(m.chance({ ...s, gap: 3 }) < c);
  assert.equal(openGoal({ u: 40, v: 0, ku: null }), 1);
  // It learns: a league that scores on everything pulls every chance up.
  const learned = buildModel(Array.from({ length: 300 }, (_, i) => ({ ...s, u: 35 + (i % 50), r: 'goal' })));
  assert.ok(learned.chance(s) > 0.9);
});

test("the season adds up: goals, plus/minus and expected goals match what was really played", async () => {
  const a = await analytics.players();
  assert.deepEqual(a.league, { games: 12, tracked: 12, shots: games.reduce((n, g) => n + g.truth.length, 0) });
  const goals = games.reduce((n, g) => n + g.truth.filter((t) => t.r === 'goal').length, 0);
  const took = a.players.filter((p) => p.shooting);
  assert.equal(took.reduce((n, p) => n + p.shooting.goals, 0), goals);
  assert.ok(Math.abs(took.reduce((n, p) => n + p.shooting.over, 0)) < goals * 0.03); // the league as a whole is average
  const net = (team) => games.reduce((n, g) => n + (g.game.home === team ? 1 : g.game.away === team ? -1 : 0) * (g.score.home - g.score.away), 0);
  assert.equal(a.players.find((p) => p.name === 'SampleWall').plusMinus.total, net('PHI')); // never subbed
  const by = Object.fromEntries(a.players.map((p) => [p.name, p]));
  assert.ok(by.SampleSniper.shooting.over > 5 && by.SampleSniper.tags.includes('Sniper'));
  assert.ok(by.SampleSniper.usage.usg > by.SampleStopper.usage.usg);
  assert.equal(by.SampleWall.usage, null);
});

test('duos, trios and lines; matchups; maps', async () => {
  for (const [size, n] of [[2, 2], [3, 3], [4, 4]]) {
    const c = await analytics.combos({ size });
    assert.ok(c.combos.length > 3 && c.combos.every((x) => new Set(x.players).size === n && x.minutes >= c.minutes));
    assert.ok(c.combos.every((x, i, l) => !i || l[i - 1].perGame >= x.perGame));
  }
  assert.ok((await analytics.combos({ size: 2 })).combos.every((c) => !c.players.includes('SampleWall'))); // duos are field players
  const p = await analytics.player({ name: 'samplesniper' });
  assert.equal(p.shotMap.zones.reduce((n, z) => n + z.shots, 0), p.shooting.shots);
  assert.equal(p.vsKeepers.reduce((n, k) => n + k.goals, 0), p.shooting.goals);
  const m = await analytics.matchup({ a: 'SampleSniper', b: 'DemoGlove' });
  assert.equal(m.aShooting.inGoal.shots, p.vsKeepers.find((k) => k.name === 'DemoGlove').shots);
  await assert.rejects(analytics.player({ name: 'nobody' }), { code: 'no_player' });
  assert.ok(mapCard(p, 'shots', { stage: 'x', teams: {} }).tiles.length > 3);
  assert.equal(mapCard(p, 'saves', { stage: 'x', teams: {} }), null);
  assert.ok(combosCard(await analytics.combos({ size: 2 }), { stage: 'x', teams: {} }).rows.length);
  assert.ok(usageCard(await analytics.players(), { stage: 'x', teams: {} }).rows.length);
});

test('usage works without tracking, leaves out games with lost minutes, and test seasons stay out of "all"', async () => {
  const line = (game_id, team, player_name, o) => ({ game_id, team, player_name, pos: 'F', min: 20, pts: 0, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0, ...o });
  for (const id of ['T1', 'T2', 'T3']) {
    await db('games').insert({ id, season: 0, home: 'KYO', away: 'NOR', status: 'final', updated_at: 1 });
    const lost = id === 'T3';
    for (const team of ['KYO', 'NOR']) await db('stat_lines').insert([line(id, team, `${team}one`, { sa: 8, to: 2 }), line(id, team, `${team}two`, { sa: 5, min: lost ? 0 : 20 }), line(id, team, `${team}three`, { sa: 5, min: lost ? 3 : 20 }), line(id, team, `${team}gk`, { pos: 'GK', sv: 5 })]);
  }
  const a = await analytics.players({ season: '0' });
  const one = a.players.find((p) => p.name === 'KYOone');
  assert.equal(one.usage.usg, 50);
  assert.equal(one.usage.minutes, 40);
  assert.equal(one.shooting, null);
  assert.ok(!(await analytics.players({ season: 'all' })).players.some((p) => p.name === 'KYOone'));
});

test('while the current season is a test, nothing shows unless that season is asked for', async () => {
  await db('seasons').where({ number: 1 }).update({ is_current: false });
  await db('seasons').where({ number: 0 }).update({ is_current: true });
  try {
    const own = createAnalytics({ db, league });
    const now = await own.players();
    assert.deepEqual([now.season, now.players.length, now.league.games], [null, 0, 0]);
    await assert.rejects(own.player({ name: 'SampleSniper' }), { code: 'no_player' });
    assert.ok((await own.players({ season: 1 })).players.length > 0);
  } finally {
    await db('seasons').where({ number: 0 }).update({ is_current: false });
    await db('seasons').where({ number: 1 }).update({ is_current: true });
  }
});

test('a corrected or deleted result changes the answer', async () => {
  const id = games[0].result;
  const total = (await analytics.players()).league.games;
  await db('games').where({ id }).update({ status: 'scheduled', updated_at: 5 });
  const fresh = createAnalytics({ db, league });
  const a = await fresh.players();
  assert.deepEqual([a.league.games, a.league.tracked], [total - 1, total - 1]);
  await db('games').where({ id }).update({ status: 'final' });
});

test('the website can read it, the arena has no say, and it is missing when switched off', async () => {
  const r = await get('/public/analytics/players?season=1');
  assert.equal(r.status, 200);
  assert.ok(r.body.players.length > 10);
  assert.equal((await get('/public/analytics/player?name=SampleSniper')).body.name, 'SampleSniper');
  assert.equal((await get('/public/analytics/combos?size=9')).status, 400);
  assert.equal((await get('/public/analytics/hardest')).body.goals.length, 10);
  assert.ok(!JSON.stringify((await get('/public/live')).body).includes('usage'));
  const hub = (path, key = KEY) => fetch(base + path, { headers: { 'X-FBL-Game-Key': key } });
  assert.equal((await hub('/v1/analytics/players', 'wrong')).status, 401);
  assert.ok((await (await hub('/v1/analytics/matchup?a=SampleSniper&b=DemoGlove')).json()).aShooting.inGoal.shots > 0);
  // On by itself for FBL only, and ADVANCED_STATS=false turns it off there too.
  const has = (env) => execFileSync(process.execPath, ['--input-type=module', '-e', "const { commandDefinitions } = await import('./src/bot/commands.js'); console.log(commandDefinitions.some((c) => c.name === 'analytics'))"], { cwd: fileURLToPath(new URL('..', import.meta.url)), env: { PATH: process.env.PATH, ...env } }).toString().trim();
  assert.equal(has({ LEAGUE_SHORT: 'FBL' }), 'true');
  assert.equal(has({ LEAGUE_SHORT: 'FBL', ADVANCED_STATS: 'false' }), 'false');
  assert.equal(has({ LEAGUE_SHORT: 'PHA' }), 'false');
});

test('live coverage writes down every keeper change', async () => {
  const live = createLiveFeed(db, { teamAliases: {} });
  const people = (k) => [['a', 1, 'H', k === 1 ? 1 : 0], ['b', 2, 'H', k === 2 ? 1 : 0], ['c', 3, 'A', 1]];
  const f = (t) => [t, 1, t, 0, 0, 1, 1, 1, 0, [1, 5, 5, 2, 9, 9, 3, 200, 90]];
  const send = (t, k) => live.ingest('live-keepers-1', { game: { home: 'PHI', away: 'TOR', job: 'k' }, roster: people(k), frames: [f(t)] });
  await send(1, 1); await send(2, 1); await send(3, 2);
  let out;
  await live.replay({ params: { id: 'live-keepers-1' }, query: {} }, { json: (d) => { out = d; } });
  assert.deepEqual(out.keepers, [[1, 1, 3], [3, 2, 3]]);
  live.stop();
});

test('/analytics answers in words when there is no picture, and says so plainly when there is nothing', async () => {
  assert.deepEqual(ANALYTICS_COMMANDS[0].options.map((o) => o.name), ['player', 'best', 'usage', 'matchup']);
  const none = async () => { throw new Error('no Chromium'); };
  const bot = createAnalyticsBot({ analytics, drawing: { map: none, combos: none, usage: none }, logger: { warn() {} } });
  const ask = async (sub, o = {}) => {
    const said = [];
    await bot.command({ options: { getSubcommand: () => sub, getString: (k) => o[k] ?? null, getInteger: (k) => o[k] ?? null }, deferReply: async () => {}, editReply: async (m) => said.push(m.embeds[0].toJSON()), deleteReply: async () => {}, followUp: async (m) => said.push(m.content) });
    return said[0];
  };
  assert.match((await ask('player', { player: 'SampleSniper' })).description, /over expected/);
  assert.match((await ask('best', { group: 3 })).description, /per game/);
  assert.match((await ask('usage')).description, /%/);
  assert.match((await ask('matchup', { player: 'SampleSniper', against: 'DemoGlove' })).description, /in goal/);
  assert.match(await ask('player', { player: 'nobody' }), /no advanced stats/);
});

test('reading a full-length game is quick', () => {
  const g = sampleGame({ home: 'PHI', away: 'TOR', seed: 5 });
  const t = process.hrtime.bigint();
  readGame(g.game);
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 500);
});
