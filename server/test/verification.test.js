// Our own verification: /link gives the verified role and nickname once staff turn it on, and never takes the role away.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, Collection, PermissionFlagsBits as P, PermissionsBitField } from 'discord.js';
import { freshDb } from './helpers.js';
import { config } from '../src/config.js';
import { createLinking } from '../src/linking.js';
import { createSettings } from '../src/settings.js';
import { handleLinkButton } from '../src/bot/index.js';
import { handleMyRoles, handleVerification } from '../src/bot/verification.js';
import { commandDefinitions } from '../src/bot/commands.js';

const ME = '900000000000000001', OLD = '900000000000000002', GONE = '900000000000000003';
Object.assign(config, { setNickname: false, linkedRoleName: '', freeAgentRoleName: '' }); // as on the FBL server
const realFetch = globalThis.fetch;
const quiet = { log() {}, warn() {} };
let db, linking, settings, guild, people, channelOpen;

const role = (id, name, position, perms = []) => ({ id, name, position, managed: false, permissions: new PermissionsBitField(perms) });
function person(id, roles = []) {
  const mine = new Set(roles);
  const m = { id, nickname: null, permissions: new PermissionsBitField(), roles: { highest: { position: 1 }, cache: { has: (r) => mine.has(r), some: () => false }, add: async (r) => void mine.add(r.id), remove: async (r) => void mine.delete(r.id) } };
  m.setNickname = async (n) => void (m.nickname = n);
  m.has = () => [...mine].sort();
  return (people[id] = m);
}
beforeEach(async () => {
  globalThis.fetch = async () => new Response('{"data":[]}', { status: 200 });
  db = await freshDb();
  linking = createLinking(db);
  settings = createSettings(db);
  people = {};
  channelOpen = true;
  const roles = new Collection([role('g', '@everyone', 0), role('v', 'Flickballers', 2), role('u', 'Unverified', 1), role('mod', 'Moderator', 3, [P.BanMembers]), role('board', 'Board', 3), role('top', 'Legends', 20)].map((r) => [r.id, r]));
  roles.everyone = roles.get('g');
  const channel = { id: 'c', name: 'bot-commands', type: ChannelType.GuildText, permissionsFor: () => ({ has: () => channelOpen }) };
  guild = {
    id: 'g', ownerId: 'owner', roles: { cache: roles, everyone: roles.get('g') }, channels: { cache: new Collection([['c', channel]]) },
    members: {
      me: { roles: { highest: { position: 10 } }, permissions: new PermissionsBitField([P.ManageRoles, P.ManageNicknames]) },
      fetch: async ({ user }) => people[user] ?? Promise.reject(Object.assign(new Error('Unknown Member'), { code: 10007 })),
    },
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  return db.destroy();
});

const code = async (rid, name) => (await linking.issueCode({ robloxUserId: rid, robloxUsername: name })).code;
function act(id, extra = {}) {
  const said = [];
  const say = async (m) => void said.push(typeof m === 'string' ? m : m.content ?? m.embeds[0].data.description);
  return { said, guild, member: people[id], user: { id, username: 'x' }, client: {}, deferReply: async () => {}, deferUpdate: async () => {}, reply: say, editReply: say, ...extra };
}
const link = async (id, rid, name) => {
  const i = act(id, { customId: `link:yes:${await code(rid, name)}`, editReply: async (m) => void (i.embed = m.embeds[0].data) });
  await handleLinkButton(i, linking, null, quiet, settings);
  return i;
};
async function staff(sub, opts = {}, admin = true) {
  const i = act('1', { member: { permissions: new PermissionsBitField(admin ? [P.Administrator] : []), roles: { cache: new Collection() } } });
  i.options = { getSubcommand: () => sub, getRole: (n) => guild.roles.cache.get(opts[n]) ?? null, getBoolean: (n) => opts[n] ?? null };
  await handleVerification(i, { settings, db, logger: quiet });
  return i.said.at(-1);
}

test('off at first: linking gives no role and no nickname', async () => {
  const me = person(ME, ['u']);
  await link(ME, '111', 'FlickKing');
  assert.deepEqual(me.has(), ['u']);
  assert.match(await staff('status'), /^\*\*Off/);
  assert.match(await staff('catch-up'), /Turn it on first/);
});

test('on: linking gives the role, takes the unverified one off and sets the name; an alt keeps the main name', async () => {
  assert.match(await staff('on', { role: 'v', remove: 'u' }), /^\*\*On/);
  const me = person(ME, ['u']);
  await link(ME, '111', 'FlickKing');
  assert.deepEqual([me.has(), me.nickname], [['v'], 'FlickKing']);
  await link(ME, '222', 'FlickTwo');
  assert.equal(me.nickname, 'FlickKing');
  await staff('off');
  assert.deepEqual(me.has(), ['v'], 'turning it off takes nothing away');
});

test('nicknames can stay off, and a role the bot can\'t give is reported while the link still counts', async () => {
  await staff('on', { role: 'v', remove: 'u', nicknames: false });
  const me = person(ME, ['u']);
  me.roles.add = async () => { throw new Error('Missing Permissions'); };
  const i = await link(ME, '111', 'FlickKing');
  assert.match(i.embed.fields.at(-1).value, /Couldn't give the "Flickballers" role/);
  assert.deepEqual([me.has(), me.nickname], [['u'], null], 'nobody is left with neither role');
  assert.ok(await linking.getLinkByRoblox('111'));
});

test('staff only, and never a staff role, @everyone or one above the bot', async () => {
  assert.match(await staff('on', { role: 'v' }, false), /^Only/);
  for (const [r, why] of [['mod', /staff role/], ['board', /staff role/], ['g', /Everyone/], ['top', /drag my role/]]) assert.match(await staff('on', { role: r }), why);
  assert.equal((await settings.verification()).on, false);
});

test('catch-up gives the role to those who linked before, leaves names alone and skips who left', async () => {
  const me = person(ME), old = person(OLD, ['v']);
  await link(ME, '111', 'FlickKing');
  await link(OLD, '222', 'Oldie');
  people[GONE] = person(GONE);
  await link(GONE, '333', 'Gone');
  delete people[GONE];
  await staff('on', { role: 'v' });
  const said = await staff('catch-up');
  assert.match(said, /\*\*1\*\* updated, \*\*1\*\* already had it[\s\S]*1 linked but isn't/);
  assert.deepEqual([me.has(), old.has(), me.nickname], [['v'], ['v'], null]);
});

test('/myroles brings the role back after rejoining, and tells anyone else how to link', async () => {
  person(ME);
  await link(ME, '111', 'FlickKing');
  await staff('on', { role: 'v' });
  const back = person(ME);
  const i = act(ME);
  await handleMyRoles(i, { linking, league: null, settings, logger: quiet });
  assert.match(i.said[0], /FlickKing.*up to date/);
  assert.deepEqual([back.has(), back.nickname], [['v'], 'FlickKing']);
  person(OLD);
  const no = act(OLD);
  await handleMyRoles(no, { linking, league: null, settings, logger: quiet });
  assert.match(no.said[0], /haven't linked[\s\S]*<#c>/);
  assert.deepEqual(people[OLD].has(), []);
});

test('status warns when new members can\'t reach #bot-commands', async () => {
  channelOpen = false;
  assert.match(await staff('on', { role: 'v' }), /❌ New members can't use <#c>/);
});

test('both commands are registered', () => {
  for (const n of ['myroles', 'verification']) assert.ok(commandDefinitions.some((c) => c.name === n));
  assert.ok(commandDefinitions.length <= 100);
});
