import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createLeague } from '../src/league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createDraft } from '../src/draft.js';
import { buildProfiles } from '../src/profiles.js';
import { createApi } from '../src/api.js';
import { importLeague } from '../src/db/import-league.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, db, league, office, hub;
const events = [];

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 31, starCap: 10 },
  teams: { TOR: { name: 'Toronto Wizards', primary: '#00B0F0' }, PHI: { name: 'Philadelphia Phantoms', primary: '#1E1E1E' } },
  seasons: [{ n: 30, name: 'Season 30' }, { n: 31, name: 'Season 31' }],
  players: [{ name: 'Rookie_One', f: [{ s: 30, t: 'PHI', pts: 40, ast: 5, tka: 2, int: 3, gp: 6 }], gk: [] }],
  aka: { Rookie_One: ['OldRookie'] },
  awards: { 30: [{ award: 'Most Valuable Player', player: 'OldRookie', team: 'Philadelphia Phantoms' }] },
  avatars: { rookie_one: { id: 500, name: 'Rookie_One' } },
  rosters: { 31: {} },
};

before(async () => {
  db = await freshDb();
  await db('draft_picks').del();
  await importLeague(db, seed, { log: () => {} });
  const linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  office.events.on('transaction', (e) => events.push([e.kind, e.player]));
  hub = createHub({ db, league, office, linking });
  const draft = createDraft({ db, league, office });
  const app = createApi({ linking, league, hub, draft, gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [rid, name, d] of [['100', 'OwnerErik', '1'], ['500', 'Rookie_One', '5'], ['600', 'Rookie_Two', '6']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: `1000000000000000${d}`, discordUsername: name.toLowerCase(), code });
  }
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const headers = { 'Content-Type': 'application/json', 'X-FBL-Game-Key': KEY };
const get = async (p, h = headers) => { const r = await fetch(base + p, { headers: h }); return { status: r.status, body: await r.json() }; };
const post = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
const first = { user: '999', staff: true, overall: 1, round: 1, teamId: 'TOR', playerId: '500', name: 'Rookie_One', stars: 4 };

test('needs the game key', async () => {
  assert.equal((await get('/v1/draft', {})).status, 401);
});

test('a pick goes on the roster, in transactions, the hub and the website feed', async () => {
  const before = await get('/v1/draft');
  assert.ok(before.body.prospects.some((p) => p.id === '500'));
  const r = await post('/v1/draft/pick', first);
  assert.equal(r.status, 200);
  assert.equal(r.body.already, false);
  const v = (await get('/v1/draft')).body;
  assert.deepEqual(v.picks.map((p) => [p.overall, p.teamId, p.playerId, p.stars]), [[1, 'TOR', '500', 4]]);
  assert.equal(v.teams.find((t) => t.id === 'TOR').capUsed, 4);
  assert.ok(!v.prospects.some((p) => p.id === '500'));
  assert.ok((await hub.view('')).transactions.some((t) => t.text === 'Toronto Wizards drafted Rookie_One'));
  const pub = await league.publicLeague();
  const { at, ...pick } = pub.draft[31][0];
  assert.ok(Math.abs(Date.now() - at) < 60_000);
  assert.deepEqual([pub.draft[31].length, pick], [1, { pick: 1, team: 'TOR', player: 'Rookie_One', stars: 4, round: 1 }]);
  assert.deepEqual(events.at(-1), ['draft', 'Rookie_One']);
});

test('sending the same pick again changes nothing; a different player for it is refused', async () => {
  const n = events.length;
  const again = await post('/v1/draft/pick', first);
  assert.equal(again.body.already, true);
  assert.equal(events.length, n);
  const clash = await post('/v1/draft/pick', { ...first, playerId: '600', name: 'Rookie_Two' });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.error, 'pick_taken');
});

test('two copies of a pick arriving together save it once', async () => {
  const two = { ...first, overall: 2, playerId: '700', name: 'Rookie_Three', stars: 1 };
  const rs = await Promise.all([post('/v1/draft/pick', two), post('/v1/draft/pick', two)]);
  assert.deepEqual(rs.map((r) => r.status), [200, 200]);
  assert.equal((await league.activeRoster(31, 'TOR')).filter((r) => r.name === 'Rookie_Three').length, 1);
});

test('owners pick only for their own team; the cap holds', async () => {
  const theirs = { user: '100', overall: 3, round: 1, teamId: 'PHI', playerId: '600', name: 'Rookie_Two', stars: 0.5 };
  assert.equal((await post('/v1/draft/pick', theirs)).status, 403);
  const over = await post('/v1/draft/pick', { ...theirs, teamId: 'TOR', user: '999', staff: true, stars: 5.0, overall: 3 });
  assert.equal(over.status, 200); // 4 + 1 + 5 = 10, exactly at the cap
  const past = await post('/v1/draft/pick', { ...first, overall: 4, playerId: '800', name: 'Rookie_Four', stars: 0.5 });
  assert.equal(past.body.error, 'over_cap');
  assert.equal((await get('/v1/draft')).body.picks.length, 3);
});

test('an owner can pick someone with no rating', async () => {
  const r = await post('/v1/draft/pick', { user: '100', overall: 5, round: 1, teamId: 'TOR', playerId: '900', name: 'Unrated_Guy' });
  assert.equal(r.status, 200);
  assert.equal(r.body.pick.stars, null);
  assert.match((await db('transactions').where({ player: 'Unrated_Guy' }).first()).note, /not rated yet$/);
  assert.equal((await post('/v1/draft/undo', { user: '999', staff: true, overall: 5 })).body.undone, true);
});

test('a preferred position is saved and shown on the profile', async () => {
  assert.equal((await post('/v1/draft/position', { playerId: '500', position: 'Goalkeeper' })).status, 200);
  assert.equal((await post('/v1/draft/position', { playerId: '500', position: 'Defense' })).body.position, 'Defense');
  assert.equal((await post('/v1/draft/position', { playerId: '500', position: '<b>' })).status, 400);
  const { body } = await get('/v1/draft/profile?id=500');
  assert.equal(body.position, 'Defense');
  assert.equal(body.plays, 'Field');
});

test('undo is staff only and leaves no trace of the pick', async () => {
  assert.equal((await post('/v1/draft/undo', { user: '100', overall: 1 })).status, 403);
  assert.equal((await post('/v1/draft/undo', { user: '999', staff: true, overall: 1 })).body.undone, true);
  assert.equal((await post('/v1/draft/undo', { user: '999', staff: true, overall: 1 })).body.undone, false);
  assert.ok(!(await league.activeRoster(31)).some((r) => r.name === 'Rookie_One'));
  assert.equal(await db('transactions').where({ player: 'Rookie_One' }).first(), undefined);
  assert.equal((await post('/v1/draft/pick', first)).status, 200);
});

test('profile: found by id or an old name, with awards given under the old name', async () => {
  const { body } = await get('/v1/draft/profile?name=OldRookie');
  assert.equal(body.name, 'Rookie_One');
  assert.equal(body.career.pts, 40);
  assert.equal(body.awards[0].award, 'Most Valuable Player');
  assert.equal(body.drafted[0].pick, 1);
  assert.equal((await get('/v1/draft/profile?id=500')).body.name, 'Rookie_One');
  assert.equal((await get('/v1/draft/profile?name=Nobody')).status, 404);
});

test('profiles from the real league history match the website', () => {
  const all = buildProfiles(JSON.parse(fs.readFileSync(new URL('../seed/league.json', import.meta.url), 'utf8')));
  const erik = all.find({ name: 'QuaintYoungT' });
  assert.equal(erik.name, 'GoatedErik');
  assert.equal(erik.career.pts, 2765); // test season left out
  assert.equal(erik.ranks.pts, 2);
});
