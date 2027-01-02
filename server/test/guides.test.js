import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ChannelType, MessageFlags } from 'discord.js';
import { commandDefinitions } from '../src/bot/commands.js';
import { GUIDES, buildGuide, handleGuides, pointers, postGuide, refreshGuides } from '../src/bot/guides.js';
import { createSettings } from '../src/settings.js';
import { freshDb } from './helpers.js';

async function freshSettings(t) {
  const db = await freshDb();
  t.after(() => db.destroy());
  return createSettings(db);
}
const coll = (list) => Object.assign(new Map(list.map((x) => [x.id, x])), { find: (f) => list.find(f), filter: (f) => new Map(list.filter(f).map((x) => [x.id, x])), some: (f) => list.some(f) });

function fakeGuild({ canPin = true, perms = true } = {}) {
  const guild = { id: 'g1', members: { me: {} }, commands: { fetch: async () => coll(commandDefinitions.map((c, i) => ({ id: `9${i}`, name: c.name }))) } };
  const channel = (id, name) => {
    const ch = { id, name, guild, type: ChannelType.GuildText, sent: 0, up: new Map(), permissionsFor: () => ({ has: () => perms }) };
    ch.send = async (body) => {
      const m = { id: `${id}-${++ch.sent}`, channelId: id, body, edits: 0, pinned: false, url: `https://discord.test/${id}/${ch.sent}` };
      m.edit = async (b) => { m.body = b; m.edits++; return m; };
      m.pin = async () => { if (!canPin) throw new Error('Missing Permissions'); m.pinned = true; };
      ch.up.set(m.id, m);
      return m;
    };
    ch.messages = { fetch: async (mid) => { if (ch.broken) throw new Error('Discord is down'); const m = ch.up.get(mid); if (!m) throw Object.assign(new Error('Unknown Message'), { code: 10008 }); return m; } };
    return ch;
  };
  const list = [channel('1', '📌│things-to-know'), channel('2', 'bot-commands'), channel('3', 'looking-for-team')];
  guild.channels = { cache: coll(list), fetch: async (id) => list.find((c) => c.id === id) };
  return { guild, info: list[0], bot: list[1] };
}
const textOf = (body) => body.components[0].toJSON().components.filter((c) => c.type === 10).map((c) => c.content).join('\n');
const full = (guild) => guild.commands.fetch().then((c) => pointers(guild, c));

test('both guides fit in one Discord message, with their banner', async () => {
  const { guild } = fakeGuild();
  for (const kind of Object.keys(GUIDES)) {
    const t = await full(guild);
    // real IDs are 19 digits long, so measure with those
    const long = { ...t, cmd: (c) => `</${c}:1588051526574809237>` };
    const body = buildGuide(kind, long);
    const size = textOf(body).replace(/<#\d+>/g, '<#1588051526574809237>').length;
    assert.ok(size <= 4000, `${kind} is ${size} characters`);
    const json = body.components[0].toJSON();
    assert.ok(json.components.length + 2 <= 40);
    assert.equal(json.components[0].items[0].media.url, `attachment://${body.files[0].name}`);
    assert.ok(fs.statSync(body.files[0].attachment).size < 1_000_000);
  }
});

test('the guides name only commands that exist and that players may use, and no staff ones', async () => {
  const names = new Map(commandDefinitions.map((c) => [c.name, c]));
  for (const kind of Object.keys(GUIDES)) {
    const used = [];
    textOf(buildGuide(kind, { ...pointers(null), cmd: (c) => (used.push(c), c) }));
    for (const full of used) {
      const [name, sub] = full.split(' ');
      const def = names.get(name);
      assert.ok(def, `/${name} exists`);
      assert.ok(!def.default_member_permissions, `/${name} is not for staff`);
      const opt = sub && def.options.find((o) => o.name === sub);
      if (sub) assert.ok(opt && !/^Staff/.test(opt.description), `/${full} exists for players`);
      assert.ok(!/^(Staff|League office|Admin)/.test(def.description), `/${name} is not for staff`);
    }
    assert.ok(used.includes('link'));
  }
});

test('channels and commands become links, and plain names when they are missing', async () => {
  const { guild } = fakeGuild();
  const t = await full(guild);
  assert.equal(t.guide, '<#1>');
  assert.equal(t.bot, '<#2>');
  assert.match(t.cmd('gm sign'), /^<\/gm sign:9\d+>$/);
  const none = pointers(null);
  assert.equal(none.bot, '**#bot-commands**');
  assert.equal(none.cmd('link'), '`/link`');
  const linking = textOf(buildGuide('linking', t));
  assert.match(linking, /Never give out or share your code/);
  assert.match(linking, /disappears for good/);
});

test('a guide is posted and pinned once, edited after that, and posted again only if it was deleted', async (t) => {
  const settings = await freshSettings(t);
  const { guild, info } = fakeGuild();
  const quiet = { settings, logger: { warn() {} } };
  await refreshGuides(guild, quiet);
  assert.equal(info.sent, 0, 'starting the bot posts nothing');
  const a = await postGuide('guide', info, { settings });
  assert.deepEqual([a.action, a.pinned, a.message.body.flags], ['posted', true, MessageFlags.IsComponentsV2]);
  const b = await postGuide('guide', info, { settings });
  assert.deepEqual([b.action, b.message.id, info.sent], ['updated', a.message.id, 1]);
  await refreshGuides(guild, quiet);
  assert.deepEqual([a.message.edits, info.sent], [2, 1]);
  info.broken = true;
  await assert.rejects(postGuide('guide', info, { settings }), /down/);
  await refreshGuides(guild, quiet);
  assert.equal(info.sent, 1, 'a Discord error never makes a second post');
  info.broken = false;
  info.up.clear();
  assert.equal((await postGuide('guide', info, { settings })).action, 'posted');
});

test('/welcome: staff only, finds the channel by name, and says when it cannot post or pin', async (t) => {
  const settings = await freshSettings(t);
  const run = async (g, { staff = true, which = 'linking', sub = 'post' } = {}) => {
    let reply;
    await handleGuides({ guild: g, member: { permissions: { has: () => staff }, roles: { cache: coll([]) } }, options: { getString: () => which, getSubcommand: () => sub, getChannel: () => null }, deferReply: async () => {}, editReply: async (r) => (reply = r) }, { settings });
    return reply;
  };
  const ok = fakeGuild();
  assert.match((await run(ok.guild, { staff: false })).content, /^Only /);
  assert.equal((await run(ok.guild, { sub: 'preview' })).flags, MessageFlags.IsComponentsV2);
  assert.equal(ok.bot.sent, 0);
  assert.match((await run(fakeGuild({ perms: false }).guild)).content, /I need View Channel.*Nothing was posted/);
  assert.match((await run(ok.guild)).content, /^How to link posted in <#2>/);
  assert.match((await run(fakeGuild({ canPin: false }).guild)).content, /couldn't pin/);
});
