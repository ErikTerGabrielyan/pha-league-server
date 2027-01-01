// The board's star vote: who may vote, what stays hidden, and how the average becomes the season's rating.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { createStarVotes } from '../src/star-votes.js';
import { createStats } from '../src/stats.js';
import { handleStarVotes, mayRate } from '../src/bot/star-commands.js';
import { config } from '../src/config.js';

const code = (c) => (e) => e.code === c;
const saved = {};
let db, league, hub, stars, board, clock, asked;

before(() => { for (const k of ['transactionRoleNames', 'discordGuildId']) saved[k] = config[k]; Object.assign(config, { transactionRoleNames: ['League Administrators', 'Board of Directors'], discordGuildId: 'g' }); });
after(async () => { Object.assign(config, saved); await db?.destroy(); });
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = Date.parse('2027-01-02T17:00:00Z'); asked = 0;
  const now = () => clock;
  await db('seasons').insert([{ number: 0, name: 'Test Season 0', is_current: true, is_test: true, team_star_cap: 25 }, { number: 30, name: 'Season 30', is_current: false, is_test: false, team_star_cap: 25 }]);
  await db('teams').insert({ code: 'AAA', slug: 'aaa', name: 'Alpha Aces', abbreviation: 'AAA', active: true });
  league = createLeague(db, { now, resolveNames: null });
  const linking = createLinking(db, { now }), settings = createSettings(db);
  const signups = createSignups({ db, settings, now });
  const stats = createStats({ league, now });
  stars = createStarVotes({ db, league, linking, signups, settings, stats, now, waitMs: 50 });
  hub = createHub({ db, league, office: createOffice(db, league, linking, { now }), linking, signups, stats, stars });
  board = new Set(['d1', 'd2', 'd3']);
  stars.connect(async (id) => { asked++; return board.has(id); });
  await settings.set('signups', { season: 'Season 1', open: true });
  for (let i = 1; i <= 6; i++) await db('account_links').insert({ roblox_user_id: String(i), roblox_username: `player_${i}`, discord_user_id: `d${i}`, link_type: 'main', linked_at: 1 });
  for (const i of [3, 4, 5]) await hub.act({ user: String(i), action: 'signup', name: `player_${i}`, position: 'Fielder', experience: 'New' });
  // Player 4 was 3 stars in Season 30, and 1 star in the test season.
  for (const [season, s] of [[30, 3], [0, 1]]) await db('roster').insert({ season, team: 'AAA', player_name: 'player_4', player_key: 'player_4', roblox_user_id: '4', role: 'P', stars: s, joined_at: 1, left_at: 2 });
});

const rate = (user, playerId, n) => hub.act({ user, action: 'rate', playerId, stars: n });
const page = async (user) => (await hub.view(user)).ratings;
const row = async (user, id) => (await page(user)).players.find((p) => p.id === id);

test('only the board sees the page or votes, and never for themselves', async () => {
  assert.equal(await page('4'), null);
  assert.equal(await page('99'), null);
  await assert.rejects(rate('4', '5', 3), code('forbidden'));
  await assert.rejects(rate('99', '5', 3), code('not_linked'));
  await assert.rejects(hub.act({ user: '4', staff: true, action: 'rate', playerId: '5', stars: 3 }), code('forbidden')); // the hub's word isn't enough
  assert.equal((await page('1')).players.length, 3);
  for (const n of [5.5, -1, 2.25, '3', null, undefined]) await assert.rejects(rate('1', '4', n), code('bad_stars'), String(n));
  await assert.rejects(rate('3', '3', 5), /can't rate yourself/);
  assert.equal((await row('3', '3')).self, true);
  await assert.rejects(rate('1', '6', 3), code('no_player'));
  stars.connect(null);
  assert.equal(await page('1'), null, 'no bot, no voting');
});

test('Discord is asked once a minute at most, and a slow or broken Discord is a no', async () => {
  const before = asked;
  await page('1'); await page('1'); await page('1');
  assert.equal(asked, before + 1);
  board.delete('d1');
  clock += 61_000;
  assert.equal(await page('1'), null, 'losing the role counts');
  stars.connect(() => new Promise(() => {}));
  assert.equal(await page('2'), null);
  stars.connect(async () => { throw new Error('down'); });
  assert.equal(await page('2'), null);
});

test('an average only shows after your own vote, and nobody else sees any of it', async () => {
  await rate('1', '4', 4);
  let r = await row('2', '4');
  assert.deepEqual([r.votes, r.mine, r.average, r.last], [1, null, null, 3]);
  await rate('2', '4', 2.5); await rate('2', '4', 3);
  r = await row('2', '4');
  assert.deepEqual([r.votes, r.mine, r.average], [2, 3, 3.5]);
  assert.equal((await page('2')).voters, 2);
  const v = await hub.view('4');
  assert.deepEqual(v.me.rating, { stars: 3, season: 'Season 30', final: false });
  assert.equal((await hub.view('5')).me.rating, null);
  assert.equal(v.signup.rated, false);
  assert.ok(v.signup.players.every((p) => p.stars === null));
});

test('closing turns averages into ratings, which Season 1 starts with, and /rate still wins later', async () => {
  await assert.rejects(stars.close(), /Nobody has been rated/);
  await rate('1', '4', 4); await rate('2', '4', 4.5); await rate('3', '4', 4); // 4.17
  await rate('1', '5', 0); await rate('2', '5', 0);
  const r = await stars.close();
  assert.deepEqual(r.players.map((p) => [p.name, p.stars, p.exact, p.votes]), [['player_4', 4, 4.17, 3], ['player_5', 0, 0, 2]]);
  assert.deepEqual([r.applied, r.unrated], [0, ['player_3']]);
  await assert.rejects(rate('1', '4', 5), /has closed/);
  assert.equal(await league.lastStars(0, 'player_4'), 1, 'the test season is left alone');
  let v = await hub.view('5');
  assert.deepEqual(v.me.rating, { stars: 0, season: 'Season 1', final: true });
  assert.equal(v.signup.rated, true);
  assert.deepEqual(Object.fromEntries(v.signup.players.map((p) => [p.id, p.stars])), { 3: null, 4: 4, 5: 0 });

  const s = await league.startSeason({ name: 'season 1' });
  assert.equal(s.rated, 2);
  assert.equal(await league.lastStars(s.number, 'player_4'), 4);
  const signed = await league.sign({ player: 'player_5', robloxUserId: '5', team: 'AAA', by: 'x' });
  assert.equal(signed.stars, 0);
  await league.ratePlayer({ player: 'player_4', stars: 4.5, by: 'x' });
  v = await hub.view('4');
  assert.equal(v.me.rating.stars, 4.5);
  assert.equal(v.signup.players.find((p) => p.id === '4').stars, 4.5);
  await assert.rejects(league.startSeason({ name: 'Season 1', number: s.number }), { code: 'season_exists' });
  assert.equal(await league.lastStars(s.number, 'player_4'), 4.5, 'trying to start it again undoes nothing');

  // Voting again during the season goes straight in, contracts included.
  await stars.reopen();
  await rate('1', '5', 3); await rate('2', '5', 3);
  assert.equal((await stars.close()).applied, 2);
  assert.equal((await league.teamSummary('AAA')).used, 3);
});

test('a test season with the same name takes no ratings', async () => {
  await rate('1', '4', 4);
  await stars.close();
  assert.equal((await league.startSeason({ name: 'Season 1', number: 1, test: true })).rated, 0);
});

// ---------------------------------------------------------------- Discord
const role = (name, position, more = {}) => ({ id: name, name, position, managed: false, ...more });
const ROLES = [role('@everyone', 0, { id: 'g' }), role('Registered', 2), role('Board of Directors', 10), role('League Administrators', 12), role('Co-Commissioner', 11), role('Alpha Aces', 20), role('Some Bot', 30, { managed: true }), role('Coach', 5)];
function client(roleNames, { admin = false, missing = false } = {}) {
  const cache = new Map(ROLES.map((r) => [r.id, r]));
  const mine = ROLES.filter((r) => roleNames.includes(r.name));
  const guild = { id: 'g', ownerId: 'owner', roles: { cache }, members: { fetch: async () => { if (missing) throw Object.assign(new Error('x'), { code: 10007 }); return { id: 'm', permissions: { has: (b) => admin && b === PermissionFlagsBits.Administrator }, roles: { cache: mine } }; } } };
  return { guild, guilds: { cache: new Map([['g', guild]]) } };
}
test('board and up: the role, any above it, and admins, but not bots or team roles placed high', async () => {
  const may = (roles, o) => mayRate(client(roles, o), league, 'm');
  for (const r of ['Board of Directors', 'Co-Commissioner', 'League Administrators']) assert.equal(await may([r]), true, r);
  for (const r of ['Coach', 'Registered', 'Alpha Aces', 'Some Bot']) assert.equal(await may([r]), false, r);
  assert.equal(await may([], { admin: true }), true);
  assert.equal(await may(['Board of Directors'], { missing: true }), false);
});

test('/star-votes', async () => {
  const run = async (sub, staff = true) => {
    let said;
    const show = async (m) => { said = m; };
    await handleStarVotes({ guild: client([]).guild, member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: 'Board of Directors' }] : [] } }, options: { getSubcommand: () => sub }, deferReply: async () => {}, reply: show, editReply: show }, { stars, league });
    return said.content;
  };
  assert.match(await run('status', false), /^Only /);
  await rate('1', '4', 4); await rate('2', '4', 4.5);
  const s = await run('status');
  assert.match(s, /Who votes:\*\* League Administrators, Co-Commissioner, Board of Directors, and server admins/);
  assert.match(s, /2 people voted, and 1 of 3 players/);
  assert.doesNotMatch(s, /4\.25/);
  const c = await run('close');
  assert.match(c, /player\\_4 4\.5★ \(average 4\.25, 2 votes\)/);
  assert.match(c, /Not rated by anyone: player\\_/);
  assert.match(await run('reopen'), /open again/);
  assert.match(await run('reopen'), /is open/);
});
