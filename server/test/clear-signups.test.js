// /signups clear and undo-clear: staff empty the signup list, and can put it back.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { handleSignups, handleSignupsButton } from '../src/bot/signup-commands.js';
import { commandDefinitions } from '../src/bot/commands.js';
import { config } from '../src/config.js';

let db, league, signups, settings;
const put = (n, over = {}) => signups.add({ user: `70${n}`, name: `Player_${n}`, position: 'Fielder', backup: 'Goalkeeper', experience: 'New', oldNames: [`Old_${n}`], ...over });
const apply = (n) => signups.apply({ user: `70${n}`, name: `Player_${n}`, picks: ['AAA', 'BBB', 'CCC'], owned: 'No', why: 'I care' });
beforeEach(async () => {
  db = await freshDb();
  for (const c of ['AAA', 'BBB', 'CCC']) await db('teams').insert({ slug: c.toLowerCase(), code: c, name: `Team ${c}`, abbreviation: c, active: true });
  league = createLeague(db, { resolveNames: null });
  settings = createSettings(db);
  signups = createSignups({ db, settings });
  for (const n of [1, 2, 3]) await db('account_links').insert({ roblox_user_id: `70${n}`, roblox_username: `Player_${n}`, discord_user_id: `d${n}`, discord_username: `d${n}`, link_type: 'main', linked_at: 1 });
  await signups.setOpen(true);
  for (const n of [1, 2, 3]) await put(n);
  await apply(1);
});
afterEach(() => db.destroy());

const member = (staff) => ({ permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } });
async function run(sub, { staff = true } = {}) {
  let said;
  await handleSignups({ user: { id: '7' }, member: member(staff), options: { getSubcommand: () => sub, getString: () => null, getBoolean: () => null }, reply: async (m) => (said = m) }, { signups, settings, league, db });
  return said;
}
async function press(customId, { staff = true } = {}) {
  let said;
  const say = async (m) => (said = m);
  await handleSignupsButton({ customId, user: { id: '7' }, member: member(staff), reply: say, update: say, editReply: say, deferUpdate: async () => {} }, { signups, settings, league });
  return said;
}
const buttons = (m) => m.components.flatMap((r) => r.components.map((b) => b.data));
const id = (m, label) => buttons(m).find((b) => b.label === label).custom_id;
const left = async () => [(await signups.rows()).length, (await signups.applications()).length];
const everything = async () => [await db('signups').orderBy('roblox_user_id'), await db('owner_applications')];

test('clear shows what it covers, and nothing goes until a button is pressed', async () => {
  const m = await run('clear');
  assert.match(m.content, /Season 1.*3 signups and 1 owner application\./);
  assert.match(m.content, /Signups are open/);
  assert.deepEqual(buttons(m).map((b) => b.label), ['Clear signups only', 'Clear signups and applications', 'Cancel']);
  assert.ok(buttons(m).every((b) => b.custom_id.length <= 100));
  assert.match((await press('signups:cancel')).content, /Nothing was cleared/);
  assert.deepEqual(await left(), [3, 1]);
});

test('signups and applications go together, and undo puts every detail back', async () => {
  const before = await everything();
  const said = await press(id(await run('clear'), 'Clear signups and applications'));
  assert.match(said.content, /Cleared 3 signups and 1 owner application for \*\*Season 1\*\*/);
  assert.deepEqual(said.components, []);
  assert.deepEqual(await left(), [0, 0]);
  assert.match((await run('clear')).content, /nothing to clear/);
  assert.match((await run('undo-clear')).content, /Put back 3 signups and 1 owner application/);
  assert.deepEqual(await everything(), before);
  assert.match((await run('undo-clear')).content, /no cleared list/);
});

test('signups only keeps the applications, which can then be cleared on their own', async () => {
  await press(id(await run('clear'), 'Clear signups only'));
  assert.deepEqual(await left(), [0, 1]);
  const m = await run('clear');
  assert.deepEqual(buttons(m).map((b) => b.label), ['Clear applications', 'Cancel']);
  await press(id(m, 'Clear applications'));
  assert.deepEqual(await left(), [0, 0]);
  await run('undo-clear');
  assert.deepEqual(await left(), [0, 1], 'the last one comes back first');
  await run('undo-clear');
  assert.deepEqual(await left(), [3, 1]);
});

test('only the current list is cleared, and star votes, positions and links stay', async () => {
  await signups.setOpen(true, 'Season 2');
  await put(2);
  await db('star_votes').insert({ round: 'Season 2', roblox_user_id: '702', discord_user_id: 'd1', stars: 3, updated_at: 1 });
  const m = await run('clear');
  assert.match(m.content, /Season 2.*1 signup\./);
  await press(id(m, 'Clear signups'));
  assert.equal((await signups.rows('Season 1')).length, 3);
  assert.equal((await signups.rows('Season 2')).length, 0);
  assert.equal((await db('star_votes')).length, 1);
  assert.equal((await db('player_positions')).length, 3);
  assert.equal((await db('account_links')).length, 3);
});

test('an old button clears nothing if the list or the season changed', async () => {
  const old = id(await run('clear'), 'Clear signups and applications');
  await signups.remove('703');
  const m = await press(old);
  assert.match(m.content, /has changed[\s\S]*2 signups and 1 owner application/);
  assert.deepEqual(await left(), [2, 1]);
  const fresh = id(m, 'Clear signups and applications');
  await signups.setOpen(true, 'Season 2');
  await press(fresh);
  assert.equal((await signups.rows('Season 1')).length, 2);
  await signups.setOpen(true, 'Season 1');
  await press(fresh);
  assert.match((await press(fresh)).content, /has changed[\s\S]*nothing to clear/, 'a second press');
  await run('undo-clear');
  assert.deepEqual(await left(), [2, 1]);
});

test('undo keeps a newer signup, and works after the next season has opened', async () => {
  await press(id(await run('clear'), 'Clear signups and applications'));
  await put(1, { position: 'Goalkeeper', backup: undefined });
  await signups.setOpen(true, 'Season 2');
  assert.match((await run('undo-clear')).content, /Put back 2 signups and 1 owner application for \*\*Season 1\*\*\. 1 had already been sent in again/);
  const rows = await signups.rows('Season 1');
  assert.equal(rows.length, 3);
  assert.equal(rows.find((r) => r.roblox_user_id === '701').position, 'Goalkeeper');
});

test('with the draft pool set to signups, staff hear that nobody can be drafted', async () => {
  await run('close');
  const m = await run('clear');
  assert.doesNotMatch(m.content, /Signups are open/);
  assert.match((await press(id(m, 'Clear signups only'))).content, /nobody can be until people sign up again/);
});

test('with free agency open, staff hear what clearing does to waivers', async () => {
  assert.doesNotMatch((await run('clear')).content, /waivers/);
  await settings.set(`free_agency:${(await league.currentSeason()).number}`, { at: 1 });
  assert.match((await run('clear')).content, /off waivers/);
});

test('only staff can clear or undo', async () => {
  const button = id(await run('clear'), 'Clear signups and applications');
  assert.match((await run('clear', { staff: false })).content, /Only .* can use/);
  assert.match((await press(button, { staff: false })).content, /Only .* can use/);
  assert.deepEqual(await left(), [3, 1]);
  const subs = commandDefinitions.find((c) => (c.name ?? c.toJSON().name) === 'signups');
  const names = (subs.toJSON ? subs.toJSON() : subs).options.map((o) => o.name);
  assert.ok(names.includes('clear') && names.includes('undo-clear'));
});
