import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createApi } from '../src/api.js';
import { createLeague } from '../src/league.js';
import { createLiveFeed } from '../src/live-feed.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, db, live, clock = Date.parse('2026-12-31T01:00:00Z');
const make = () => createLiveFeed(db, { now: () => clock, teamAliases: {}, logger: { error() {} } });

before(async () => {
  db = await freshDb();
  const league = createLeague(db, { resolveNames: null });
  await db('seasons').insert({ number: 30, name: 'Season 30', is_current: true, team_star_cap: 25 });
  for (const [code, name] of [['PHI', 'Philadelphia Phantoms'], ['NOR', 'Northern Nightmares']])
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true });
  await db('league_archive').insert({ key: 'league', json: JSON.stringify({ players: [{ name: 'GoatedErik' }], avatars: { goatederik: { id: 11, name: 'QuaintYoungT' } } }), updated_at: 1 });
  live = make();
  // The API gets whichever feed is current, so a test can swap it to act out a server restart.
  const current = new Proxy({}, { get: (_, k) => (...a) => live[k](...a) });
  const app = createApi({ linking: createLinking(db), league, live: current, gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  live.stop();
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const post = async (path, body, key = KEY) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': key }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const get = async (path) => (await fetch(base + path)).json();
const ID = 'live-20261231-abc123';
const roster = [['QuaintYoungT', 11, 'H', 0], ['Keeps', 12, 'H', 1], ['Skater', 21, 'A', 0], ['Wall', 22, 'A', 1]];
const frame = (t, score = [0, 0], o = {}) => [t, 1, 100 + t, ...score, 120, 94, 1, 1, [1, 120, 94, 2, 4, 94, 3, 130, 90, 4, 236, 94]].map((v, i) => o[i] ?? v);
const batch = (o = {}) => ({ game: { home: 'Philadelphia Phantoms', away: 'Northern Nightmares', job: 'abc123' }, roster, frames: [], plays: [], ...o });
const goal = (n, t) => ({ n, t, pd: 1, ck: 100 + t, type: 'goal', side: 'H', p: 1, pts: 3, dist: 71, sc: [3, 0] });

/** Reads a stream and collects its events. */
async function watch(id) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/public/games/${id}/stream`, { signal: ctl.signal });
  const got = [];
  if (res.ok) (async () => {
    let buf = '';
    for await (const c of res.body.pipeThrough(new TextDecoderStream())) {
      buf += c;
      for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
        const m = /^event: (\w+)\ndata: (.*)$/s.exec(buf.slice(0, i));
        if (m) got.push([m[1], JSON.parse(m[2])]);
      }
    }
  })().catch(() => {});
  const until = async (type, n = 1) => {
    for (let i = 0; i < 200 && got.filter((e) => e[0] === type).length < n; i++) await new Promise((r) => setTimeout(r, 5));
    return got.filter((e) => e[0] === type).map((e) => e[1]);
  };
  return { status: res.status, headers: res.headers, got, until, close: () => ctl.abort() };
}

test('needs the game key and two league teams, and never makes up a team', async () => {
  assert.equal((await post(`/v1/live/${ID}`, batch(), 'nope')).status, 401);
  const r = await post(`/v1/live/${ID}`, batch({ game: { home: 'Custom FC', away: 'Northern Nightmares' } }));
  assert.deepEqual([r.status, r.body.error], [404, 'no_team']);
  assert.equal((await db('teams')).length, 2);
  assert.equal((await watch(ID)).status, 404);
});

test('refuses past teams, and knows a renamed team by its old name', async () => {
  await db('teams').insert([['LAK', 'Lakeside Labradors', false], ['AST', 'Atlantic Astros', false], ['EDM', 'Edmonton Elders', true]].map(([code, name, active]) => ({ code, slug: code.toLowerCase(), name, abbreviation: code, active })));
  await db('team_names').insert({ name_key: 'edmonton oldnames', code: 'EDM', changed_at: 1 });
  const from = (home, away, id) => post(`/v1/live/${id}`, batch({ game: { home, away, job: 'zzz999' } }));
  const both = await from('Lakeside Labradors', 'Atlantic Astros', 'live-past-1');
  const one = await from('Philadelphia Phantoms', 'Atlantic Astros', 'live-past-2');
  assert.deepEqual([both.body.error, one.body.error], ['no_team', 'no_team']);
  assert.equal((await from('Edmonton Oldnames', 'Philadelphia Phantoms', 'live-renamed')).status, 200);
  live.stop();
  live = make(); // forget it again
});

test('frames, plays and the box score reach a viewer, with site names', async () => {
  const a = await post(`/v1/live/${ID}`, batch({ frames: [frame(1)] }));
  assert.deepEqual(a.body, { ok: true, plays: 0 });
  const v = await watch(ID);
  assert.match(v.headers.get('content-type'), /event-stream/);
  assert.equal(v.headers.get('access-control-allow-origin'), '*');
  const [init] = await v.until('init');
  assert.deepEqual(init.lineups.PHI, [{ name: 'GoatedErik', pos: 'F' }, { name: 'Keeps', pos: 'GK' }]);
  assert.equal(init.snap.b[3], 'GoatedErik');

  const box = [['QuaintYoungT', 11, 'H', 0, 3, 0, 1, 2, 0, 0, 1, 0, 0], ['Wall', 22, 'A', 1, 0, 1, 0, 0, 0, 0, 0, 2, 3]];
  const body = batch({ frames: [frame(1.25), frame(1.5, [3, 0])], plays: [goal(1, 1.4)], box });
  assert.equal((await post(`/v1/live/${ID}`, body)).body.plays, 1);
  assert.equal((await post(`/v1/live/${ID}`, body)).body.plays, 1); // sent twice
  const plays = await v.until('play');
  const snaps = await v.until('snap', 2);
  await post(`/v1/live/${ID}`, batch({ frames: [frame(2, [3, 0])] }));
  assert.equal((await v.until('snap', 3)).length, 3);
  assert.equal(plays.length, 1);
  assert.deepEqual(plays[0], { n: 1, t: 1.4, pd: 1, ck: 101.4, type: 'goal', team: 'PHI', p: 'GoatedErik', pts: 3, dist: 71, sc: { PHI: 3, NOR: 0 } });
  assert.deepEqual(snaps[1].sc, { PHI: 3, NOR: 0 });
  const boxes = await v.until('box');
  assert.deepEqual(boxes[0].NOR, [{ name: 'Wall', pos: 'GK', sv: 2, ga: 3, ast: 1, int: 0, to: 0 }]);

  // A sub: the viewers get a new picture with the new lineup.
  await post(`/v1/live/${ID}`, batch({ roster: [...roster, ['Bench', 13, 'H', 0]], frames: [frame(2.25, [3, 0], { 9: [5, 100, 90, 2, 4, 94, 3, 130, 90, 4, 236, 94] })] }));
  assert.deepEqual((await v.until('init', 2))[1].lineups.PHI.map((p) => p.name), ['Bench', 'Keeps']);
  v.close();

  const g = (await get('/public/live')).games.find((x) => x.id === ID);
  assert.deepEqual([g.status, g.stream, g.score.PHI, g.period], ['live', true, 3, 1]);
  assert.equal((await db('games')).length, 0); // live coverage never writes official games
});

test('a server restart mid-game loses nothing that was saved, and asks for the rest again', async () => {
  await live.saveAll();
  await post(`/v1/live/${ID}`, batch({ plays: [goal(2, 3)] })); // after the save, so the restart loses it
  live.stop();
  live = make();
  const r = await post(`/v1/live/${ID}`, batch({ frames: [frame(4, [3, 0])], plays: [goal(3, 3.9)] }));
  assert.equal(r.body.plays, 1); // play 2 is missing, so 3 has to wait
  assert.equal((await post(`/v1/live/${ID}`, batch({ plays: [goal(2, 3), goal(3, 3.9)] }))).body.plays, 3);
});

test('the final whistle saves a replay, and the official result links to it', async () => {
  const v = await watch(ID);
  await post(`/v1/live/${ID}`, batch({ frames: [frame(5, [3, 0])], plays: [{ n: 4, t: 5, pd: 2, ck: 1200, type: 'final' }], final: true }));
  assert.deepEqual((await v.until('end'))[0], { status: 'final' });
  v.close();
  assert.equal((await get('/public/live')).games.length, 0);
  const player = (name, id, side) => ({ name, id, side, secs: 1200, pts: 0, ast: 0, shm: 0, sha: 0, tke: 0, int: 0, sv: 0, ga: 0, to: 0 });
  const res = await post('/v1/results', { gameId: '20261231-012000-abc123', home: { name: 'Philadelphia Phantoms', score: 3 }, away: { name: 'Northern Nightmares', score: 0 }, players: [player('Keeps', 12, 'Home')], season: '30' });
  assert.equal(res.body.saved, true);
  const [g] = (await get('/public/live')).games;
  assert.deepEqual([g.id, g.status, g.replay], ['20261231-012000-abc123', 'final', ID]);

  const clip = await get(`/public/games/${ID}/replay?from=2&to=4`);
  assert.deepEqual(clip.frames.map((f) => f[0]), [2, 2.25, 4]);
  live.stop();
  live = make(); // from the database now
  const full = await get('/public/games/20261231-012000-abc123/replay');
  assert.deepEqual([full.status, full.plays.length, full.frames.length], ['final', 4, 7]);
  assert.equal((await post(`/v1/live/${ID}`, batch({ frames: [frame(9)] }))).body.ended, true);
});

test('the close-up of a goal arrives in pieces and is kept apart from the replay', async () => {
  const id = 'live-20261231-film01', shot = (t) => [t, 1, 100, 90, 4, 50, 0, 12, [[1, 100, 90, 3, 91, [90, -10, -8, 0, 4, 70]], [4, 236, 94, 3, 999, 0]]];
  const send = (clip, plays = []) => post(`/v1/live/${id}`, batch({ plays, clip }));
  const seen = [];
  live.events.on('clip', (e) => seen.push(e));
  await send({ n: 1, from: 0, frames: [shot(1)], done: true }); // no such goal yet
  assert.equal((await fetch(`${base}/public/games/${id}/clips/1`)).status, 404);

  await send({ n: 1, from: 0, frames: [shot(1), shot(1.05), 'junk'] }, [goal(1, 1.1)]);
  await send({ n: 1, from: 2, frames: [shot(1.1)], done: true });
  await send({ n: 1, from: 0, frames: [shot(9)], done: true }); // sent twice: the first one stays
  const c = await get(`/public/games/${id}/clips/1`);
  assert.deepEqual(c.frames.map((f) => f[0]), [1, 1.05, 1.1]);
  assert.deepEqual(c.frames[0][8][0], [1, 100, 90, 3, 91, [90, -10, -8, 0, 4, 70]]);
  assert.ok(Math.abs(c.frames[0][8][1][4]) <= 180);
  assert.deepEqual([c.play.p, c.play.pts, c.home], ['GoatedErik', 3, 'PHI']);
  assert.deepEqual(seen, [{ id, n: 1 }]);

  await send({ n: 2, from: 0, frames: [shot(2)] }, [goal(2, 2)]);
  await send({ n: 2, from: 5, frames: [shot(2.5)], done: true }); // a piece went missing
  assert.equal((await fetch(`${base}/public/games/${id}/clips/2`)).status, 404);
  await live.saveAll();
  live.stop();
  live = make();
  assert.deepEqual((await get(`/public/games/${id}/replay`)).clips, [1]); // still listed after a restart
});

test('a game the arena stops talking about leaves the live list', async () => {
  const id = 'live-20261231-zzz999';
  await post(`/v1/live/${id}`, batch({ frames: [frame(1)] }));
  assert.equal((await get('/public/live')).games.filter((g) => g.status === 'live').length, 1);
  clock += 121_000;
  assert.equal((await get('/public/live')).games.filter((g) => g.status === 'live').length, 0);
});

test('nonsense from a broken script is refused or cleaned, not stored', async () => {
  assert.equal((await post('/v1/live/x', batch())).status, 400);
  const id = 'live-20261231-junk01';
  const r = await post(`/v1/live/${id}`, batch({ frames: ['x', [1], frame('NaN'), frame(2, [0, 0], { 5: 'abc', 9: [99, 1, 1, 1, 9e9, -9e9] })], plays: [{ n: 1, type: 'hack' }, null], box: [null] }));
  assert.equal(r.status, 200);
  const d = await get(`/public/games/${id}/replay`);
  assert.deepEqual(d.frames.at(-1)[9], [80, 1, 1, 1, 300, -40]);
  assert.equal(d.plays.length, 0);
});
