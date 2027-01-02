// #game-times: changed times, the day's games, the post before a game with its ping, and the one at tip-off.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createSettings } from '../src/settings.js';
import { createReminders, gameTimesOn } from '../src/reminders.js';
import { config } from '../src/config.js';
import { wireOfficeEvents } from '../src/bot/office-bot.js';
import { handleGameTimes } from '../src/bot/reminder-commands.js';

const MIN = 60_000, HOUR = 60 * MIN;
const T0 = Date.parse('2027-02-05T14:00:00Z'); // Friday 9 AM in league time
const staff = { staff: true };
const saved = {};
const drawn = [];
let db, league, office, settings, reminders, posts, edits, clock, broken;
const channel = (id) => ({
  id, isTextBased: () => true, guild: { roles: { cache: [] }, members: { me: {} } }, permissionsFor: () => ({ has: () => true }),
  send: async (m) => { posts.push({ channel: id, ...m }); return { id: `m${posts.length}` }; },
  messages: { fetch: async (mid) => ({ edit: async (m) => edits.push({ id: mid, ...m }) }) },
});
const client = { channels: { fetch: async (id) => channel(id) } };
const settle = () => new Promise((r) => setTimeout(r, 50));
const run = async (sub, opts = {}) => {
  const i = { last: null, guild: { members: { me: {} } }, channel: channel('here'), member: { permissions: { has: () => true } }, options: { getSubcommand: () => sub, getChannel: () => channel(opts.channel), getInteger: (n) => opts[n] ?? null, getBoolean: (n) => opts[n] ?? null }, deferReply: async () => {}, reply: async (m) => (i.last = m), editReply: async (m) => (i.last = m) };
  await handleGameTimes(i, { reminders, settings });
  return i.last;
};
const add = async (home, away, at) => { const g = await office.scheduleGame({ home, away, startsAt: at, actor: staff }); await settle(); return g; };

before(() => { for (const k of ['scheduleChannelId', 'resultsChannelIds']) saved[k] = config[k]; Object.assign(config, { scheduleChannelId: 'schedule', resultsChannelIds: ['league-games'] }); });
after(async () => { reminders.stop(); await db.destroy(); Object.assign(config, saved); });
beforeEach(async () => {
  reminders?.stop();
  await db?.destroy();
  db = await freshDb();
  clock = T0; posts = []; edits = []; broken = false;
  const now = () => clock;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  for (const [i, code] of ['PHI', 'TOR', 'NOR', 'KYO'].entries()) {
    await db('teams').insert({ code, slug: code, name: `Team ${code}`, abbreviation: code, active: true });
    await db('roster').insert({ season: 31, team: code, player_name: `P_${code}`, player_key: `p_${code}`.toLowerCase(), roblox_user_id: String(i + 1), role: 'P', joined_at: T0 });
    await db('account_links').insert({ roblox_user_id: String(i + 1), roblox_username: `P_${code}`, discord_user_id: `d${code}`, link_type: 'main', linked_at: T0 });
  }
  league = createLeague(db, { now, resolveNames: null });
  const linking = createLinking(db, { now });
  office = createOffice(db, league, linking, { now });
  settings = createSettings(db);
  const media = { storylines: { matchup: async (g) => g }, renderMatchup: async (m, t) => { drawn.push(m.started); if (broken) throw new Error('no browser'); return `/tmp/${t}.png`; } };
  reminders = createReminders({ db, league, linking, settings, media, logger: { log() {}, warn() {} }, now });
  wireOfficeEvents(client, { office, league, linking, gameTimes: async () => (await settings.gameTimes()).channel, logger: { log() {}, warn() {} } });
  reminders.start(client, { office, everyMs: 1e9 });
});

test('changes go to #schedule until a channel is picked, then to #game-times', async () => {
  const g = await add('PHI', 'TOR', T0 + 48 * HOUR);
  await office.rescheduleGame({ id: g.id, startsAt: T0 + 50 * HOUR, actor: staff }); await settle();
  assert.deepEqual(posts.map((p) => p.channel), ['schedule', 'schedule']);
  await run('on', { channel: 'times' });
  posts = [];
  await office.rescheduleGame({ id: g.id, startsAt: T0 + 52 * HOUR, actor: staff });
  await office.postponeGame({ id: g.id, actor: staff });
  await office.cancelGame({ id: g.id, actor: staff });
  await add('PHI', 'NOR', T0 + 60 * HOUR);
  assert.deepEqual(posts.map((p) => p.channel), ['times', 'times', 'times', 'schedule']);
});

test('starting soon: once, minutes before, with the graphic and a ping for the two teams only', async () => {
  const g = await add('PHI', 'TOR', T0 + 11 * HOUR);
  await run('on', { channel: 'times' });
  posts = [];
  clock = g.startsAt - 16 * MIN;
  await reminders.tick();
  posts = [];
  clock = g.startsAt - 15 * MIN;
  await reminders.tick(); await reminders.tick();
  assert.equal(posts.length, 1);
  assert.match(posts[0].content, /STARTING SOON.*Team TOR @ Team PHI/);
  assert.equal(posts[0].files[0].name, 'tipoff.png');
  assert.deepEqual(posts[0].allowedMentions, { parse: [], roles: [], users: ['dTOR', 'dPHI'] });
  await office.rescheduleGame({ id: g.id, startsAt: g.startsAt + HOUR, actor: staff }); await settle();
  assert.match(edits[0].content, /moved/);
  posts = [];
  clock = g.startsAt + 50 * MIN;
  await reminders.tick();
  assert.equal(posts.length, 1, 'a moved game gets a new post');
});

test('pings can be off, and a failed graphic still posts', async () => {
  const g = await add('PHI', 'TOR', T0 + 30 * MIN);
  await run('on', { channel: 'times', ping: false });
  broken = true; posts = [];
  clock = g.startsAt - 10 * MIN;
  await reminders.tick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].files, undefined);
  assert.deepEqual(posts[0].allowedMentions, { parse: [], roles: [], users: [] });
  assert.doesNotMatch(posts[0].content, /<@/);
});

test("the day's games are listed once, from 10 AM", async () => {
  await add('PHI', 'TOR', T0 + 11 * HOUR);
  await add('NOR', 'KYO', T0 + 20 * HOUR); // after midnight, so tomorrow
  await run('on', { channel: 'times' });
  posts = [];
  await reminders.tick();
  assert.equal(posts.length, 0);
  clock = T0 + HOUR;
  await reminders.tick(); await reminders.tick();
  assert.equal(posts.length, 1);
  assert.match(posts[0].embeds[0].data.description, /Team PHI/);
  assert.doesNotMatch(posts[0].embeds[0].data.description, /Team NOR/);
});

test('quiet when off, in a test season, and for hidden or postponed games', async () => {
  const g = await add('PHI', 'TOR', T0 + 10 * MIN);
  posts = [];
  await reminders.tick();
  assert.equal(posts.length, 0);
  await run('on', { channel: 'times' });
  for (const status of ['planned', 'postponed']) {
    await db('games').update({ status });
    await reminders.tick();
  }
  await db('games').update({ status: 'scheduled' });
  await db('seasons').update({ is_test: true });
  await reminders.tick();
  assert.equal(posts.length, 0);
  assert.match((await run('on', { channel: 'league-games' })).content, /posts results/);
  assert.deepEqual((await run('preview')).allowedMentions, { parse: [] });
  await run('off');
  assert.equal((await settings.gameTimes()).channel, '');
  assert.ok(g);
});

test('tip-off: a second graphic when the game starts, once and without a ping', async () => {
  const g = await add('PHI', 'TOR', T0 + 30 * MIN);
  await run('on', { channel: 'times' });
  await reminders.tick();
  clock = g.startsAt - 15 * MIN;
  await reminders.tick();
  posts = []; drawn.length = 0;
  clock = g.startsAt - 1;
  await reminders.tick();
  assert.equal(posts.length, 0);
  clock = g.startsAt + 20_000;
  await reminders.tick(); await reminders.tick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].content, '**TIP-OFF** · Team TOR @ Team PHI');
  assert.equal(posts[0].files.length, 1);
  assert.deepEqual([drawn, posts[0].allowedMentions], [[true], { parse: [], roles: [], users: [] }]);
  // The arena then restamps the same game: still one post.
  await league.startGame({ id: g.id, home: 'PHI', away: 'TOR' });
  await reminders.tick();
  assert.equal(posts.length, 1);
  assert.equal(gameTimesOn(), true);
});

test('tip-off: a game the arena starts early gets it then, one off the schedule never does', async () => {
  const g = await add('PHI', 'TOR', T0 + 30 * MIN);
  await run('on', { channel: 'times' });
  clock = g.startsAt - 10 * MIN;
  await reminders.tick();
  posts = [];
  clock = g.startsAt - 5 * MIN;
  await league.startGame({ id: g.id, home: 'PHI', away: 'TOR' });
  await league.startGame({ id: 'test-arena', home: 'NOR', away: 'KYO' });
  await reminders.tick();
  clock = g.startsAt + MIN;
  await reminders.tick();
  assert.deepEqual(posts.map((p) => p.content), ['**TIP-OFF** · Team TOR @ Team PHI']);
});

test('tip-off: not when turned off, late after a restart, or for a game that was postponed or played', async () => {
  const g = await add('PHI', 'TOR', T0 + 30 * MIN);
  await run('on', { channel: 'times', at_tipoff: false });
  posts = [];
  clock = g.startsAt + MIN;
  await reminders.tick();
  assert.equal(posts.length, 0);
  assert.match((await run('on', { channel: 'times', at_tipoff: true })).content, /and a graphic at tip-off/);
  await db('games').update({ status: 'postponed' });
  await reminders.tick();
  await db('games').update({ status: 'final' });
  await reminders.tick();
  await db('games').update({ status: 'scheduled' });
  clock = g.startsAt + 11 * MIN;
  await reminders.tick();
  assert.equal(posts.length, 0);
});

test('every change two teams agree on goes to #game-times; planned games stay in #schedule', async () => {
  for (const [i, code] of ['PHI', 'TOR'].entries()) await office.setOwner({ team: code, robloxUserId: String(i + 1) });
  const [phi, tor] = [{ robloxUserId: '1' }, { robloxUserId: '2' }];
  await run('on', { channel: 'times' });
  const g = await add('PHI', 'TOR', T0 + 48 * HOUR);
  const agree = async (o) => { await office.answerOffer({ id: o.id, accept: true, actor: tor }); await settle(); };
  await agree(await office.offerMove({ gameId: g.id, at: T0 + 50 * HOUR, team: 'PHI', actor: phi }));
  await agree(await office.offerMove({ gameId: g.id, postpone: true, team: 'PHI', actor: phi }));
  await agree(await office.offerMove({ gameId: g.id, at: T0 + 52 * HOUR, team: 'PHI', actor: phi }));
  await agree(await office.offerGame({ team: 'PHI', toTeam: 'TOR', at: T0 + 80 * HOUR, actor: phi }));
  assert.deepEqual(posts.map((p) => [p.channel, p.embeds[0].data.author.name.split('·')[1].trim()]), [['schedule', 'GAME SCHEDULED'], ['times', 'GAME MOVED'], ['times', 'GAME POSTPONED'], ['times', 'GAME MOVED'], ['times', 'GAME AGREED']]);
});
