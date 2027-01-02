import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PermissionFlagsBits as P } from 'discord.js';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { config } from '../src/config.js';
import { isStaff } from '../src/bot/office-bot.js';
import { checkSetup, healthStatus } from '../src/bot/check-setup.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
let db, league, office;
before(async () => {
  db = await freshDb();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, createLinking(db));
});
after(() => db.destroy());

test('only teams still playing this season are active, and each has its owner', async () => {
  const { teams } = await office.teamsWithRosters();
  assert.deepEqual(teams.map((t) => t.code).sort(), ['EDM', 'KYO', 'NOR', 'PHI', 'PHX', 'TOR']);
  for (const t of teams) assert.equal(t.ownerRobloxId, t.roster.find((p) => p.role === 'OWN').robloxUserId, t.code);
  assert.deepEqual(await office.teamsManagedBy({ robloxUserId: '26400141' }), ['TOR']);
  assert.ok(teams.every((t) => t.roster.every((p) => p.robloxUserId)));
});

test('the history keeps every team', async () => {
  const pub = await league.publicLeague();
  assert.equal(Object.keys(pub.teams).length, Object.keys(seed('league.json').teams).length);
  assert.equal(pub.seasons.length, 31);
});

test('a game in an old jersey is filed under that team without bringing it back or inventing one', async () => {
  const count = async () => (await db('teams')).length;
  const n = await count();
  const g = await league.ingestResult({ gameId: 'old-jersey-1', teams: ['Winnipeg Snowpiercers', 'Eastern Eagles'], score: { 'Winnipeg Snowpiercers': 1, 'Eastern Eagles': 2 }, awards: {},
    box: { 'Eastern Eagles': { players: ['GoatedErik', 'Tvnnerr'].map((name) => ({ name, min: 1, pts: 1, ast: 0, sm: 1, sa: 1, tka: 0, int: 0, to: 0, sv: 0, ga: 0 })) } } }, { season: 0 });
  assert.deepEqual([g.away, g.home], ['WPG', 'EAS']); // not TOR, though the players are Toronto's
  assert.equal(await count(), n);
  assert.equal((await league.listTeams()).length, 6);
});

test('/team add with just the code brings an old team back as it was', async () => {
  const t = await league.addTeam({ code: 'mtl' });
  assert.deepEqual([t.name, t.primary], ['Montreal Devils', '#AA0000']);
  await assert.rejects(league.addTeam({ code: 'ZZZ' }), /Give the team a name/);
  await league.removeTeam({ team: 'MTL' });
});

test('a linked player on a roster is matched to their team; anyone else is a free agent', async () => {
  assert.equal((await league.teamOf({ robloxUserId: '26400141', robloxUsername: 'GoatedErik' })).code, 'TOR');
  assert.equal(await league.teamOf({ robloxUserId: '1', robloxUsername: 'nobody' }), null);
});

test('/check-setup lists what is missing', async () => {
  const cfg = { setNickname: false, linkedRoleName: '', freeAgentRoleName: '', signedRoleName: '', transactionRoleNames: ['Board of Directors'], transactionsChannelId: 'tx', scheduleChannelId: '', logChannelId: '', resultsChannelIds: ['res'], databaseUrl: '', sqliteFile: '/data/fbl.sqlite' };
  const role = (name, position) => ({ name, position });
  const teams = (await league.listTeams()).map((t, i) => role(t.name, i + 1));
  const guild = (top, roles, can) => ({
    members: { me: { permissions: { has: () => true }, roles: { highest: { position: top } } } },
    roles: { cache: Object.assign([...roles], {}) },
    channels: {
      cache: ['looking-for-team', 'looking-for-players', 'trade-block'].map((name) => ({ id: name, name, type: 0, permissionsFor: () => ({ has: () => true }) })),
      fetch: async (id) => ({ id, permissionsFor: () => ({ has: (b) => can.includes(b) }) }),
    },
  });
  const all = [P.ViewChannel, P.SendMessages, P.EmbedLinks, P.ReadMessageHistory];
  const env = { RAILWAY_ENVIRONMENT_ID: 'x', RAILWAY_VOLUME_MOUNT_PATH: '/data' };
  const good = await checkSetup(guild(50, [...teams, role('Board of Directors', 60)], all), { league, cfg, env });
  assert.deepEqual(good.filter((x) => !x.ok), []);
  const bad = (await checkSetup(guild(3, teams.slice(1), [P.ViewChannel]), { league, cfg, env: { RAILWAY_ENVIRONMENT_ID: 'x' } })).filter((x) => !x.ok).map((x) => x.text).join('\n');
  for (const re of [/don't exist: Edmonton Elders/, /Move my role above/, /No staff role/, /tx>: I need Send Messages, Embed Links/, /res>: I need Read Message History/, /NOT on a volume/]) assert.match(bad, re);
});

test("the test season's imported games count once in standings and totals", async () => {
  const fresh = await freshDb();
  await importLeague(fresh, seed('league.json'), { live: seed('live.json'), log() {} });
  const pub = await createLeague(fresh, { resolveNames: null }).publicLeague();
  const table = (d) => Object.fromEntries(d.seasons.find((s) => s.n === 0).standings.map((r) => [r.team, [r.w, r.l, r.otl, r.pf, r.pa]]));
  assert.deepEqual(table(pub), table(seed('league.json')));
  const pts = (d) => d.players.find((p) => p.name === 'GoatedErik').f.find((r) => r.s === 0).pts;
  assert.equal(pts(pub), pts(seed('league.json')));
  const saves = (d) => d.players.flatMap((p) => (p.gk ?? []).filter((r) => r.s === 0).map((r) => `${p.name} ${r.t} ${r.sv}-${r.ga}`)).sort();
  assert.deepEqual(saves(pub), saves(seed('league.json')));
  await fresh.destroy();
});

test('STAFF_RUN_LEAGUE shows league commands to staff, and only changes them when it is on', async () => {
  const perms = (flag) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    "const m = await import('./src/bot/commands.js'); console.log(JSON.stringify(Object.fromEntries(m.commandDefinitions.map((c) => [c.name, c.default_member_permissions]))))"],
  { cwd: new URL('..', import.meta.url), env: { ...process.env, STAFF_RUN_LEAGUE: flag }, encoding: 'utf8' }).trim().split('\n').pop());
  const off = perms(''), on = perms('true');
  assert.deepEqual([off.team, off['team-owner'], off['new-season'], off['import-results']], [P.Administrator, P.Administrator, P.Administrator, P.ManageGuild].map(String));
  const changed = Object.keys(on).filter((k) => on[k] !== off[k]).sort();
  assert.deepEqual(changed, ['delete-season', 'import-results', 'new-season', 'owner-reveal', 'team', 'team-owner', 'welcome']);
  for (const k of changed) assert.equal(on[k], String(P.ManageRoles));
  const who = (admin, ...roles) => ({ member: { permissions: { has: () => admin }, roles: { cache: roles.map((name) => ({ name })) } } });
  const staff = config.transactionRoleNames[0];
  assert.deepEqual([isStaff(who(false, staff)), isStaff(who(false, 'Flickballers')), isStaff(who(true))], [true, false, true]);
});

test('the website feeds give draft picks and transactions a time and a note', async () => {
  const fresh = await freshDb();
  await importLeague(fresh, seed('league.json'), { live: seed('live.json'), log() {} });
  const l = createLeague(fresh, { resolveNames: null });
  const t0 = Date.now();
  await l.sign({ player: 'RookieOne', robloxUserId: '987654', team: 'TOR', by: 'test', draft: { overall: 9, round: 2 } });
  const pub = await l.publicLeague();
  const pick = pub.draft[0].find((p) => p.player === 'RookieOne');
  assert.equal(pick.stars, null);
  assert.ok(pick.at >= t0);
  const live = await l.publicLive();
  for (const t of [pub.transactions.at(-1), live.transactions[0]]) {
    assert.deepEqual([t.type, t.player], ['DRAFT', 'RookieOne']);
    assert.match(t.note, /^Round 2, pick 9/);
    assert.ok(t.at >= t0);
    assert.equal('made_by' in t, false);
  }
  await fresh.destroy();
});

test('/health says where the database is and whether the bot is up', () => {
  const cfg = { leagueShort: 'FBL', databaseUrl: '', sqliteFile: '/data/fbl.sqlite', discordToken: 'x', discordGuildId: '1' };
  const env = { RAILWAY_ENVIRONMENT_ID: 'e', RAILWAY_VOLUME_MOUNT_PATH: '/data' };
  const client = { isReady: () => true, guilds: { cache: new Map([['1', {}]]) }, options: { intents: { has: () => false } } };
  const health = (...a) => (({ memoryMb, ...rest }) => rest)(healthStatus(...a)); // the host's memory limit differs by machine
  assert.deepEqual(health(client, { cfg, env }), { league: 'FBL', storage: 'volume', bot: 'online', inLeagueDiscord: true, readsResultPosts: false });
  assert.deepEqual(health(null, { cfg, env: { RAILWAY_ENVIRONMENT_ID: 'e' } }), { league: 'FBL', storage: 'temporary', bot: 'offline' });
  assert.equal(healthStatus(null, { cfg: { ...cfg, discordToken: '' }, env: {} }).bot, 'off');
});
