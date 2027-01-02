import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createLeague } from '../src/league.js';
import { createOffice, parseLeagueTime } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createApi } from '../src/api.js';
import { importLeague } from '../src/db/import-league.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, db, linking, league, office;
const events = [];

const seed = {
  league: { name: 'Professional Handball Association', short: 'PHA', currentSeason: 0, starCap: 10 },
  teams: { DCP: { name: 'DC Phantoms', primary: '#6A2BE0' }, NYH: { name: 'New York Hammers', primary: '#FF0000' } },
  seasons: [{ n: 0, name: 'PHA Test Season 0', test: true }],
  rosters: { 0: {} },
};

async function link(rid, name, discordId) {
  const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
  await linking.redeemCode({ discordUserId: discordId, discordUsername: name.toLowerCase(), code });
}

before(async () => {
  db = await freshDb();
  await importLeague(db, seed, { log: () => {} });
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  for (const ev of ['offer', 'transaction', 'schedule']) office.events.on(ev, (e) => events.push([ev, e.action ?? e.kind]));
  const hub = createHub({ db, league, office, linking });
  const app = createApi({ linking, league, hub, gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
  await link('100', 'OwnerErik', '10000000000000100');
  await link('200', 'FreeAgentFred', '10000000000000200');
  await link('300', 'OtherOwner', '10000000000000300');
  await link('400', 'HammerHank', '10000000000000400');
  await office.setOwner({ team: 'DCP', robloxUserId: '100' });
  await office.setOwner({ team: 'NYH', robloxUserId: '300' });
  await league.sign({ player: 'HammerHank', robloxUserId: '400', team: 'NYH', stars: 3, by: 'test' });
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const get = (path) => fetch(base + path, { headers: { 'X-FBL-Game-Key': KEY } });
const act = (body) => fetch(base + '/v1/hub/action', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': KEY }, body: JSON.stringify(body) });

test('league time parsing: Eastern wall time, DST aware', () => {
  assert.equal(parseLeagueTime('2026-12-20 19:30'), Date.UTC(2026, 11, 21, 0, 30)); // EST = UTC-5
  assert.equal(parseLeagueTime('2026-07-04 7:00 pm'), Date.UTC(2026, 6, 4, 23, 0)); // EDT = UTC-4
  assert.equal(parseLeagueTime('nonsense'), null);
});

test('hub needs the game key and returns the contract shape', async () => {
  assert.equal((await fetch(base + '/v1/hub?user=100')).status, 401);
  const r = await get('/v1/hub?user=100');
  assert.equal(r.status, 200);
  const h = await r.json();
  assert.equal(h.season.name, 'PHA Test Season 0');
  assert.deepEqual(h.me, { id: '100', linked: true, discordUsername: 'ownererik', rating: null, role: 'owner', teamId: 'DCP', staff: false });
  const dcp = h.teams.find((t) => t.id === 'DCP');
  assert.equal(dcp.ownerName, 'OwnerErik');
  assert.equal(dcp.color, '#6A2BE0');
  assert.deepEqual(h.teams.find((t) => t.id === 'NYH').players.map((p) => p.id), ['400']);
  assert.ok(h.freeAgents.some((f) => f.id === '200'));
  assert.ok(!h.freeAgents.some((f) => f.id === '400'));
  for (const k of ['schedule', 'offers', 'transactions']) assert.ok(Array.isArray(h[k]));
});

test('sign offer: only an owner can send, only the player can answer, accepting signs them', async () => {
  let r = await act({ user: '200', action: 'offer_sign', playerId: '200' });
  assert.equal(r.status, 403);
  // Owners can't pick the stars; staff rate players and offers use that rating.
  const rated = await league.ratePlayer({ player: 'FreeAgentFred', stars: 2, by: 'staff' });
  assert.equal(rated.team, null);
  const fa = (await (await get('/v1/hub?user=100')).json()).freeAgents.find((p) => p.id === '200');
  assert.equal(fa.stars, 2);
  r = await act({ user: '100', action: 'offer_sign', playerId: '200', stars: 0.5 });
  assert.equal(r.status, 200, await r.clone().text());
  assert.match((await r.json()).message, /FreeAgentFred/);
  const playerView = await (await get('/v1/hub?user=200')).json();
  const offer = playerView.offers.find((o) => o.kind === 'sign');
  assert.ok(offer.canAnswer);
  assert.match(offer.text, /DC Phantoms offer FreeAgentFred/);
  const ownerView = await (await get('/v1/hub?user=100')).json();
  assert.equal(ownerView.offers.find((o) => o.id === offer.id).canAnswer, false);
  assert.equal((await act({ user: '300', action: 'answer', offerId: offer.id, accept: true })).status, 403);
  r = await act({ user: '200', action: 'answer', offerId: offer.id, accept: true });
  assert.equal(r.status, 200);
  assert.match((await r.json()).message, /DC Phantoms/);
  const after = await (await get('/v1/hub?user=200')).json();
  assert.deepEqual(after.me.role, 'player');
  assert.equal(after.me.teamId, 'DCP');
  assert.match(after.transactions[0].text, /DC Phantoms signed FreeAgentFred/);
  assert.equal(after.teams.find((t) => t.id === 'DCP').players.find((p) => p.id === '200').stars, 2);
  // Re-rating a signed player updates their roster spot and the cap used.
  const rr = await league.ratePlayer({ player: 'FreeAgentFred', stars: 4, by: 'staff' });
  assert.equal(rr.team.code, 'DCP');
  assert.equal(rr.team.used, 4);
  await league.setCap(12);
  assert.equal((await league.currentSeason()).cap, 12);
  await league.setCap(10);
  assert.equal((await act({ user: '200', action: 'answer', offerId: offer.id, accept: true })).status, 409);
  assert.ok(events.some(([e, a]) => e === 'transaction' && a === 'sign'));
});

test('trade offer: the other team answers and players swap', async () => {
  let r = await act({ user: '100', action: 'offer_trade', teamId: 'NYH', giveIds: ['200'], getIds: ['400'] });
  assert.equal(r.status, 200, await r.clone().text());
  const theirs = await (await get('/v1/hub?user=300')).json();
  const offer = theirs.offers.find((o) => o.kind === 'trade');
  assert.ok(offer.canAnswer);
  assert.match(offer.text, /FreeAgentFred for HammerHank/);
  r = await act({ user: '300', action: 'answer', offerId: offer.id, accept: true });
  assert.equal(r.status, 200, await r.clone().text());
  const h = await (await get('/v1/hub?user=100')).json();
  assert.deepEqual(h.teams.find((t) => t.id === 'DCP').players.map((p) => p.id), ['400']);
  assert.deepEqual(h.teams.find((t) => t.id === 'NYH').players.map((p) => p.id), ['200']);
});

test('a trade that would put either team over the cap is refused when it is offered', async () => {
  const over = async (cap, body, words) => {
    await league.setCap(cap);
    const r = await act({ action: 'offer_trade', ...body });
    const text = await r.text();
    assert.equal(r.status, 400, text);
    assert.match(JSON.parse(text).message, words);
  };
  // DCP has HammerHank (3), NYH has FreeAgentFred (4).
  await over(3, { user: '100', teamId: 'NYH', giveIds: ['400'], getIds: ['200'] }, /DC Phantoms would be at 4★ after this trade, over the 3★ cap/);
  await over(5, { user: '100', teamId: 'NYH', giveIds: ['400'], getIds: [] }, /New York Hammers would be at 7★ after this trade, over the 5★ cap/);
  assert.equal((await db('offers').where({ kind: 'trade', status: 'pending' })).length, 0);
  // Exactly at the cap is fine.
  await league.setCap(4);
  const r = await act({ user: '100', action: 'offer_trade', teamId: 'NYH', giveIds: ['400'], getIds: ['200'] });
  assert.equal(r.status, 200, await r.clone().text());
  await office.withdrawOffer({ id: (await db('offers').where({ kind: 'trade', status: 'pending' }).first()).id, actor: { robloxUserId: '100' } });
  await league.setCap(10);
});

test('move request: the other team accepts and the game moves; staff schedule from Discord', async () => {
  const start = Date.now() + 3 * 86400000;
  const game = await office.scheduleGame({ home: 'DCP', away: 'NYH', startsAt: start, actor: { staff: true } });
  const newAt = start + 86400000;
  let r = await act({ user: '100', action: 'offer_move', gameId: game.id, at: newAt });
  assert.equal(r.status, 200, await r.clone().text());
  const theirs = await (await get('/v1/hub?user=300')).json();
  const g = theirs.schedule.find((x) => x.id === game.id);
  assert.equal(g.move.byTeamId, 'DCP');
  assert.equal(g.move.at, newAt);
  r = await act({ user: '300', action: 'answer', offerId: g.move.id, accept: true });
  assert.equal(r.status, 200);
  const h = await (await get('/v1/hub?user=100')).json();
  assert.equal(h.schedule.find((x) => x.id === game.id).at, newAt);
  assert.equal(h.schedule.find((x) => x.id === game.id).move, null);
  assert.ok(events.some(([e, a]) => e === 'schedule' && a === 'moved'));
});

test('release and withdraw; bad actions get a readable message', async () => {
  let r = await act({ user: '100', action: 'offer_sign', playerId: '999' });
  assert.equal(r.status, 404);
  assert.ok((await r.json()).message);
  await link('500', 'NewGuy', '10000000000000500');
  r = await act({ user: '100', action: 'offer_sign', playerId: '500' });
  const id = (await (await get('/v1/hub?user=100')).json()).offers.find((o) => o.kind === 'sign').id;
  assert.equal((await act({ user: '300', action: 'withdraw', offerId: id })).status, 403);
  assert.equal((await act({ user: '100', action: 'withdraw', offerId: id })).status, 200);
  assert.equal((await act({ user: '300', action: 'release', playerId: '400' })).status, 403);
  r = await act({ user: '100', action: 'release', playerId: '400' });
  assert.equal(r.status, 200);
  assert.match((await r.json()).message, /HammerHank was released/);
  r = await act({ user: '100', action: 'fly' });
  assert.equal(r.status, 400);
});

test('admins can add, edit and remove teams', async () => {
  const t = await league.addTeam({ code: 'bos', name: 'Boston Bolts', primary: '1a2b3c' });
  assert.equal(t.code, 'BOS');
  assert.equal(t.primary, '#1A2B3C');
  await assert.rejects(league.addTeam({ code: 'BOS', name: 'Other' }), /already exists/);
  await assert.rejects(league.addTeam({ code: 'X', name: 'Bad Code' }), /2 to 5/);
  const { after } = await league.editTeam({ team: 'BOS', name: 'Boston Blaze', secondary: '#ffffff' });
  assert.equal(after.name, 'Boston Blaze');
  assert.equal(after.nick, 'Blaze');
  await assert.rejects(league.editTeam({ team: 'BOS', primary: 'red' }), /isn't a color/);
  const h = await (await get('/v1/hub?user=100')).json();
  assert.ok(h.teams.some((x) => x.id === 'BOS' && x.name === 'Boston Blaze'));
  await league.sign({ player: 'Temp', team: 'BOS', stars: 1, by: 'test' });
  await assert.rejects(league.removeTeam({ team: 'BOS' }), /still has 1 player/);
  await league.release({ player: 'Temp', by: 'test' });
  await league.removeTeam({ team: 'BOS' });
  assert.ok(!(await league.listTeams()).some((x) => x.code === 'BOS'));
});
