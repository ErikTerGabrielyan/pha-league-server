// /signups add: staff sign up a player whose Roblox account can't link Discord.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createDraft } from '../src/draft.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { handleSignups } from '../src/bot/signup-commands.js';
import { commandDefinitions } from '../src/bot/commands.js';
import { config } from '../src/config.js';

const KID = '7001', OWNER = '7002';
let db, league, signups, settings, hub, draft;
beforeEach(async () => {
  db = await freshDb();
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  await db('teams').insert({ slug: 'tor', code: 'TOR', name: 'Toronto Test', abbreviation: 'TOR', active: true, owner_roblox_id: OWNER });
  league = createLeague(db, { resolveNames: null });
  const linking = createLinking(db), office = createOffice(db, league, linking);
  settings = createSettings(db);
  signups = createSignups({ db, settings });
  hub = createHub({ db, league, office, linking, signups });
  draft = createDraft({ db, league, office, settings, signups });
});
afterEach(() => db.destroy());

const roblox = async (names) => new Map(names.map((n) => [n.toLowerCase(), { kid_one: { id: KID, name: 'Kid_One' }, nobody: null }[n.toLowerCase()]]));
async function run(sub, o = {}, { isStaff = true, resolveNames = roblox } = {}) {
  let said;
  const say = async (m) => (said = m.content);
  await handleSignups({
    user: { id: '7' }, member: { permissions: { has: () => false }, roles: { cache: isStaff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => sub, getString: (k) => o[k] ?? null, getBoolean: (k) => o[k] ?? null }, reply: say, editReply: say, deferReply: async () => {},
  }, { signups, settings, league, db, resolveNames });
  return said;
}
const kid = { player: '@kid_one', position: 'Goalkeeper', backup: 'Defense', played_before: true };

test('staff add a player with no Discord, and that player is on every list and can be drafted', async () => {
  assert.match(await run('add', kid), /Kid\\_One.*signed up for Season 1[\s\S]*no Discord linked/);
  assert.match(await run('list'), /Kid\\_One · Goalkeeper \(backup: Defense\) · Veteran · no Discord linked/);
  const mine = (await hub.view(KID)).signup.mine;
  assert.deepEqual([mine.position, mine.backup, mine.experience], ['Goalkeeper', 'Defense', 'Veteran']);

  await settings.setDraftPool('signups');
  assert.deepEqual((await draft.view()).prospects.map((p) => p.name), ['Kid_One']);
  const r = await draft.pick({ user: OWNER, teamId: 'TOR', playerId: KID, name: 'Kid_One', overall: 1, round: 1, season: 31 });
  assert.equal(r.pick.playerId, KID);
});

test('signing them by username keeps their Roblox account, so the hub and arena know them', async () => {
  await run('add', kid);
  await league.sign({ player: 'kid_one', team: 'TOR', stars: 2, by: 'x' });
  assert.equal((await db('roster').first()).roblox_user_id, KID);
  assert.equal((await hub.view(KID)).me.teamId, 'TOR');
});

test('it works while signups are closed, never changes a signup, and the hub still asks everyone else to link', async () => {
  await signups.setOpen(false);
  await run('add', kid);
  assert.match(await run('add', { ...kid, position: 'Offense' }), /already signed up/);
  assert.equal((await signups.find(KID)).position, 'Goalkeeper');
  await signups.setOpen(true);
  await assert.rejects(hub.act({ user: '7009', action: 'signup', name: 'Other_One', position: 'Offense', experience: 'New', byStaff: true, staff: true }), { code: 'not_linked' });
});

test('wrong names, a quiet Roblox, alts and people who are not staff add nobody', async () => {
  assert.match(await run('add', { ...kid, player: 'nobody' }), /no Roblox account/);
  assert.match(await run('add', { ...kid, player: 'x y' }), /Type a Roblox username/);
  assert.match(await run('add', kid, { resolveNames: async () => new Map() }), /isn't answering/);
  assert.match(await run('add', kid, { isStaff: false }), /Only/);
  assert.match(await run('add', { ...kid, backup: 'Goalkeeper' }), /different from your position/);
  await db('account_links').insert({ roblox_user_id: KID, roblox_username: 'Kid_One', discord_user_id: '9', link_type: 'alt', linked_at: 1 });
  assert.match(await run('add', kid), /alt account/);
  assert.equal((await signups.rows()).length, 0);
});

test('Discord accepts the command', () => {
  const c = JSON.parse(JSON.stringify(commandDefinitions.find((x) => x.name === 'signups')));
  assert.deepEqual(c.options.find((o) => o.name === 'add').options.map((o) => o.name), ['player', 'position', 'backup', 'played_before']);
});
