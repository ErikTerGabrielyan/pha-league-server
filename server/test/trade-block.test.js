// The trade block: who may change it, when a player comes off it, and its posts and buttons in Discord.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChannelType, Collection } from 'discord.js';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createHub } from '../src/hub.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createMedia } from '../src/media.js';
import { createOffice } from '../src/office.js';
import { createTradeBlock } from '../src/trade-block.js';
import { config } from '../src/config.js';
import { createTradeBlockBot } from '../src/bot/trade-block-commands.js';

const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 2, starCap: 10 },
  teams: { TOR: { name: 'Toronto Wizards', primary: '#5AA9F8', secondary: '#FFFFFF' }, KYO: { name: 'Kyoto Kitsune', primary: '#C8102E' } },
  seasons: [{ n: 1, name: 'Season 1' }, { n: 2, name: 'Season 2' }],
  rosters: { 2: {} },
  players: [{ name: 'Hank', gk: [{ s: 1, t: 'TOR', gp: 4, sv: 60, ga: 20, w: 3, l: 1 }] }],
};
const quiet = { log() {}, warn() {}, error() {} };
let db, league, linking, office, hub, block, media, bot, clock, lookup, sent, drawn, noChannel, failDraw;
const messages = new Map();
const channel = {
  id: 'c1', name: '🔁│trade-block', type: ChannelType.GuildText, permissionsFor: () => ({ has: () => true }),
  send: async (m) => {
    const msg = { id: `m${messages.size + 1}`, now: m, edits: 0, edit: async (e) => void (Object.assign(msg.now, e), msg.edits++) };
    messages.set(msg.id, msg);
    sent.push(msg);
    return msg;
  },
  messages: { fetch: async (id) => messages.get(id) },
};
const guild = { id: 'g', channels: { get cache() { return new Collection(noChannel ? [] : [['c1', channel]]); } }, members: { me: {} } };
const client = { guilds: { fetch: async () => guild }, channels: { fetch: async () => channel } };
const D = (rid) => `1000000000000${rid}`;
const parts = (i) => (i.components ?? []).flatMap((r) => r.toJSON().components);

function press(rid, { sub, button, values, opts = {}, staff = false, typing = '' } = {}) {
  const i = {
    client, guild, guildId: 'g', customId: button, values, user: { id: D(rid) },
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getString: (n) => opts[n] ?? null, getSubcommand: () => sub, getFocused: () => typing },
    deferReply: async () => {}, respond: async (c) => void (i.choices = c),
  };
  for (const k of ['reply', 'editReply', 'update']) i[k] = async (m) => Object.assign(i, { said: m.content, components: m.components, embeds: m.embeds });
  return i;
}
const run = async (rid, sub, opts, more) => { const i = press(rid, { sub, opts, ...more }); await bot.command(i); return i; };
const tap = async (rid, button, values) => { const i = press(rid, { button, values }); await bot.buttons(i); return i; };
const act = (user, action, more = {}) => hub.act({ user, action, ...more });
const fails = (job, re) => assert.rejects(job, (e) => (assert.match(e.message, re), true));
const settle = async () => { await new Promise((r) => setTimeout(r, 30)); await bot.settled(); };
const onBlock = async () => (await hub.view('100')).tradeBlock.map((p) => p.playerId);

before(async () => {
  lookup = config.robloxLookup;
  config.robloxLookup = false;
  db = await freshDb();
  await db('trade_block').del();
  await importLeague(db, seed, { log() {} });
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  const first = createHub({ db, league, office, linking });
  block = createTradeBlock({ db, league, office, stars: first.stars, stats: first.stats, now: () => clock });
  hub = createHub({ db, league, office, linking, block, stars: first.stars, stats: first.stats });
  const renderer = { render: async (t, d, out) => { if (failDraw) throw new Error('no browser'); drawn.push(d); fs.writeFileSync(out, 'png'); } };
  media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-block-')), renderer, logger: quiet });
  bot = createTradeBlockBot({ client, block, office, linking, media, logger: quiet, guildId: 'g' });
  for (const [rid, name] of [['100', 'OwnerErik'], ['300', 'KyotoOwner'], ['400', 'Hank'], ['500', 'Coach'], ['600', 'Kay'], ['700', 'Big']]) {
    const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
    await linking.redeemCode({ discordUserId: D(rid), discordUsername: name.toLowerCase(), code });
  }
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await office.setOwner({ team: 'KYO', robloxUserId: '300' });
});
beforeEach(async () => {
  await settle();
  [sent, drawn, noChannel, failDraw, clock] = [[], [], false, false, Date.now()];
  for (const t of ['trade_block', 'offers', 'roster']) await db(t).del();
  await league.sign({ player: 'Hank', robloxUserId: '400', team: 'TOR', stars: 3, by: 'test' });
  await league.sign({ player: 'Coach', robloxUserId: '500', team: 'TOR', stars: 1, role: 'AHC', by: 'test' });
  await league.sign({ player: 'Kay', robloxUserId: '600', team: 'KYO', stars: 2, by: 'test' });
  await league.sign({ player: 'Big', robloxUserId: '700', team: 'KYO', stars: 5, by: 'test' });
});
after(async () => {
  config.robloxLookup = lookup;
  bot.stop();
  fs.rmSync(media.dir, { recursive: true, force: true });
  await db.destroy();
});

test('owners and coaches change their own team only', async () => {
  await fails(act('300', 'block_add', { playerId: '400' }), /that team's owner/);
  await fails(act('400', 'block_add', { playerId: '400' }), /that team's owner/);
  await fails(act('100', 'block_add', { playerId: '999' }), /isn't on a team/);
  await fails(act('100', 'block_add', { playerId: '400', note: 'see discord.gg/x' }), /Links/);
  assert.equal(await act('500', 'block_add', { playerId: '400', note: 'Want a fielder' }), 'Hank is on the trade block.');
  await fails(act('100', 'block_add', { playerId: '400' }), /already on/);
  const [p] = (await hub.view('300')).tradeBlock; // everybody sees it
  assert.deepEqual([p.playerId, p.teamId, p.note], ['400', 'TOR', 'Want a fielder']);
  await fails(act('300', 'block_remove', { playerId: '400' }), /that team's owner/);
  await act('100', 'block_remove', { playerId: '400' });
  assert.deepEqual(await onBlock(), []);
  await fails(act('100', 'block_remove', { playerId: '400' }), /isn't on the trade block/);
});

test('two presses at once list a player once', async () => {
  const r = await Promise.allSettled([1, 2, 3].map(() => act('100', 'block_add', { playerId: '400' })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await onBlock()).length, 1);
});

test('leaving the team takes a player off', async () => {
  for (const id of ['400', '500']) await act('100', 'block_add', { playerId: id });
  await act('300', 'block_add', { playerId: '600' });
  await settle();
  await act('100', 'release', { playerId: '500' });
  const o = await office.offerTrade({ team: 'TOR', toTeam: 'KYO', give: ['400'], get: ['600'], actor: { robloxUserId: '100' } });
  await office.answerOffer({ id: o.id, accept: true, actor: { robloxUserId: '300' } });
  await settle();
  assert.deepEqual(await onBlock(), []);
  assert.deepEqual(sent.map((m) => parts(m.now)[0].label).sort(), ['No longer on the team', 'Now with the Kyoto Kitsune', 'Now with the Toronto Wizards']);
  assert.ok(sent.every((m) => parts(m.now)[0].disabled));
});

test('Discord: one post for each player, changed in place within a day', async () => {
  await act('100', 'block_add', { playerId: '400', note: 'Want a fielder' });
  await settle();
  assert.match(sent[0].now.content, /\*\*Hank\*\* of the \*\*Toronto Wizards\*\*.*Goalkeeper · 3★/);
  assert.deepEqual([drawn[0].kind, drawn[0].position, drawn[0].stats.title, drawn[0].team.primary], ['block', 'Goalkeeper', 'Career', '#5AA9F8']);
  await act('100', 'block_remove', { playerId: '400' });
  await act('100', 'block_add', { playerId: '400', note: 'Want picks' });
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(drawn.at(-1).note, 'Want picks');
  assert.equal(parts(sent[0].now)[0].label, 'Offer a trade');
  await act('100', 'block_remove', { playerId: '400' });
  clock += 25 * 3600_000;
  await act('100', 'block_add', { playerId: '400' });
  await settle();
  assert.equal(sent.length, 2);
});

test('no picture or no channel: still on the block', async () => {
  failDraw = true;
  await act('100', 'block_add', { playerId: '400', note: 'Want a fielder' });
  await settle();
  assert.match(sent[0].now.content, /> Want a fielder/);
  noChannel = true;
  const i = await run('100', 'add', { player: '500' });
  assert.match(i.said, /on the trade block.*can't post it in Discord: there is no #trade-block/);
  assert.equal((await onBlock()).length, 2);
  assert.deepEqual((await block.list()).find((p) => p.playerId === '500').stats.lines, ['No league games played yet']);
});

test('/trade-block add, list and remove', async () => {
  let i = press('100', { sub: 'add', typing: 'ha' });
  await bot.autocomplete(i);
  assert.deepEqual(i.choices.map((c) => c.value), ['400']);
  assert.match((await run('300', 'add', { player: 'Hank' })).said, /that team's owner/);
  assert.match((await run('100', 'add', { player: 'hank', message: 'Want a fielder' })).said, /Hank.*is on the trade block.*<#c1>/);
  assert.match((await run('300', 'list')).embeds[0].toJSON().description, /Toronto Wizards\*\*\nHank · Goalkeeper · 3★ · Want a fielder/);
  i = press('100', { sub: 'remove' });
  await bot.autocomplete(i);
  assert.deepEqual(i.choices.map((c) => c.value), ['400']);
  assert.match((await run('900', 'remove', { player: '400' })).said, /Link your Roblox/);
  assert.match((await run('900', 'remove', { player: '400' }, { staff: true })).said, /off the trade block/);
  assert.match((await run('100', 'list')).said, /Nobody/);
});

test('the button offers a trade, and not over the cap', async () => {
  await act('100', 'block_add', { playerId: '400' });
  assert.match((await tap('100', 'block:offer:400')).said, /your own team/);
  assert.match((await tap('600', 'block:offer:400')).said, /Only a team's owner/);
  let i = await tap('300', 'block:offer:400');
  const [menu] = parts(i);
  assert.deepEqual(menu.options.map((o) => o.value).sort(), ['600', '700']);
  i = await tap('300', menu.custom_id, ['600']);
  assert.match(i.said, /Offer \*\*Kay\*\* \(2★\) for \*\*Hank\*\*/);
  const go = parts(i)[0].custom_id;
  await fails(office.offerTrade({ team: 'TOR', toTeam: 'KYO', give: ['600'], get: [], actor: { robloxUserId: '100' } }), /isn't on TOR/);
  assert.match((await tap('100', go)).said, /your own team/); // somebody else's button
  assert.match((await tap('300', go)).said, /Trade offer sent/);
  assert.equal((await db('offers').where({ kind: 'trade', status: 'pending' })).length, 1);
  await db('seasons').where({ is_current: true }).update({ team_star_cap: 7 });
  assert.match((await tap('300', 'block:send:400:KYO:600,700')).said, /over the 7★ cap/);
  await db('seasons').where({ is_current: true }).update({ team_star_cap: 10 });
  await act('100', 'block_remove', { playerId: '400' });
  assert.match((await tap('300', go)).said, /no longer on the trade block/);
});
