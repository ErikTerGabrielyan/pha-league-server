import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLinking } from '../src/linking.js';
import { createLeague } from '../src/league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createVenues } from '../src/venues.js';
import { createApi } from '../src/api.js';
import { importLeague } from '../src/db/import-league.js';

const KEY = 'test-key-0123456789abcdefghijkl';
let server, base, db, league;
let clock = Date.UTC(2027, 0, 1);

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 0, starCap: 10 },
  teams: { DCP: { name: 'DC Phantoms', primary: '#6A2BE0' }, NYH: { name: 'New York Hammers', primary: '#FF0000' } },
  seasons: [{ n: 0, name: 'Test Season 0', test: true }],
  rosters: { 0: {} },
};

before(async () => {
  db = await freshDb();
  await importLeague(db, seed, { log: () => {} });
  const linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  const office = createOffice(db, league, linking);
  const link = async (rid, name, did) => {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: did, discordUsername: name.toLowerCase(), code });
  };
  await link('100', 'Owner', '10000000000000100');
  await link('400', 'Hank', '10000000000000400');
  await link('401', 'HankAlt', '10000000000000400');
  await link('500', 'Dana', '10000000000000500');
  await office.setOwner({ team: 'DCP', robloxUserId: '100' });
  await league.sign({ player: 'Dana', robloxUserId: '500', team: 'DCP', stars: 3, by: 'test' });
  await league.sign({ player: 'Hank', robloxUserId: '400', team: 'NYH', stars: 3, by: 'test' });
  const hub = createHub({ db, league, office, linking, venues: createVenues({ db, league, now: () => clock }) });
  const app = createApi({ linking, league, hub, gameApiKey: KEY, logger: { error() {} } });
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await db.destroy();
});

const post = async (path, body, key = KEY) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-FBL-Game-Key': key }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const venues = async (user, q = '') => (await (await fetch(`${base}/v1/hub?user=${user}${q}`, { headers: { 'X-FBL-Game-Key': KEY } })).json()).venues;
const facility = async (user, team = 'DCP') => (await venues(user)).facilities.find((f) => f.teamId === team);
const enter = (user, teamId = 'DCP', more = {}) => post('/v1/venues/enter', { user, teamId, ...more });
const status = (user, s, more = {}) => post('/v1/hub/action', { user, action: 'facility_status', status: s, ...more });
const beat = (ids, more = {}) => post('/v1/venues/beat', { job: 'f1', kind: 'facility', team: 'DCP', max: 30, players: ids.map((id) => ({ id, name: 'P' + id })), ...more });

test('the game key is required', async () => {
  assert.equal((await post('/v1/venues/enter', { user: '100', teamId: 'DCP' }, 'wrong')).status, 401);
});

test('every team has a facility, and a private one is for its own team', async () => {
  assert.deepEqual((await venues('100')).facilities.map((f) => [f.teamId, f.status, f.mine, f.canJoin]), [['DCP', 'private', true, true], ['NYH', 'private', false, false]]);
  const a = await enter('100');
  const b = await enter('500');
  assert.equal(a.status, 200);
  assert.match(a.serverId, /^[0-9a-f-]{36}$/);
  assert.equal(a.serverId, b.serverId, 'the whole team is sent to the same server');
  assert.notEqual((await enter('400', 'NYH')).serverId, a.serverId);
  assert.equal((await enter('400')).status, 403);
  assert.equal((await enter('999')).status, 403);
  assert.equal((await enter('999', 'DCP', { staff: true })).status, 200);
  assert.equal((await enter('100', 'XXX')).status, 404);
});

test('an alt goes where its main goes', async () => {
  assert.equal((await enter('401', 'NYH')).status, 200);
  assert.equal((await enter('401', 'DCP')).status, 403);
});

test('looking for a scrim lets league players in, open lets everyone in', async () => {
  assert.equal((await status('500', 'scrim')).status, 200);
  assert.equal((await enter('400')).status, 200);
  assert.equal((await enter('999')).status, 403);
  await status('100', 'open');
  assert.equal((await enter('999')).status, 200);
  assert.equal((await facility('999')).canJoin, true);
  assert.equal((await status('100', 'party')).status, 400);
  assert.equal((await status('400', 'private', { teamId: 'DCP' })).status, 403);
  assert.equal((await status('999', 'private')).status, 403);
  await status('100', 'private');
  assert.equal((await enter('999')).status, 403);
});

test('an invited guest can join for 12 hours', async () => {
  await post('/v1/hub/action', { user: '500', action: 'facility_invite', guestId: '999', name: 'Guest' });
  assert.equal((await enter('999')).status, 200);
  clock += 13 * 3600_000;
  assert.equal((await enter('999')).status, 403);
  await post('/v1/hub/action', { user: '500', action: 'facility_invite', guestId: '999', name: 'Guest' });
  await post('/v1/hub/action', { user: '500', action: 'facility_uninvite', guestId: '999' });
  assert.equal((await enter('999')).status, 403);
});

test('a server learns its team from the hub visit, and keeps it', async () => {
  assert.equal((await post('/v1/venues/claim', { psid: 'room-1', user: '999' })).status, 403);
  await enter('100');
  const c = await post('/v1/venues/claim', { psid: 'room-1', user: '100' });
  assert.deepEqual([c.id, c.name, c.color, c.logo], ['DCP', 'DC Phantoms', '#6A2BE0', null]);
  await enter('400', 'NYH');
  assert.equal((await post('/v1/venues/claim', { psid: 'room-1', user: '400' })).id, 'DCP');
  assert.equal((await post('/v1/venues/claim', { psid: '', user: '100' })).status, 400);
});

test('a facility hears who has commands, and a released player loses them', async () => {
  let r = await beat(['100', '500', '400']);
  assert.deepEqual(r.roles, { 100: { role: 'boss', team: 'DCP' }, 500: { role: 'player', team: 'DCP' }, 400: { role: null, team: 'NYH' } });
  await status('100', 'scrim');
  r = await beat(['400']);
  assert.deepEqual(r.roles['400'], { role: 'guest', team: 'NYH' });
  await status('100', 'private');
  await league.release({ player: 'Dana', by: 'test' });
  r = await beat(['500']);
  assert.equal(r.roles['500'].role, null);
  assert.match(r.message, /private/);
});

test('the list shows who is where, and a silent server drops off', async () => {
  await beat(['100', '500'], { game: { live: true, scrimmage: false, home: 'DC', away: 'NY', homeScore: 2, awayScore: 1 } });
  await post('/v1/venues/beat', { job: 'a1', kind: 'arena', place: '81668714713302', max: 40, players: [{ id: '400', name: 'Hank' }], game: { live: true, home: 'DC', away: 'NY' } });
  const f = await facility('400');
  assert.deepEqual([f.online, f.players, f.game.scrimmage, f.game.homeScore], [2, ['P100', 'P500'], true, 2]);
  const { arenas } = await venues('400');
  assert.deepEqual([arenas.length, arenas[0].online, arenas[0].place, arenas[0].game.scrimmage], [1, 1, '81668714713302', false]);
  await beat([], { closing: true });
  assert.equal((await facility('400')).online, 0);
  clock += 70_000;
  assert.equal((await venues('400')).arenas.length, 0);
});

test('bad reports are refused', async () => {
  assert.equal((await post('/v1/venues/beat', { kind: 'arena' })).status, 400);
  assert.equal((await post('/v1/venues/beat', { job: 'x', kind: 'zoo' })).status, 400);
  assert.equal((await post('/v1/venues/beat', { job: 'x', kind: 'arena', players: 'many', game: 'yes' })).status, 200);
});

test('pressing Join on two teams never gives a new server to the wrong one', async () => {
  clock += 10 * 60_000;
  const staff = { staff: true };
  await enter('999', 'DCP', staff);
  await enter('999', 'NYH', staff);
  assert.equal((await post('/v1/venues/claim', { psid: 'either', user: '999' })).status, 403);
  await enter('999', 'NYH', staff);
  assert.equal((await post('/v1/venues/claim', { psid: 'either', user: '999' })).id, 'NYH', 'joining once more settles it');
  // somebody who already arrived at one facility can go on to a new one right away
  await enter('999', 'DCP', staff);
  await beat(['999']);
  await enter('999', 'NYH', staff);
  assert.equal((await post('/v1/venues/claim', { psid: 'newer', user: '999' })).id, 'NYH');
});

test('each place a facility runs in has its own servers, and an older hub keeps the ones it had', async () => {
  const join = (place, team = 'DCP') => enter('100', team, { staff: true, place }).then((r) => r.serverId);
  const old = await join();
  const real = await join('123456789');
  assert.equal(await join(), old);
  assert.equal(await join('123456789'), real);
  assert.equal(new Set([old, real, await join('70771024556857'), await join('123456789', 'NYH')]).size, 4);
  // Roblox names a reserved server by the ID it was made with, so it's known without a fresh visit from the hub
  assert.equal((await post('/v1/venues/claim', { psid: real, user: '555' })).id, 'DCP');
  assert.equal((await post('/v1/venues/claim', { psid: old, user: '555' })).id, 'DCP');
  assert.equal((await enter('100', 'DCP', { staff: true, place: 'nope' })).status, 400);
});

test('teams challenge each other, and a yes lets the visitors in for two hours', async () => {
  clock += 24 * 3600_000;
  const act = (user, action, more = {}) => post('/v1/hub/action', { user, action, ...more });
  await status('100', 'private');
  const between = async (team, other) => (await beat([], { job: 'x' + team, team })).teams.find((t) => t.id === other).scrim;
  assert.equal((await enter('400')).status, 403, 'the facility is private');
  assert.equal((await act('999', 'facility_challenge', { otherTeamId: 'DCP' })).status, 403, 'only teams can challenge');
  assert.equal((await act('400', 'facility_challenge', { otherTeamId: 'NYH' })).status, 400, 'not your own team');
  assert.equal((await act('400', 'facility_answer', { otherTeamId: 'DCP', accept: true })).status, 400, 'nothing to answer');
  const asked = await act('400', 'facility_challenge', { otherTeamId: 'DCP' });
  assert.equal(asked.status, 200);
  assert.match(asked.message, /nobody is at their facility/);
  assert.equal(await between('DCP', 'NYH'), 'asked_you');
  assert.equal(await between('NYH', 'DCP'), 'waiting');
  assert.equal((await act('400', 'facility_answer', { teamId: 'DCP', otherTeamId: 'NYH', accept: true })).status, 403, "a team can't answer for the other");
  assert.equal((await act('100', 'facility_answer', { otherTeamId: 'NYH', accept: false })).status, 200);
  assert.equal((await enter('400')).status, 403, 'a no changes nothing');
  assert.equal((await act('400', 'facility_challenge', { otherTeamId: 'DCP' })).status, 400, 'not again right after a no');
  clock += 5 * 60_000;
  await act('400', 'facility_challenge', { otherTeamId: 'DCP' });
  assert.match((await act('100', 'facility_answer', { otherTeamId: 'NYH', accept: true })).message, /Scrimmage on/);
  assert.equal(await between('DCP', 'NYH'), 'coming');
  assert.equal(await between('NYH', 'DCP'), 'go');
  assert.equal((await enter('400')).status, 200);
  assert.equal((await facility('400')).canJoin, true);
  assert.deepEqual((await beat(['400'])).roles['400'], { role: 'guest', team: 'NYH' });
  assert.equal((await enter('100', 'NYH')).status, 403, "the host doesn't get into the visitors' place");
  assert.equal((await enter('999')).status, 403, 'nor does anyone else');
  clock += 2 * 3600_000 + 1;
  assert.equal((await enter('400')).status, 403);
  // a challenge runs out, and two that cross become a scrimmage
  await act('400', 'facility_challenge', { otherTeamId: 'DCP' });
  clock += 16 * 60_000;
  assert.equal(await between('DCP', 'NYH'), null);
  await act('400', 'facility_challenge', { otherTeamId: 'DCP' });
  assert.match((await act('100', 'facility_challenge', { otherTeamId: 'NYH' })).message, /Scrimmage on/);
});

test('a facility hears its guest list', async () => {
  await post('/v1/hub/action', { user: '100', action: 'facility_invite', guestId: '999', name: 'Newbie' });
  const { guests } = await beat(['100']);
  assert.deepEqual(guests.find((g) => g.id === '999'), { id: '999', name: 'Newbie', minutes: 720 });
});
