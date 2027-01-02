// What the bot posts and where: score graphics, draft cards and the dev log are off until staff turn them on.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PermissionFlagsBits } from 'discord.js';
import { freshDb } from './helpers.js';
import { importLeague } from '../src/db/import-league.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createDraft } from '../src/draft.js';
import { createMedia, wireMedia } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { config } from '../src/config.js';
import { postPlainPick, wireOfficeEvents } from '../src/bot/office-bot.js';
import { handlePosts, handleDraftPool } from '../src/bot/post-commands.js';
import { handleDevlog, handleDevlogButton, handleDevlogText, preparedEntries } from '../src/bot/devlog.js';
import { createHub } from '../src/hub.js';
import { createSignups } from '../src/signups.js';
import { handleSignups } from '../src/bot/signup-commands.js';
import { ingestMessage } from '../src/bot/results-watch.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const settle = () => new Promise((r) => setTimeout(r, 80));
const posted = async (n) => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise((r) => setTimeout(r, 30)); await settle(); };
const quiet = { log() {}, warn() {}, error() {} };
const saved = {};
let db, league, linking, office, settings, draft, media, renderFails = false;
let sent = [];
const channel = (id, { files = true } = {}) => ({
  id,
  isTextBased: () => true,
  permissionsFor: () => ({ has: (bit) => files || bit !== PermissionFlagsBits.AttachFiles }),
  send: async (m) => (sent.push({ id, m }), { url: `https://discord.test/${id}` }),
});
const client = { user: { id: 'bot' }, channels: { fetch: async (id) => channel(id) }, users: { fetch: async () => { throw new Error('no DMs'); } } };

function command(opts = {}, { staff = true } = {}) {
  const i = {
    commandName: 'posts',
    client,
    customId: opts.customId,
    user: { id: opts.user ?? '42' },
    guild: { members: { me: {} } },
    member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    options: { getSubcommand: () => opts.sub, getString: (n) => opts[n] ?? null, getChannel: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null },
    fields: { getTextInputValue: () => opts.text },
    isFromMessage: () => true,
    deferReply: async () => {},
    reply: async (m) => (i.said = m),
    editReply: async (m) => (i.said = typeof m === 'string' ? { content: m } : m),
    update: async (m) => (i.updated = m),
    showModal: async (m) => (i.modal = m.toJSON()),
  };
  return i;
}
const run = async (fn, opts, o) => {
  const i = command(opts, o);
  await fn(i, { settings, media, db });
  return i;
};

before(async () => {
  for (const k of ['transactionsChannelId', 'mediaChannelId', 'mediaDraftChannelId', 'mediaDraftRounds', 'resultsChannelIds']) saved[k] = config[k];
  Object.assign(config, { transactionsChannelId: 'transactions', mediaChannelId: '', mediaDraftChannelId: '', mediaDraftRounds: 0, resultsChannelIds: ['league-games'] });
  db = await freshDb();
  await db('draft_picks').del();
  await db('bot_settings').del();
  await db('signups').del();
  await importLeague(db, seed('league.json'), { live: seed('live.json'), log() {} });
  league = createLeague(db, { resolveNames: null });
  linking = createLinking(db);
  office = createOffice(db, league, linking);
  settings = createSettings(db);
  draft = createDraft({ db, league, office, settings });
  const renderer = { render: async (_t, _d, out) => { if (renderFails) throw new Error('no browser'); fs.writeFileSync(out, 'png'); } };
  media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-posts-')), renderer, logger: quiet });
  wireOfficeEvents(client, { office, league, linking, settings, logger: quiet });
  wireMedia(client, { office, league, db, media, settings, logger: quiet, plainPick: (ev) => postPlainPick(client, ev) });
});
after(async () => {
  Object.assign(config, saved);
  fs.rmSync(media.dir, { recursive: true, force: true });
  await db.destroy();
});

test('graphics stay off until staff pick a channel, and never double the scores in #league-games', async () => {
  const gameId = (await db('games').where({ status: 'final' }).first()).id;
  office.events.emit('final', { gameId, created: true });
  await settle();
  assert.equal(sent.length, 0);

  assert.match((await run(handlePosts, { sub: 'on', what: 'recaps', channel: channel('recaps') }, { staff: false })).said.content, /^Only /);
  assert.match((await run(handlePosts, { sub: 'on', what: 'recaps', channel: channel('league-games') })).said.content, /twice/);
  assert.match((await run(handlePosts, { sub: 'on', what: 'recaps', channel: channel('recaps', { files: false }) })).said.content, /Give me Attach Files/);
  assert.equal(await settings.channel('recaps'), '');

  await run(handlePosts, { sub: 'on', what: 'recaps', channel: channel('recaps') });
  office.events.emit('final', { gameId, created: true, backfill: true });
  office.events.emit('final', { gameId, created: true });
  await settle();
  assert.deepEqual(sent.map((s) => s.id), ['recaps']);
  assert.equal(await settings.channel('picks'), ''); // turning recaps on leaves draft cards off

  // Off in Discord wins over the environment variable.
  config.mediaChannelId = 'from-env';
  await run(handlePosts, { sub: 'off', what: 'recaps' });
  assert.equal(await settings.channel('recaps'), '');
  config.mediaChannelId = '';
});

test('preview shows the newest game only to the person asking', async () => {
  sent = [];
  const i = await run(handlePosts, { sub: 'preview', what: 'recaps' });
  assert.match(i.said.content, /FINAL/);
  assert.equal(i.said.files.length, 3);
  assert.match((await run(handlePosts, { sub: 'preview', what: 'picks' })).said.content, /No draft picks/);
  assert.equal(sent.length, 0);
});

test('the bot never reads its own recap back in as a result', async () => {
  let calls = 0;
  const embeds = [{ title: 'x', description: 'Final: Toronto Wizards 3 - 1 Phoenix Prophecy', footer: { text: 'Game ID 20261231-010101-aaaaaa' }, fields: [] }];
  const fake = { ingestResult: async () => (calls++, { id: 'x', kept: true }), currentSeason: async () => ({ number: 0 }) };
  assert.equal(await ingestMessage({ author: { id: 'bot' }, client, embeds }, fake, quiet), 0);
  assert.equal(calls, 0);
});

test('a draft pick is announced once: plain, or as a card in the same channel, or plain again if the card fails', async () => {
  const [a, b, c] = (await draft.view()).prospects;
  const pick = (p, overall) => draft.pick({ user: '1', staff: true, override: true, overall, round: 1, teamId: 'TOR', playerId: p.id, name: p.name });
  sent = [];
  await pick(a, 1);
  await posted(1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.embeds[0].data.title, /Pick 1:/);

  await run(handlePosts, { sub: 'on', what: 'picks', channel: channel('transactions') });
  sent = [];
  await pick(b, 2);
  await posted(1);
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.content, /Round 1, pick 2/);

  renderFails = true;
  sent = [];
  await pick(c, 3);
  await posted(1);
  renderFails = false;
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.embeds[0].data.title, /Pick 3:/);
  await run(handlePosts, { sub: 'off', what: 'picks' });
});

test('staff can limit the draft to linked players and open it again', async () => {
  const open = await draft.view();
  assert.equal(open.pool, 'any');
  const guest = open.prospects.find((p) => !p.registered);
  assert.ok(guest);
  await run(handleDraftPool, { who: 'linked' }, { staff: false });
  assert.equal(await settings.draftPool(), 'any');
  await run(handleDraftPool, { who: 'linked' });

  const { code } = await linking.issueCode({ robloxUserId: '900002', robloxUsername: 'Linked_Guy' });
  await linking.redeemCode({ discordUserId: '100000000000000002', discordUsername: 'linked', code });
  const closed = await draft.view();
  assert.equal(closed.pool, 'linked');
  assert.deepEqual(closed.prospects.map((p) => p.name), ['Linked_Guy']);
  const body = (p, overall) => ({ user: '1', staff: true, override: true, overall, round: 1, teamId: 'TOR', playerId: p.id, name: p.name });
  await assert.rejects(draft.pick(body(guest, 4)), (e) => e.code === 'not_linked');
  assert.equal((await draft.pick(body({ id: '900002', name: 'Linked_Guy' }, 4))).already, false);
  await run(handleDraftPool, { who: 'any' });
  assert.equal((await draft.pick(body(guest, 5))).already, false);
  await settle();
});

test('the dev log posts only what staff have seen, once, after they press the button', async () => {
  const entries = new Map([[2, 'Second entry']]);
  const log = (opts, o) => { const i = command(opts, o); return handleDevlog(i, { settings, entries }).then(() => i); };
  const press = async (customId, opts = {}) => { const i = command({ customId, ...opts }); await handleDevlogButton(i, { settings }); return i; };
  sent = [];
  assert.match((await log({}, { staff: false })).said.content, /^Only /);
  assert.match((await log({})).said.content, /No dev log channel/);
  await press('devlog:post');
  assert.equal(sent.length, 0); // no channel yet

  const shown = await log({ channel: channel('game-update-log') });
  assert.equal(shown.said.embeds[0].data.title, 'Dev Log #2');
  assert.equal(sent.length, 0);
  const edit = await press('devlog:edit');
  assert.equal(edit.modal.components[0].components[0].value, 'Second entry');
  const typed = command({ text: 'Better words' });
  await handleDevlogText(typed, { settings });
  assert.equal(typed.updated.embeds[0].data.description, 'Better words');
  await press('devlog:post');
  await press('devlog:post');
  assert.deepEqual(sent.map((s) => [s.id, s.m.embeds[0].data.title, s.m.embeds[0].data.description]), [['game-update-log', 'Dev Log #2', 'Better words']]);

  // Nothing prepared for #3, so it opens an empty box to write in.
  assert.equal((await log({})).modal.title, 'Dev Log #3');
  assert.ok(preparedEntries().get(2).length < 4000);
});

test('signups: closed until staff open them, one per account, and closing makes them the draft pool', async () => {
  const signups = createSignups({ db, settings });
  const hub = createHub({ db, league, office, linking, signups });
  const staff = async (opts, o) => { const i = command(opts, o); await handleSignups(i, { signups, settings, league, db }); return i.said; };
  const join = (user, name, more = {}) => hub.act({ user, action: 'signup', name, position: 'Offense', experience: 'New', ...more });
  const rosters = await db('roster').count({ c: '*' }).first();

  const link = (id, name, type = 'main') => db('account_links').insert({ roblox_user_id: id, roblox_username: name, discord_user_id: `d${id}`, link_type: type, linked_at: 1 }).onConflict('roblox_user_id').merge();
  for (const [id, name] of [['910001', 'Brand_New'], ['910002', 'Someone'], ['910003', 'Leaving_Soon'], ['26400141', 'GoatedErik']]) await link(id, name);
  await link('910004', 'An_Alt', 'alt');
  await assert.rejects(join('910001', 'Brand_New'), (e) => e.code === 'signups_closed');
  assert.match((await staff({ sub: 'open' }, { staff: false })).content, /^Only /);
  await staff({ sub: 'open' });
  assert.match(await join('910001', 'Brand_New', { note: ' hi  there ' }), /signed up for Season 1/);
  assert.match(await join('910001', 'Brand_New', { position: 'Goalkeeper' }), /updated/);
  await assert.rejects(join('910002', 'Someone', { position: 'Striker' }), (e) => e.code === 'bad_request');
  await assert.rejects(join('910002', 'Someone', { experience: undefined }), (e) => e.code === 'bad_request');
  await assert.rejects(join('910002', 'Someone', { note: 'x'.repeat(101) }), (e) => e.code === 'bad_request');
  await assert.rejects(join('910005', 'Not_Linked'), (e) => e.code === 'not_linked');
  await assert.rejects(join('910004', 'An_Alt'), /alt account/);
  // Owning a team now, in the test season, doesn't keep anyone out of the next one.
  assert.match(await join('26400141', 'GoatedErik', { position: 'Fielder' }), /signed up/);
  assert.match(await hub.act({ user: '26400141', action: 'signup_withdraw' }), /no longer/);

  const spot = await db('roster').where({ season: 0 }).whereNull('left_at').whereNotNull('roblox_user_id').whereNotIn('roblox_user_id', db('teams').whereNotNull('owner_roblox_id').select('owner_roblox_id')).first();
  await link(String(spot.roblox_user_id), spot.player_name);
  await join(spot.roblox_user_id, spot.player_name);
  await join('910003', 'Leaving_Soon');
  assert.match(await hub.act({ user: '910003', action: 'signup_withdraw' }), /no longer/);

  const { signup } = await hub.view('910001');
  assert.deepEqual([signup.open, signup.season, signup.count, signup.blocked, signup.mine.position, signup.mine.note], [true, 'Season 1', 2, null, 'Goalkeeper', null]);
  assert.ok(signup.players.every((p) => !('note' in p)));
  assert.equal((await hub.view('26400141')).signup.blocked, null);
  assert.match((await hub.view('910004')).signup.blocked, /alt account/);
  assert.equal((await draft.view()).pool, 'any');

  assert.match((await staff({ sub: 'list' })).content, /2 players\. 1 can't be drafted yet/);
  assert.match((await staff({ sub: 'close' })).content, /closed with 2 players\. Only they can be drafted/);
  const v = await draft.view();
  assert.deepEqual(v.prospects.map((p) => [p.name, p.position, p.experience]), [['Brand_New', 'Goalkeeper', 'New']]);
  const body = (id, name) => ({ user: '1', staff: true, override: true, overall: 6, round: 1, teamId: 'TOR', playerId: id, name });
  await assert.rejects(draft.pick(body('910009', 'Not_Signed')), (e) => e.code === 'not_signed_up');
  assert.equal((await db('roster').count({ c: '*' }).first()).c, rosters.c); // signing up never touches a roster
  assert.equal((await draft.pick(body('910001', 'Brand_New'))).already, false);
  assert.equal((await draft.pick(body('910001', 'Brand_New'))).already, true);
  await settle();

  // A new season name starts an empty list, and closing an empty one leaves the draft pool alone.
  await staff({ sub: 'open', season: 'Season 2' });
  assert.equal((await hub.view('1')).signup.count, 0);
  await run(handleDraftPool, { who: 'any' });
  await staff({ sub: 'close' });
  assert.equal(await settings.draftPool(), 'any');
});
