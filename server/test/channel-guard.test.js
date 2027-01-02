// Command-only channels: what gets deleted, what never does, and /channel-lock.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, Collection, MessageType, PermissionFlagsBits as P } from 'discord.js';
import { createChannelGuard, handleChannelLock } from '../src/bot/channel-guard.js';
import { checkSetup } from '../src/bot/check-setup.js';
import { handleSchedule } from '../src/bot/office-bot.js';
import { config } from '../src/config.js';
import { createSettings } from '../src/settings.js';
import { freshDb } from './helpers.js';

const cfg = { ...config, lockPostChannels: true, transactionsChannelId: 'tx', scheduleChannelId: 'sched', resultsChannelIds: ['games'], linkChannelId: '', linkChannelName: 'bot-commands', staffChannelId: 'staff', logChannelId: 'log' };
let db, settings, guard, clock, notes, refused, botLacks, mods;
const chan = (id, name) => ({
  id, name, type: ChannelType.GuildText,
  permissionsFor: (who) => ({ has: (bit) => (who === 'me' ? !botLacks.includes(bit) : bit === P.ManageMessages && mods.includes(who.id)) }),
  send: async (m) => { const n = { ...m, in: name, up: true, delete: async () => void (n.up = false) }; notes.push(n); return n; },
});
const channels = new Collection([['tx', 'transactions'], ['sched', 'schedule'], ['games', 'league-games'], ['lft', '🔎│looking-for-team'], ['lfp', 'looking-for-players'], ['block', 'trade-block'], ['bots', 'bot-commands'], ['chat', 'general'], ['pics', 'graphics'], ['staff', 'staff'], ['log', 'log']].map(([id, name]) => [id, chan(id, name)]));
const guild = { id: 'g', channels: { cache: channels, fetch: async (id) => channels.get(id) }, members: { me: 'me', fetch: async () => null }, roles: { cache: new Collection() } };
const member = (id, role) => ({ id, permissions: { has: () => false }, roles: { cache: role ? [{ name: role }] : [] } });
function say(channelId, { user = 'fan', role, ...more } = {}) {
  const m = { guild, channelId, type: MessageType.Default, author: { id: user, bot: false }, member: member(user, role), deleted: false, delete: async () => { if (refused) throw Object.assign(new Error('Missing Permissions'), { code: 50013 }); m.deleted = true; }, ...more };
  return m;
}
const goes = async (m) => { const r = await guard.check(m); assert.equal(r, m.deleted); return r; };

before(async () => { db = await freshDb(); settings = createSettings(db); });
beforeEach(async () => {
  [clock, notes, refused, botLacks, mods] = [1e12, [], false, [], []];
  await db('bot_settings').del();
  guard = createChannelGuard({ settings, cfg, now: () => clock, wait: async () => {}, logger: { warn() {} } });
});
after(() => db.destroy());
const locked = async () => [...(await guard.list(guild)).keys()].sort();

test('channels the bot posts in are locked, and ones it is set to later', async () => {
  assert.deepEqual(await locked(), ['block', 'lfp', 'lft', 'sched', 'tx']);
  await settings.setChannel('recaps', 'pics');
  assert.ok((await locked()).includes('pics'));
  await settings.setChannel('restores', 'staff');
  await settings.setReminders({ on: false, channel: 'chat' });
  await settings.setChannel('picks', 'bots');
  await settings.setGameTimes({ channel: 'games' });
  assert.deepEqual(await locked(), ['block', 'lfp', 'lft', 'pics', 'sched', 'tx'], 'not staff, results, chat or command channels');
  const off = createChannelGuard({ settings, cfg: { ...cfg, lockPostChannels: false } });
  assert.equal((await off.list(guild)).size, 0, 'nothing for a league that has not asked for it');
});

test('only what a member typed is deleted', async () => {
  for (const id of ['tx', 'sched', 'lft', 'lfp', 'block']) assert.equal(await goes(say(id)), true, id);
  assert.equal(await goes(say('tx', { type: MessageType.Reply })), true);
  for (const id of ['chat', 'bots', 'games', 'a-thread']) assert.equal(await goes(say(id)), false, id);
  assert.equal(await goes(say('tx', { webhookId: '1' })), false, 'the game');
  assert.equal(await goes(say('tx', { author: { id: 'b', bot: true } })), false, 'any bot');
  for (const type of [MessageType.ThreadCreated, MessageType.ChatInputCommand, MessageType.ChannelPinnedMessage]) assert.equal(await goes(say('tx', { type })), false);
  assert.equal(await goes(say('tx', { guild: null })), false, 'a DM');
  assert.equal(await goes(say('tx', { role: config.transactionRoleNames[0] })), false, 'staff');
  mods = ['mod'];
  assert.equal(await goes(say('tx', { user: 'mod' })), false, 'a moderator');
  assert.equal(await goes(say('tx', { member: null })), false, 'when it is not clear who wrote it');
});

test('one short note per person, which goes away', async () => {
  for (let n = 0; n < 5; n++) await guard.check(say('lft'));
  assert.equal(notes.length, 1);
  assert.match(notes[0].content, /^<@fan> .*Use `\/lft`/);
  assert.deepEqual([notes[0].up, notes[0].allowedMentions], [false, { users: ['fan'] }]);
  await guard.check(say('tx'));
  assert.match(notes[1].content, /\/gm trade/);
  clock += 11 * 60_000;
  await guard.check(say('lft'));
  assert.equal(notes.length, 3);
  refused = true;
  assert.equal(await guard.check(say('lft', { user: 'two' })), false);
  assert.equal(notes.length, 3, 'no note when the message could not be deleted');
});

test('/channel-lock: staff only, lock, unlock and status', async () => {
  const run = async (sub, id, role = config.transactionRoleNames[0]) => {
    let out;
    await handleChannelLock({ guild, member: member('s', role), options: { getSubcommand: () => sub, getChannel: () => channels.get(id) }, reply: (m) => (out = m) }, { guard });
    return out.content ?? out.embeds[0].toJSON().description;
  };
  assert.match(await run('unlock', 'tx', null), /^Only/);
  assert.match(await run('lock', 'games'), /<#games> is locked/);
  assert.match(await run('unlock', 'tx'), /<#tx> is open/);
  assert.deepEqual(await locked(), ['block', 'games', 'lfp', 'lft', 'sched']);
  assert.match(await run('lock', 'bots'), /stays open/);
  await run('unlock', 'games');
  await run('lock', 'tx');
  assert.deepEqual(await locked(), ['block', 'lfp', 'lft', 'sched', 'tx']);
  botLacks = [P.ManageMessages];
  assert.match(await run('status'), /⚠️ <#tx> · not working yet: I need Manage Messages/);
  assert.match(await run('lock', 'chat'), /starts working once I have Manage Messages/);
  const list = await checkSetup({ ...guild, members: { me: { permissions: { has: () => true }, roles: { highest: { position: 9 } } } }, channels: { ...guild.channels, cache: channels.mapValues((c) => ({ ...c, permissionsFor: () => ({ has: (b) => b !== P.ManageMessages }) })) } }, { league: { listTeams: async () => [] }, settings, cfg });
  assert.ok(list.some((x) => !x.ok && /I need Manage Messages there/.test(x.text)));
});

test('a list asked for in a locked channel only shows to whoever asked', async () => {
  const ask = async (channelId, role) => {
    let out;
    await handleSchedule({ guild, channelId, member: member('x', role), options: { getSubcommand: () => 'list', getString: () => null }, reply: (m) => (out = m) }, { guard, office: { upcoming: async () => [] }, league: { currentSeason: async () => ({ number: 1 }), listTeams: async () => [] } });
    return !!out.flags;
  };
  assert.deepEqual([await ask('sched'), await ask('bots'), await ask('sched', config.transactionRoleNames[0])], [true, false, false]);
});
