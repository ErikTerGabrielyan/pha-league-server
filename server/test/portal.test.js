// The Transfer Portal: who may post and how often, what a post shows, interest and offers, in the hub and in Discord.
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
import { LOOKS, cleanNote, createPortal, statCard } from '../src/portal.js';
import { config } from '../src/config.js';
import { commandDefinitions } from '../src/bot/commands.js';
import { createPortalBot, portalChannel } from '../src/bot/portal-commands.js';

const DAY = 24 * 3600_000;
const seed = {
  league: { name: 'Flickball League', short: 'FBL', currentSeason: 2, starCap: 20 },
  teams: { TOR: { name: 'Toronto Wizards', primary: '#5AA9F8', secondary: '#FFFFFF' }, KYO: { name: 'Kyoto Kitsune', primary: '#C8102E' } },
  seasons: [{ n: 1, name: 'Season 1' }, { n: 2, name: 'Season 2' }],
  rosters: { 2: {} },
  players: [{ name: 'Fred', f: [{ s: 1, t: 'TOR', gp: 4, pts: 20, ast: 3, tka: 2, int: 1 }, { s: 1, t: 'KYO', gp: 2, pts: 5, ast: 1, tka: 0, int: 0 }] }],
};
const quiet = { log() {}, warn() {}, error() {} };
const settle = () => new Promise((r) => setTimeout(r, 200));
let db, league, linking, office, hub, portal, media, bot, clock, lookup;
let sent, dms, drawn, failDraw = false, failSend = false, lacks = false;
const messages = new Map();
const chan = (id, name) => ({
  id, name, type: ChannelType.GuildText,
  permissionsFor: () => ({ has: () => !lacks }),
  send: async (m) => {
    if (failSend) throw new Error('Missing Access');
    const msg = { id: `m${messages.size + 1}`, url: `https://discord.test/${id}`, m, edits: [], deleted: false, edit: async (e) => void msg.edits.push(e), delete: async () => void (msg.deleted = true) };
    messages.set(msg.id, msg);
    sent.push({ channel: name, ...msg, msg });
    return msg;
  },
  messages: { fetch: async (mid) => messages.get(mid) },
});
const channels = new Collection([['c1', chan('c1', '🔎│looking-for-team')], ['c2', chan('c2', 'looking-for-players')]]);
const guild = { id: 'g', channels: { cache: channels }, members: { me: {} } };
const client = { guilds: { fetch: async () => guild }, channels: { fetch: async (id) => channels.get(id) }, users: { fetch: async (id) => ({ send: async (m) => dms.push({ id, ...m }) }) } };

/** A command or button press by a Discord user. i.said is the last thing they were told. */
function press(userId, { command, button, opts = {}, staff = false, sub } = {}) {
  const i = {
    client, guild, guildId: 'g', commandName: command, customId: button, user: { id: userId },
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getString: (n) => opts[n] ?? null, getSubcommand: () => sub, getFocused: () => '' },
    deferReply: async () => {}, deferUpdate: async () => {},
  };
  for (const k of ['reply', 'editReply', 'update']) i[k] = async (m) => { i.said = m.content; i.ids = (m.components ?? []).flatMap((r) => r.toJSON().components.map((c) => c.custom_id)); i.files = m.files; };
  return i;
}
const run = async (user, command, opts, more) => { const i = press(user, { command, opts, ...more }); await bot.command(i); return i; };
const tap = async (user, button, more) => { const i = press(user, { button, ...more }); await bot.buttons(i); return i; };
const act = (user, action, more = {}) => hub.act({ user, action, ...more });
const fails = (job, re) => assert.rejects(job, (e) => (assert.match(e.message, re), true));
const labels = (m) => m.components.flatMap((r) => r.toJSON().components.map((c) => `${c.label}${c.disabled ? ' (off)' : ''}`));

async function link(rid, name) {
  const { code } = await linking.issueCode({ robloxUserId: rid, robloxUsername: name });
  await linking.redeemCode({ discordUserId: `1000000000000${rid}`, discordUsername: name.toLowerCase(), code });
}
const D = (rid) => `1000000000000${rid}`;

before(async () => {
  lookup = config.robloxLookup;
  config.robloxLookup = false;
  db = await freshDb();
  for (const t of ['portal_posts', 'portal_interest']) await db(t).del();
  await importLeague(db, seed, { log() {} });
  linking = createLinking(db);
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, linking);
  const parts = createHub({ db, league, office, linking });
  portal = createPortal({ db, league, office, linking, stars: parts.stars, stats: parts.stats, now: () => clock });
  hub = createHub({ db, league, office, linking, portal, stars: parts.stars, stats: parts.stats });
  const renderer = { render: async (t, d, out) => { if (failDraw) throw new Error('no browser'); drawn.push({ t, d, out }); fs.writeFileSync(out, 'png'); } };
  media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-portal-')), renderer, logger: quiet });
  bot = createPortalBot({ client, portal, office, linking, media, logger: quiet, guildId: 'g' });
  for (const [rid, name] of [['100', 'OwnerErik'], ['200', 'Fred'], ['300', 'KyotoOwner'], ['400', 'Hank'], ['500', 'Coach'], ['600', 'Newbie']]) await link(rid, name);
  await office.setOwner({ team: 'TOR', robloxUserId: '100' });
  await office.setOwner({ team: 'KYO', robloxUserId: '300' });
  await league.sign({ player: 'Hank', robloxUserId: '400', team: 'TOR', stars: 3, by: 'test' });
  await league.ratePlayer({ player: 'Newbie', stars: 1, by: 'staff' });
  await league.sign({ player: 'Coach', robloxUserId: '500', team: 'TOR', stars: 1, role: 'AHC', by: 'test' });
});
beforeEach(async () => {
  await settle(); // a post from the test before may still be on its way
  [sent, dms, drawn, failDraw, failSend, lacks, clock] = [[], [], [], false, false, false, Date.now()];
  for (const t of ['portal_posts', 'portal_interest', 'offers']) await db(t).del();
});
after(async () => {
  config.robloxLookup = lookup;
  bot.stop();
  fs.rmSync(media.dir, { recursive: true, force: true });
  await db.destroy();
});

test('messages: one line, no emoji, no links, not too long', () => {
  assert.equal(cleanNote('  Backup Goalie 🧤\n looking to  learn 👍🏽 '), 'Backup Goalie looking to learn');
  assert.equal(cleanNote('Save 90% of shots #1'), 'Save 90% of shots #1');
  for (const bad of ['join discord.gg/abc', 'https://x.test', 'mysite.com']) assert.throws(() => cleanNote(bad), /Links/);
  assert.throws(() => cleanNote('a'.repeat(121)), /120/);
});

test('a player post: limits, what it shows, and who may not', async () => {
  await fails(act('400', 'lft_post', { position: 'Goalkeeper' }), /you're on TOR/);
  await fails(act('100', 'lft_post', { position: 'Goalkeeper' }), /run a team/);
  await fails(act('999', 'lft_post', { position: 'Goalkeeper' }), /Link your Discord/);
  await fails(act('200', 'lft_post', { position: 'Striker' }), /Choose a position/);
  await act('200', 'lft_post', { position: 'Offense', backup: 'Goalkeeper', show: 'career', note: 'Ready' });
  const d = (await hub.view('200')).portal;
  assert.equal(d.lft.length, 1);
  const p = d.lft[0];
  assert.deepEqual([p.name, p.position, p.backup, p.note, p.mine], ['Fred', 'Offense', 'Goalkeeper', 'Ready', true]);
  assert.deepEqual(p.stats.cells.slice(0, 3), [['6', 'Games'], ['25', 'Points'], ['4', 'Assists']]);
  assert.equal(d.me.lft.can, false);
  assert.equal(d.me.lft.nextAt, clock + 7 * DAY);
  await settle();
  assert.equal(sent[0].channel, '🔎│looking-for-team'); // the hub's post goes to Discord too
  assert.ok(LOOKS.lft.some((l) => JSON.stringify(drawn[0].d.background).includes(l.replace('pic:', ''))));

  clock += 11 * 60_000;
  await act('200', 'portal_close', { postId: p.id });
  await fails(act('200', 'lft_post', { position: 'Offense' }), /once a week/); // taking it down later doesn't give the turn back
  clock += 7 * DAY + 1;
  await act('200', 'lft_post', { position: 'Offense' });
});

test('two presses at once make one post', async () => {
  const r = await Promise.allSettled([1, 2, 3].map(() => act('200', 'lft_post', { position: 'Offense' })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
});

test('a team post: owner and assistant coach once a day each, the newest stays', async () => {
  await fails(act('200', 'lfp_post', { positions: ['Goalkeeper'] }), /owner, head coach or assistant coach/);
  await fails(act('400', 'lfp_post', { positions: ['Goalkeeper'] }), /owner, head coach or assistant coach/);
  await fails(act('100', 'lfp_post', { positions: ['Goalkeeper'], fromTeamId: 'KYO' }), /don't run that team/);
  await fails(act('100', 'lfp_post', { positions: [] }), /positions you need/);
  await act('100', 'lfp_post', { positions: ['Goalkeeper', 'Goalkeeper'], note: 'Toronto looking for backup GK' });
  await fails(act('100', 'lfp_post', { positions: ['Goalkeeper'] }), /once a day/);
  await act('500', 'lfp_post', { positions: ['Defense'] });
  const { lfp } = (await hub.view('200')).portal;
  assert.equal(lfp.length, 1);
  assert.deepEqual(lfp[0].positions, ['Defense']);
  assert.equal(lfp[0].record, '0-0');
  assert.equal(lfp[0].owner.name, 'OwnerErik');
  assert.deepEqual(lfp[0].people.map((p) => p.name), ['Hank', 'Coach']);
  clock += DAY + 1;
  await act('100', 'lfp_post', { positions: ['Offense'] });
});

test('interest: free agents only, the team sees who, and coaches hear once', async () => {
  await act('100', 'lfp_post', { positions: ['Goalkeeper'] });
  await settle();
  const { id } = (await hub.view('200')).portal.lfp[0];
  await fails(act('400', 'interest', { postId: id }), /free agents/);
  await act('200', 'interest', { postId: id });
  await fails(act('200', 'interest', { postId: id }), /already know/);
  await settle();
  assert.deepEqual(dms.map((m) => m.id).sort(), [D('100'), D('500')]);
  assert.deepEqual(labels(sent[0].msg.edits.at(-1)), ["I'm interested (1)"]);
  assert.deepEqual((await hub.view('100')).portal.lfp[0].who.map((w) => w.name), ['Fred']);
  const other = (await hub.view('300')).portal.lfp[0];
  assert.deepEqual([other.who, other.count], [undefined, 1]);
  await act('200', 'interest_withdraw', { postId: id });
  await act('200', 'interest', { postId: id });
  await settle();
  assert.equal(dms.length, 2);
});

test('signing takes the post down everywhere', async () => {
  await act('600', 'lft_post', { position: 'Anywhere' });
  await settle();
  assert.equal(drawn[0].d.stats.title, 'New to the league');
  const o = await office.offerSign({ team: 'KYO', robloxUserId: '600', actor: { robloxUserId: '300' } });
  await office.answerOffer({ id: o.id, accept: true, actor: { robloxUserId: '600' } });
  await settle();
  assert.deepEqual(labels(sent[0].msg.edits.at(-1)), ['Joined the Kyoto Kitsune (off)']);
  assert.equal((await hub.view('200')).portal.lft.length, 0);
  await office.releasePlayer({ robloxUserId: '600', actor: { robloxUserId: '300' } });
});

test('posts run out, and old ones are not in the way', async () => {
  await act('100', 'lfp_post', { positions: ['Goalkeeper'] });
  await settle();
  clock += 7 * DAY + 1;
  assert.equal((await hub.view('200')).portal.lfp.length, 0);
  await settle();
  assert.deepEqual(labels(sent[0].msg.edits.at(-1)), ['This post has ended (off)']);
});

test('/lft: preview, another background, then post', async () => {
  let i = await run(D('200'), 'lft', { position: 'Goalkeeper', backup: 'Defense', message: 'Backup Goalie looking to join a team and learn' });
  assert.match(i.said, /how your post will look in <#c1>/);
  assert.equal(sent.length, 0);
  const again = i.ids.find((x) => x.includes(':again:')), go = i.ids.find((x) => x.includes(':post:'));
  assert.match((await tap(D('300'), go)).said, /run out/); // somebody else's button
  i = await tap(D('200'), again);
  assert.notDeepEqual(drawn[0].d.background, drawn[1].d.background);
  i = await tap(D('200'), go);
  assert.match(i.said, /Posted: https:/);
  await settle();
  assert.equal(sent.length, 1); // once, not again for the hub
  assert.match(sent[0].m.content, /\*\*Fred\*\*.*looking for a team · Goalkeeper, backup Defense/);
  assert.deepEqual(sent[0].m.allowedMentions, { parse: [] });
  assert.equal(fs.readdirSync(path.join(media.dir, 'portal')).length, 0); // pictures are cleaned up
  clock += 11 * 60_000;
  i = await run(D('200'), 'lft', { position: 'Goalkeeper' });
  await tap(D('200'), i.ids.at(-1));
  assert.equal((await portal.open()).length, 0);
  assert.match((await run(D('200'), 'lft', { position: 'Goalkeeper' })).said, /once a week/);
});

test('mistakes: refused, cancelled and failed posts never count', async () => {
  assert.match((await run(D('200'), 'lft', { position: 'Goalkeeper', message: 'see https://x.com' })).said, /Links can't go/);
  let i = await run(D('200'), 'lft', { position: 'Goalkeeper' });
  assert.match((await tap(D('200'), i.ids.find((x) => x.includes(':cancel:')))).said, /Nothing was posted/);
  failSend = true;
  i = await run(D('200'), 'lft', { position: 'Goalkeeper' });
  assert.match((await tap(D('200'), i.ids[0])).said, /Nothing was used up/);
  failSend = false;
  assert.equal((await hub.view('200')).portal.me.lft.can, true);
  i = await run(D('200'), 'lft', { position: 'Goalkeeper' });
  assert.match((await tap(D('200'), i.ids[0])).said, /Made a mistake\? Use `\/lft` again to change it. Take it down before/);
});

test('a post that is up can be changed 5 times, in the same message', async () => {
  let i = await run(D('200'), 'lft', { position: 'Goalkeeper', message: 'first' });
  await tap(D('200'), i.ids[0]);
  const look = (await portal.open())[0].background;
  i = await run(D('200'), 'lft', { position: 'Offense', message: 'second' });
  assert.match(i.said, /You have a post up in <#c1>.*doesn't count as a new post/);
  assert.equal(sent[0].msg.edits.length, 0, 'not before they press the button');
  assert.match((await tap(D('200'), i.ids[0])).said, /^Changed/);
  await settle();
  assert.equal(sent.length, 1);
  assert.match(sent[0].msg.edits[0].content, /Fred.*Offense/);
  const [p] = await portal.open();
  assert.deepEqual([p.position, p.note, p.edits, p.background], ['Offense', 'second', 1, look]);
  for (const note of ['3', '4', '5']) assert.equal(await act('200', 'lft_edit', { position: 'Offense', note }), 'Your post is changed.');
  await settle();
  assert.equal(sent[0].msg.edits.length, 4, 'a change in the hub changes the message too');
  assert.equal((await hub.view('200')).portal.me.lft.editsLeft, 1);
  await act('200', 'lft_edit', { position: 'Offense', note: '6' });
  await assert.rejects(act('200', 'lft_edit', { position: 'Offense' }), { code: 'too_many' });
  assert.match((await run(D('200'), 'lft', { position: 'Offense' })).said, /once a week.*still up.*changed it 5 times/);
  await assert.rejects(act('600', 'lft_edit', { position: 'Offense' }), { code: 'no_offer' });
  const was = (await portal.open())[0];
  assert.equal(was.at, clock, 'it does not stay up longer');
});

test('a change that Discord refuses changes nothing', async () => {
  await act('100', 'lfp_post', { positions: ['Goalkeeper'] });
  await settle();
  await act('200', 'interest', { postId: (await portal.open())[0].id });
  await settle();
  const i = await run(D('100'), 'lfp', { need: 'Defense' });
  const real = sent[0].msg.edit;
  sent[0].msg.edit = async () => { throw new Error('Missing Access'); };
  assert.match((await tap(D('100'), i.ids[0])).said, /Nothing was used up/);
  assert.deepEqual([(await portal.open())[0].positions, (await portal.open())[0].edits], [['Goalkeeper'], 0]);
  sent[0].msg.edit = real;
  await act('100', 'lfp_edit', { positions: ['Defense'] });
  await settle();
  assert.match(JSON.stringify(labels(sent[0].msg.edits.at(-1))), /interested \(1\)/, 'the count stays');
});

test('taken down within 10 minutes, a post does not count, twice a week', async () => {
  for (let n = 0; n < 2; n++) {
    await act('200', 'lft_post', { position: 'Offense' });
    await settle();
    clock += 9 * 60_000;
    const { lft } = (await hub.view('200')).portal.me;
    assert.ok(lft.backUntil > clock);
    assert.match(await act('200', 'portal_close', { postId: lft.postId }), /didn't count/);
    await settle();
    assert.equal(sent.at(-1).msg.deleted, true, 'and the message goes');
  }
  await act('200', 'lft_post', { position: 'Offense' });
  assert.equal((await hub.view('200')).portal.me.lft.backUntil, null);
  await act('200', 'portal_close', { postId: (await portal.open())[0].id });
  await fails(act('200', 'lft_post', { position: 'Offense' }), /once a week/);
  clock += 8 * DAY;
  await act('200', 'lft_post', { position: 'Offense' });
  assert.ok((await hub.view('200')).portal.me.lft.backUntil);
  await portal.takeDown({ id: (await portal.open())[0].id, staff: true });
  await fails(act('200', 'lft_post', { position: 'Offense' }), /once a week/); // staff took it down for a reason
});

test('/lfp and the offer button on a player post', async () => {
  let i = await run(D('100'), 'lfp', { need: 'Goalkeeper', need2: 'Offense', message: 'Toronto looking for backup GK' });
  await tap(D('100'), i.ids[0]);
  assert.match(sent[0].m.content, /Toronto Wizards\*\* are looking for players · Goalkeeper, Offense/);
  assert.equal(drawn[0].d.team.city, 'Toronto');
  await act('200', 'lft_post', { position: 'Goalkeeper' });
  await settle();
  const offer = sent[1].m.components[0].toJSON().components[0].custom_id;
  assert.match((await tap(D('600'), offer)).said, /owner, head coach or assistant coach/);
  i = await tap(D('300'), offer);
  assert.match(i.said, /Offer \*\*Fred\*\* a contract/);
  assert.match((await tap(D('300'), i.ids[0])).said, /Offer sent to \*\*Fred\*\*/);
  assert.match((await tap(D('600'), i.ids[0])).said, /Only KYO's owner/);
});

test('trouble: no permission, a failed send, a failed picture', async () => {
  lacks = true;
  assert.match((await run(D('200'), 'lft', { position: 'Goalkeeper' })).said, /I need View Channel, .*Attach Files/);
  lacks = false;
  assert.match(portalChannel({ channels: { cache: new Collection() } }, 'lfp').problem, /no #looking-for-players/);
  let i = await run(D('200'), 'lft', { position: 'Goalkeeper' });
  failSend = true;
  assert.match((await tap(D('200'), i.ids[0])).said, /Nothing was used up/);
  failSend = false;
  // A team's post that is still up stays up when its replacement can't be sent.
  await act('100', 'lfp_post', { positions: ['Goalkeeper'] });
  await settle();
  const old = (await portal.open())[0].id;
  clock += DAY + 1;
  i = await run(D('100'), 'lfp', { need: 'Defense' });
  failSend = true;
  assert.match((await tap(D('100'), i.ids[0])).said, /Nothing was used up/);
  failSend = false;
  assert.deepEqual((await portal.open()).map((p) => p.id), [old]);
  assert.equal(sent[0].msg.edits.length, 0);
  sent.length = 0;
  failDraw = true;
  i = await run(D('100'), 'lfp', { need: 'Defense', message: 'Come play' });
  assert.match(i.said, /can't draw the picture[^]*Toronto Wizards\*\* are looking[^]*> Come play/);
  i = await tap(D('100'), i.ids[1]);
  assert.match(i.said, /can't draw/);
  assert.match((await tap(D('100'), i.ids[0])).said, /Posted/);
  assert.match(sent[0].m.content, /> Come play/);
  await settle();
  sent.length = 0;
  await act('200', 'lft_post', { position: 'Goalkeeper', note: 'Hello' });
  await settle();
  assert.match(sent[0].m.content, /> Hello/);
});

test('/portal: staff see what is ready and take posts down', async () => {
  await act('200', 'lft_post', { position: 'Goalkeeper' });
  await settle();
  const [p] = await portal.open();
  const ask = async (sub, staff, opts) => { const i = press(D('300'), { command: 'portal', sub, staff, opts }); await bot.staff(i); return i.said; };
  assert.match(await ask('remove', false, { post: String(p.id) }), /Only/);
  assert.match(await ask('status', true), /\/lft\*\*: <#c1> · 1 up/);
  assert.match(await ask('remove', true, { post: String(p.id) }), /LFT: Fred is taken down/);
  assert.equal(sent[0].msg.deleted, true);
});

test('stats: season, best season, awards, and what stands in for missing ones', () => {
  const side = (seasons, career) => ({ seasons, career });
  const line = (n, o) => ({ n, season: `S${n}`, test: false, gp: 5, sv: null, ga: null, w: null, pts: null, ast: null, tka: null, int: null, ...o });
  const page = { titles: [{ season: 'S1' }, { season: 'S2' }], awards: [{ season: 'S2', award: 'Goalkeeper of the Year' }], allStar: 2, hof: null, seasons: 3, field: side([], null), goal: side([line(3, { sv: 10, ga: 10, w: 1 }), line(2, { sv: 30, ga: 10 }), line(2, { sv: 10, ga: 10 })], { gp: 15, sv: 50, ga: 30, svp: 62.5, w: 1, ast: null }) };
  const card = (show, goalie = true, currentSeason = 3) => statCard(page, { show, goalie, currentSeason });
  assert.deepEqual(card('season').cells[1], ['10', 'Saves']);
  assert.equal(card('season', true, 4).title, 'Career');
  const best = card('best');
  assert.deepEqual([best.side, best.cells[1][0], best.cells[2][0]], ['S2', '40', '67%']); // both teams of that season
  assert.equal(card('career', false).cells[1][1], 'Saves'); // a goalkeeper trying the field
  assert.equal(card('career').honors, '2x champion  /  Goalkeeper of the Year (S2)  /  2x All-Star');
  assert.match(card('awards').lines[0], /2x champion/);
  // The picture shows each trophy once, with how many and which seasons. The page is newest first, the trophies oldest first.
  page.titles.reverse();
  page.allStarSeasons = ['S1', 'S2'];
  assert.deepEqual(card('career').trophies, [
    { icon: 'champion', label: 'Champion', count: 2, seasons: ['S1', 'S2'] },
    { icon: 'gkoty', label: 'Goalkeeper', count: 1, seasons: ['S2'] },
    { icon: 'all_star', label: 'All-Star', count: 2, seasons: ['S1', 'S2'] },
  ]);
  assert.equal(statCard(null, { show: 'career' }).title, 'New to the league');
});

test('the commands are registered', () => {
  for (const name of ['lft', 'lfp', 'portal']) assert.ok(commandDefinitions.some((c) => c.name === name));
  assert.ok(commandDefinitions.length <= 100);
});
