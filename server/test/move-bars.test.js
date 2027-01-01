// The picture bars on #transactions posts: words first, then the bar on the same message. Off until staff turn them on.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Collection } from 'discord.js';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PermissionFlagsBits } from 'discord.js';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createDraft } from '../src/draft.js';
import { createHub } from '../src/hub.js';
import { createSignups } from '../src/signups.js';
import { PICTURES, createMedia, memoryDetail, memoryLimitMb, pruneCache, wireMedia } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { config } from '../src/config.js';
import { checkSetup } from '../src/bot/check-setup.js';
import { leagueHandlers } from '../src/bot/league-commands.js';
import { postPlainPick, wireOfficeEvents } from '../src/bot/office-bot.js';
import { GROUPS, LOOKS, barsStatus, handleMoveBars, setUpBars } from '../src/bot/move-bars.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const quiet = { log() {}, warn() {}, error() {} };
const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 60)); };
const saved = {};
let db, league, linking, office, settings, draft, media, hub, signups;
let sent, drawn, fail = false, gate = null, canAttach = true;
const perms = { has: (bit) => canAttach || bit !== PermissionFlagsBits.AttachFiles };
const channel = (id) => ({
  id,
  isTextBased: () => true,
  permissionsFor: () => perms,
  send: async (m) => {
    const msg = { id, m, edits: [], edit: async (e) => void msg.edits.push({ ...e, bytes: fs.readFileSync(e.files[0].attachment, 'utf8') }) };
    sent.push(msg);
    return msg;
  },
});
const client = { user: { id: 'bot' }, channels: { fetch: async (id) => channel(id) }, users: { fetch: async () => { throw new Error('no DMs'); } } };

function command(opts = {}, { staff = true } = {}) {
  const i = {
    client,
    user: { id: '42', username: 'staff' },
    guild: null,
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => opts.sub, getString: (n) => opts[n] ?? null, getNumber: (n) => opts[n] ?? null, getBoolean: (n) => opts[n] ?? null, getUser: () => null, getAttachment: (n) => opts[n] ?? null },
    deferReply: async () => {},
    reply: async (m) => (i.said = m.content ?? m),
    editReply: async (m) => (i.said = m.content ?? m, i.files = m.files),
  };
  if (opts.sub) i.guild = { members: { me: {} } };
  return i;
}
const bars = async (opts, o) => { const i = command(opts, o); await handleMoveBars(i, { settings, media, league, linking }); return i; };
const run = async (name, opts) => { const i = command(opts); await leagueHandlers[name](i, { linking, league, media, settings }); return i; };

before(async () => {
  for (const k of ['transactionsChannelId', 'mediaChannelId', 'mediaDraftChannelId', 'mediaDraftRounds', 'robloxLookup']) saved[k] = config[k];
  Object.assign(config, { transactionsChannelId: 'transactions', mediaChannelId: '', mediaDraftChannelId: '', mediaDraftRounds: 0, robloxLookup: false });
  db = await freshDb();
  for (const t of ['draft_picks', 'bot_settings', 'signups']) await db(t).del();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  linking = createLinking(db);
  office = createOffice(db, league, linking);
  settings = createSettings(db);
  signups = createSignups({ db, settings });
  draft = createDraft({ db, league, office, settings });
  hub = createHub({ db, league, office, linking, signups });
  const renderer = {
    render: async (t, d, out) => {
      if (gate) await gate;
      if (fail) throw new Error('no browser');
      drawn.push({ t, d, out });
      fs.writeFileSync(out, t === 'move' ? d.bars.map((b) => b.player).join() : 'png');
    },
  };
  media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-bars-')), renderer, logger: quiet });
  wireOfficeEvents(client, { office, league, linking, settings, media, logger: quiet });
  wireMedia(client, { office, league, db, media, settings, logger: quiet, plainPick: (ev) => postPlainPick(client, ev, { media, settings, logger: quiet }) });
});
beforeEach(() => { sent = []; drawn = []; fail = false; gate = null; canAttach = true; });
after(async () => {
  Object.assign(config, saved);
  fs.rmSync(media.dir, { recursive: true, force: true });
  await db.destroy();
});

test('off until staff turn it on, and it needs Attach Files', async () => {
  await run('sign', { roblox: 'BarTest1', team: 'TOR', stars: 1, override_cap: true });
  await until(() => sent.length);
  assert.equal(sent[0].edits.length, 0);
  assert.match((await bars({ sub: 'on' }, { staff: false })).said, /^Only /);
  canAttach = false;
  assert.match((await bars({ sub: 'on' })).said, /Attach Files/);
  assert.equal((await settings.moveBars()).on, false);
  canAttach = true;
  await bars({ sub: 'on' });
  assert.equal((await settings.moveBars()).on, true);
});

test('signing, trade and release: words first, then the bar on the same message', async () => {
  let open;
  gate = new Promise((r) => (open = r));
  await run('sign', { roblox: 'BarTest2', team: 'PHX', stars: 1, override_cap: true });
  assert.equal(sent.length, 1); // out already, while the drawing is stuck
  assert.match(sent[0].m.embeds[0].data.title, /BarTest2/);
  assert.equal(sent[0].edits.length, 0);
  open();
  gate = null;
  await until(() => sent[0].edits.length);
  const [edit] = sent[0].edits;
  assert.deepEqual(edit.embeds, []);
  assert.equal(edit.content, '-# BarTest2 signed by Phoenix Prophecy · 1★'); // still searchable, with the rating
  assert.deepEqual(edit.allowedMentions, { parse: [] });
  assert.match(edit.files[0].description, /BarTest2 signed by Phoenix Prophecy/);
  assert.equal(fs.existsSync(edit.files[0].attachment), false); // tidied up after sending

  await run('trade', { player: 'BarTest1', for_player: 'BarTest2', override_cap: true });
  await until(() => sent[1]?.edits.length);
  const trade = drawn.at(-1).d;
  assert.deepEqual(trade.bars.map((b) => [b.type, b.player, b.from, b.to]), [['trade', 'BarTest1', 'TOR', 'PHX'], ['trade', 'BarTest2', 'PHX', 'TOR']]);

  await run('release', { player: 'BarTest1' });
  await until(() => sent[2]?.edits.length);
  assert.equal(drawn.at(-1).d.bars[0].type, 'release');
  assert.equal(drawn.at(-1).d.teams.PHX.city, 'Phoenix');
});

test('two moves at once never swap pictures', async () => {
  await Promise.all(['BarA', 'BarB', 'BarC'].map((player) => run('sign', { roblox: player, team: 'TOR', stars: 1, override_cap: true })));
  await until(() => sent.length === 3 && sent.every((s) => s.edits.length));
  for (const s of sent) assert.ok(s.m.embeds[0].data.title.endsWith(s.edits[0].bytes));
  assert.equal(new Set(drawn.map((d) => d.out)).size, 3);
});

test('a failed drawing or a lost permission keeps the plain post', async () => {
  fail = true;
  await run('sign', { roblox: 'BarD', team: 'TOR', stars: 1, override_cap: true });
  fail = false;
  canAttach = false;
  await run('release', { player: 'BarD' });
  await until(() => false);
  assert.deepEqual(sent.map((s) => s.edits.length), [0, 0]);
  const guild = { members: { me: { permissions: { has: () => true }, roles: { highest: { position: 9 } } } }, roles: { cache: [] }, channels: { fetch: async (id) => channel(id), cache: new Collection() } };
  const line = (await checkSetup(guild, { league, settings })).find((x) => x.text.startsWith('Transactions'));
  assert.equal(line.ok, false);
  assert.match(line.text, /Attach Files/);
});

test('a draft pick gets a bar or a card, never both', async () => {
  const [a, b] = (await draft.view()).prospects;
  const pick = (p, overall) => draft.pick({ user: '1', staff: true, override: true, overall, round: 1, teamId: 'TOR', playerId: p.id, name: p.name });
  await pick(a, 1);
  await until(() => sent[0]?.edits.length);
  assert.equal(sent.length, 1);
  assert.deepEqual([drawn[0].d.bars[0].type, drawn[0].d.bars[0].round, drawn[0].d.bars[0].pick], ['draft', 1, 1]);
  await settings.setChannel('picks', 'transactions');
  sent = []; drawn = [];
  await pick(b, 2);
  await until(() => sent.length);
  assert.equal(sent.length, 1);
  assert.deepEqual(drawn.map((d) => d.t), ['pick']);
  await settings.setChannel('picks', '');
});

test('a sign-up is posted once: not for changes, not for leaving and coming back, not when switched off', async () => {
  const id = '900077';
  const { code } = await linking.issueCode({ robloxUserId: id, robloxUsername: 'NewPlayer' });
  await linking.redeemCode({ discordUserId: '100000000000000077', discordUsername: 'np', code });
  await signups.setOpen(true, 'Season 1');
  const act = (action, extra = {}) => hub.act({ action, user: id, name: 'NewPlayer', position: 'Fielder', experience: 'New', ...extra });
  await act('signup');
  await until(() => sent[0]?.edits.length);
  assert.equal(drawn[0].d.bars[0].season, 'Season 1');
  await act('signup', { position: 'Defense' });
  await signups.remove(id);
  await act('signup');
  await until(() => false);
  assert.equal(sent.length, 1);

  await bars({ sub: 'on', signups: false });
  await settings.set('signup_bars', null);
  await signups.remove(id);
  await act('signup');
  await until(() => false);
  assert.equal(sent.length, 1);
});

const shown = async (type) => { const i = await bars({ sub: 'preview', move: type }); assert.equal(i.files.length, 1); return drawn.at(-1).d.bars.map((b) => b.background); };

test('each kind of move picks from its own group at random, never the same one twice in a row', async () => {
  const pictures = Object.keys(PICTURES);
  const names = Object.values(GROUPS).flat();
  assert.equal(new Set(names).size, names.length); // no background belongs to two kinds
  const html = fs.readFileSync(new URL('../media/templates/move.html', import.meta.url), 'utf8');
  for (const n of names) {
    assert.ok(LOOKS[n], n);
    if (pictures.includes(n)) assert.ok(fs.existsSync(new URL(`../media/assets/bar-backgrounds/${n}.jpg`, import.meta.url)), n);
    else assert.match(html, new RegExp(`^  ${n}: \\(primary`, 'm'));
  }
  const nameOf = (b) => b.src?.match(/([\w-]+)\.jpg$/)[1] ?? b;
  const used = { trade: [], release: [] };
  for (let n = 0; n < 12; n++) {
    await bars({ sub: 'preview' });
    const row = drawn.at(-1).d.bars;
    assert.deepEqual(row.map((b) => b.type), ['signup', 'draft', 'sign', 'trade', 'release']);
    for (const b of row) assert.ok(GROUPS[b.type].includes(nameOf(b.background)), `${b.type} ${nameOf(b.background)}`);
    for (const t of Object.keys(used)) used[t].push(nameOf(row.find((b) => b.type === t).background));
  }
  for (const list of Object.values(used)) list.forEach((x, n) => assert.notEqual(x, list[n - 1]));
  assert.equal(sent.length, 0);
});

test('an old setting from before the groups still turns bars on', async () => {
  const now = await settings.get('move_bars');
  await settings.set('move_bars', { on: true, signups: true, look: 'playbook', looks: { trade: 'away' } });
  assert.deepEqual(await settings.moveBars(), { on: true, signups: true, groups: {} });
  await settings.set('move_bars', now);
});

test('staff add, remove and reset backgrounds, with their own pictures recolored unless they say not to', async () => {
  assert.match((await bars({ sub: 'add', move: 'trade', background: 'confetti' })).said, /pick from: Playbook, Swap arrows, Split, Field from above, Confetti/);
  assert.deepEqual((await shown('trade')).at(-1), 'confetti');
  assert.equal((await shown('sign')).length, 4); // the other groups stay as they were
  assert.match((await bars({ sub: 'add', move: 'trade', background: 'confetti' })).said, /already use/);
  await bars({ sub: 'remove', move: 'trade', background: 'field from above' });
  assert.deepEqual(await shown('trade'), ['playbook', 'swap', 'split', 'confetti']);

  const srv = http.createServer((_q, r) => r.end('PICTURE')).listen(0);
  await new Promise((r) => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/bg.png`;
  assert.match((await bars({ sub: 'add', move: 'trade', image: { url, size: 9, contentType: 'text/html' } })).said, /PNG/);
  assert.match((await bars({ sub: 'add', move: 'trade', image: { url, size: 9e6, contentType: 'image/png' } })).said, /4 MB/);
  await bars({ sub: 'add', move: 'trade', image: { url, size: 7, contentType: 'image/png' } });
  await bars({ sub: 'add', move: 'trade', keep_colors: true, image: { url, size: 7, contentType: 'image/png' } });
  const src = `data:image/png;base64,${Buffer.from('PICTURE').toString('base64')}`;
  assert.deepEqual((await shown('trade')).slice(-2), [{ src, recolor: true }, { src, recolor: false }]);
  // Clearing out the cache never takes staff's pictures with it.
  const old = path.join(media.dir, 'games');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'x.png'), 'x');
  pruneCache(media.dir, 0);
  assert.equal(fs.existsSync(old), false);
  assert.equal((await shown('trade')).length, 6);
  const saved = () => fs.readdirSync(path.join(media.dir, 'bar-backgrounds')).length;
  assert.equal(saved(), 2);
  await bars({ sub: 'remove', move: 'trade', background: 'Your picture 1' });
  assert.equal(saved(), 1);
  assert.match((await bars({ sub: 'status' })).said, /\*\*Trades\*\*: Playbook, Swap arrows, Split, Confetti, Your picture 1 \(own colors\)/);
  srv.close();
  await bars({ sub: 'reset' });
  assert.equal(saved(), 0);
  assert.equal((await shown('trade')).length, 4);
  for (const b of ['swap', 'split', 'overhead']) await bars({ sub: 'remove', move: 'trade', background: b });
  assert.match((await bars({ sub: 'remove', move: 'trade', background: 'playbook' })).said, /only background/);
  await bars({ sub: 'reset', move: 'trade' });
  assert.equal(sent.length, 0);
});

test('FBL starts with bars on, once: only if it can post and draw, and never over what staff chose', async () => {
  const cfg = { leagueShort: 'FBL', transactionsChannelId: 'transactions' };
  const c = { ...client, channels: { fetch: async (id) => ({ ...channel(id), guild: { members: { me: {} } } }) } };
  const go = (over = {}) => setUpBars(c, { settings, media, league, cfg: { ...cfg, ...over }, logger: quiet });
  await db('bot_settings').where({ key: 'move_bars' }).del();
  await go({ leagueShort: 'PHA' });
  assert.equal(await settings.get('move_bars'), null);
  canAttach = false;
  await go();
  assert.equal(barsStatus(), 'off: needs Attach Files');
  canAttach = true;
  fail = true;
  await go();
  assert.match(barsStatus(), /couldn't draw/);
  assert.equal(await settings.get('move_bars'), null);
  fail = false;
  await go();
  assert.equal(barsStatus(), 'on, just set up');
  assert.deepEqual(await settings.get('move_bars'), { on: true, signups: true });
  await go();
  assert.equal(barsStatus(), 'on');
  fail = true;
  await go();
  assert.equal(barsStatus(), "on, but it can't draw");
  fail = false;
  await go();
  assert.equal(barsStatus(), 'on');
  await settings.setMoveBars({ on: false });
  await go();
  assert.equal(barsStatus(), 'off');
  assert.equal((await settings.moveBars()).on, false);
  assert.equal(sent.length, 0);
});

test('a sign-up sample looks like the real one: no team, so FBL colors', async () => {
  await bars({ sub: 'preview', move: 'signup' });
  assert.ok(drawn[0].d.bars.every((b) => b.type === 'signup' && b.team === null));
  drawn = [];
  await bars({ sub: 'preview' });
  assert.deepEqual(drawn[0].d.bars.filter((b) => !b.team).map((b) => b.type), ['signup']);
});

test('the memory report reads what the host gives and never breaks /health', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-mem-'));
  fs.writeFileSync(path.join(dir, 'memory.max'), '1000000000\n');
  fs.writeFileSync(path.join(dir, 'memory.high'), 'max\n');
  const { server, ...m } = memoryDetail(dir);
  assert.deepEqual(m, { max: 954, high: null, used: null, peak: null });
  assert.ok(server > 0);
  // Railway's soft limit is lower than what the plan gives. Only the hard one decides if there's room for pictures.
  fs.writeFileSync(path.join(dir, 'memory.high'), '456130560\n');
  assert.equal(memoryDetail(dir).high, 435);
  assert.equal(memoryLimitMb(memoryDetail(dir)), 954);
  fs.rmSync(dir, { recursive: true });
});
