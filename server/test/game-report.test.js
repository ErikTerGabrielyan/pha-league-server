import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createApi } from '../src/api.js';
import { createLeague } from '../src/league.js';
import { createHub } from '../src/hub.js';
import { createOffice } from '../src/office.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, db, league, linking;
const looked = [];

before(async () => {
  db = await freshDb();
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: async (names) => (looked.push(...names), new Map()) });
  await db('seasons').insert({ number: 30, name: 'Season 30', is_current: true, team_star_cap: 25 });
  for (const [code, name] of [['PHI', 'Philadelphia Phantoms'], ['NOR', 'Northern Nightmares'], ['DCO', 'D.C. Owls']])
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true });
  const app = createApi({ linking, league, gameApiKey: KEY, resultsSeason: 31, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const send = async (body, key = KEY) => {
  const r = await fetch(`${base}/v1/results`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': key }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
// Same fields as `payload` in the League Server's GameDirector.Main.
const line = (name, id, side, o = {}) => ({ name, id, side, secs: 1200, pts: 0, ast: 0, shm: 0, sha: 0, tke: 0, int: 0, sv: 0, ga: 0, to: 0, ...o });
const report = (over = {}) => ({
  gameId: '20261230-200000-abc123',
  goldenGoal: false,
  overtime: true,
  home: { name: 'Philadelphia Phantoms', score: 5, vio: 1, timeouts: 0 },
  away: { name: 'Northern Nightmares', score: 4, vio: 2, timeouts: 1 },
  awards: { mvp: { name: 'FearIsAlwaysNear99', id: 11, line: '5 PTS' }, goalkeeper: { name: 'Keeps', id: 12, line: '6 SV' } },
  players: [
    line('FearIsAlwaysNear99', 11, 'Home', { pts: 5, shm: 3, sha: 6, secs: 1209 }),
    line('Keeps', 12, 'Home', { sv: 6, ga: 4 }),
    line('Skater', 21, 'Away', { pts: 4, shm: 4, sha: 9, to: 2 }),
    line('Watcher', 33, ''),
  ],
  season: 'Test Season',
  ...over,
});

test('a finished game is saved with user IDs, and sending it twice changes nothing', async () => {
  const a = await send(report());
  assert.equal(a.status, 200);
  assert.deepEqual([a.body.saved, a.body.game.home, a.body.game.away, a.body.game.season, a.body.game.created], [true, 'PHI', 'NOR', 31, true]);
  assert.equal((await send(report())).body.game.created, false);
  const rows = await db('stat_lines').where({ game_id: report().gameId }).orderBy('id');
  assert.equal(rows.length, 3); // the watcher had no side
  assert.deepEqual([rows.find((r) => r.player_name === 'Keeps').pos, rows.find((r) => r.player_name === 'Skater').to], ['GK', 2]);
  const fear = rows.find((r) => r.roblox_user_id === '11');
  assert.deepEqual([fear.player_name, fear.min, fear.sm, fear.sa], ['FearIsAlwaysNear99', 20.15, 3, 6]);
  assert.deepEqual(looked, []); // the game knows who played: no name lookups
  const s31 = (await league.publicLeague()).seasons.find((s) => s.n === 31);
  assert.deepEqual(s31.standings.map((r) => [r.team, r.w, r.l]), [['PHI', 1, 0], ['NOR', 0, 1]]);
});

test('the Discord post about the same game does not replace what the game sent', async () => {
  const post = {
    gameId: report().gameId, season: null, teams: ['Northern Nightmares', 'Philadelphia Phantoms'], score: { 'Northern Nightmares': 4, 'Philadelphia Phantoms': 5 },
    awards: {}, box: { 'Philadelphia Phantoms': { players: [{ name: 'FearIsAlwaysNe', min: 1, pts: 1, ast: 0, sm: 0, sa: 0, tka: 0, int: 0, to: 0, sv: 0, ga: 0 }] } },
  };
  assert.equal((await league.ingestResult(post, { season: 31 })).kept, true);
  assert.equal((await db('stat_lines').where({ game_id: post.gameId })).length, 3);
  // The other way round, the game's own report wins.
  await league.ingestResult({ ...post, gameId: 'post-first-1' }, { season: 31 });
  await send(report({ gameId: 'post-first-1' }));
  assert.equal((await db('stat_lines').where({ game_id: 'post-first-1' })).length, 3);
});

test('a forfeit counts for the named winner even when they trail', async () => {
  const row = async (team) => (await league.publicLeague()).seasons.find((s) => s.n === 31).standings.find((r) => r.team === team);
  const [phi, nor] = [await row('PHI'), await row('NOR')];
  const r = await send(report({ gameId: 'forfeit-0001', result: { kind: 'fft', winner: 'Away', label: 'x' } })); // Home leads 5-4
  assert.equal(r.status, 200);
  assert.deepEqual([(await row('NOR')).w - nor.w, (await row('PHI')).l - phi.l, (await row('PHI')).w - phi.w], [1, 1, 0]);
  const hubView = await createHub({ db, league, office: createOffice(db, league, linking), linking }).view('1');
  assert.ok(hubView.teams);
  assert.match((await db('stories').where({ id: 'result-forfeit-0001' }).first()).title, /^Northern Nightmares win by forfeit/);
  await send(report({ gameId: 'tie-00000001', result: { kind: 'tie' } }));
  assert.deepEqual([(await row('PHI')).w - phi.w, (await row('NOR')).w - nor.w], [0, 1]);
  assert.equal((await send(report({ gameId: 'forfeit-0002', result: { kind: 'fft' } }))).status, 400);
});

test('test games and scrimmages are answered but not saved', async () => {
  const before = (await db('games')).length;
  for (const over of [{ gameId: 'TEST-20261230-200000' }, { gameId: 'scrim-000001', season: 'Scrimmage' }]) {
    const r = await send(report(over));
    assert.deepEqual([r.status, r.body.ok, r.body.saved], [200, true, false]);
  }
  assert.equal((await db('games')).length, before);
});

test("the arena's team spelling finds the right team", async () => {
  const r = await send(report({ gameId: 'dc-owls-0001', away: { name: 'DC Owls', score: 0 } }));
  assert.equal(r.body.game.away, 'DCO');
  assert.equal((await db('teams')).length, 3); // nothing new was made up
  // An alias for a team this league doesn't have must not lose the game.
  assert.equal((await send(report({ gameId: 'eiders-00001', away: { name: 'Edmonton Eiders', score: 0 } }))).status, 200);
});

test('a wrong key or a broken report is refused', async () => {
  assert.equal((await send(report(), 'wrong')).status, 401);
  for (const over of [{ gameId: '' }, { home: { name: 'X' } }, { players: 'none' }, { away: { name: 'Philadelphia Phantoms', score: 1 } }])
    assert.equal((await send(report({ gameId: 'broken-0001', ...over }))).status, 400);
  assert.equal((await db('games').where({ id: 'broken-0001' })).length, 0);
});
