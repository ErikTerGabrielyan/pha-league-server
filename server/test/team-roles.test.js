// Team roles follow the league, and a signed player's other offers are off however they were signed.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { handleTeamOwner } from '../src/bot/office-bot.js';
import { handleNewSeason } from '../src/bot/season-commands.js';
import { syncTeamRoles } from '../src/bot/team-roles.js';

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 2, starCap: 30 },
  teams: { TOR: { name: 'Toronto Wizards' }, KYO: { name: 'Kyoto Kitsune' } },
  seasons: [{ n: 2, name: 'Season 2' }],
  rosters: { 2: {} },
};
const D = (rid) => `1000000000000${rid}`;
const ROLES = ['Toronto Wizards', 'Kyoto Kitsune', 'Flickballers'];
let db, league, linking, office, guild, has, stuck;

before(async () => {
  db = await freshDb();
  await importLeague(db, seed, { log() {} });
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  for (const [rid, name] of [['100', 'Ann'], ['200', 'Bob'], ['300', 'Cyd']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: D(rid), discordUsername: name.toLowerCase(), code });
  }
});
beforeEach(async () => {
  for (const t of ['offers', 'roster', 'transactions']) await db(t).del();
  await db('teams').update({ owner_roblox_id: null });
  has = { 100: new Set(['Flickballers']), 200: new Set(['Flickballers']), 300: new Set(['Flickballers']) };
  stuck = false;
  const cache = ROLES.map((name) => ({ id: name, name }));
  guild = {
    roles: { cache },
    members: {
      fetch: async ({ user }) => {
        const mine = has[user.slice(-3)];
        const change = (op) => async (role) => { if (stuck) throw new Error('Missing Permissions'); mine[op](role.id); };
        return { roles: { cache: mine, add: change('add'), remove: change('delete') } };
      },
    },
  };
});
after(() => db.destroy());

const sync = (rid) => syncTeamRoles(guild, { league, linking }, { robloxUserId: rid });
const sign = (player, robloxUserId, team) => league.sign({ player, robloxUserId, team, stars: 2, by: 'test' });
const teams = (rid) => [...has[rid]].filter((r) => r !== 'Flickballers').sort();
const pending = async () => (await db('offers').where({ status: 'pending' })).map((o) => o.from_team);

test('the new team\'s role goes on, and any old one comes off', async () => {
  has[100].add('Kyoto Kitsune'); // left over from a season nobody cleaned up after
  await sign('Ann', '100', 'TOR');
  assert.equal((await sync('100')).changed, 2);
  assert.deepEqual(teams('100'), ['Toronto Wizards']);
  assert.ok(has[100].has('Flickballers'), 'other roles are left alone');
  assert.equal((await sync('100')).changed, 0);
  await league.release({ player: 'Ann', team: 'TOR', by: 'test' });
  await sync('100');
  assert.deepEqual(teams('100'), []);
});

test('an owner has the role without a roster spot, and staff hear when a role is out of reach', async () => {
  await office.setOwner({ team: 'KYO', robloxUserId: '100' });
  await sync('100');
  assert.deepEqual(teams('100'), ['Kyoto Kitsune']);
  stuck = true;
  await sign('Bob', '200', 'TOR');
  assert.match((await sync('200')).notes.join(), /move the bot's role above it/);
  assert.equal((await sync('999')).linked, false);
});

test('/team-owner moves the role from the old owner to the new one', async () => {
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await sync('100');
  let said;
  const i = (rid) => ({
    guild, user: { id: '1' }, reply: async (m) => (said = m.content), member: { permissions: { has: () => true } }, memberPermissions: { has: () => true },
    options: { getString: (n) => ({ team: 'TOR', roblox_id: rid })[n] ?? null, getUser: () => null, getMember: () => null },
  });
  await handleTeamOwner(i('200'), { office, league, linking });
  assert.match(said, /owner is now/);
  assert.deepEqual([teams('100'), teams('200')], [[], ['Toronto Wizards']]);
  await sign('Bob', '200', 'TOR');
  await handleTeamOwner(i('300'), { office, league, linking });
  assert.deepEqual([teams('200'), teams('300')], [['Toronto Wizards'], ['Toronto Wizards']], 'a player keeps it');
});

test('a draft pick or a staff signing ends every other offer', async () => {
  for (const how of [{ draft: { round: 1, overall: 1 } }, {}]) {
    await db('roster').del();
    for (const team of ['TOR', 'KYO']) await office.offerSign({ team, robloxUserId: '300', stars: 2, actor: { staff: true } });
    assert.deepEqual((await pending()).sort(), ['KYO', 'TOR']);
    await league.sign({ player: 'Cyd', robloxUserId: '300', team: 'TOR', stars: 2, by: 'test', ...how });
    assert.deepEqual(await pending(), []);
  }
});

test('a spot saved without a Roblox ID or under an old name still counts', async () => {
  await sign('Bob', null, 'TOR');
  assert.ok(!(await office.freeAgents()).some((p) => JSON.stringify(p).includes('"200"')));
  await assert.rejects(office.offerSign({ team: 'KYO', robloxUserId: '200', stars: 2, actor: { staff: true } }), { code: 'on_team' });
  await sign('OldCy', '300', 'TOR');
  await assert.rejects(sign('Cyd', '300', 'KYO'), { code: 'on_team' });
});

test('/new-season takes the old team roles away, and leaves a kept owner theirs', async () => {
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await sign('Bob', '200', 'TOR');
  await sign('Nolink', '555', 'KYO');
  await sync('100'); await sync('200');
  const run = async (options) => {
    let more;
    const get = (k) => options[k] ?? null;
    await handleNewSeason({ guild, options: { getString: get, getInteger: get, getNumber: get, getBoolean: get }, reply: async () => {}, followUp: async (m) => (more = m.content) }, { league, linking });
    return more;
  };
  const text = await run({ name: 'Season 3' });
  assert.match(text, /\*\*1\*\* person/);
  assert.match(text, /haven't linked Discord.*Nolink/);
  assert.deepEqual([teams('100'), teams('200')], [['Toronto Wizards'], []]);
  await run({ name: 'Season 4', clear_owners: true });
  assert.deepEqual(teams('100'), []);
});
