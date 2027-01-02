// /schedule build and /reminders from the Discord side: drafts, publishing, clearing, pings and check-ins.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createSettings } from '../src/settings.js';
import { createSeasonSchedule } from '../src/season-schedule.js';
import { createReminders } from '../src/reminders.js';
import { config } from '../src/config.js';
import { wireOfficeEvents } from '../src/bot/office-bot.js';
import { handleSeasonBuild, handleSeasonButton } from '../src/bot/season-builder.js';
import { handleReminders, handleCheckinButton } from '../src/bot/reminder-commands.js';

const MIN = 60_000, HOUR = 60 * MIN;
const T0 = Date.parse('2027-02-01T17:00:00Z'); // Monday noon in league time
const quiet = { log() {}, warn() {}, error() {} };
const NAMES = { PHI: 'Philadelphia Phantoms', TOR: 'Toronto Wizards', NOR: 'Northern Nightmares', KYO: 'Kyoto Kitsune', NYK: 'New York Knights' };
const saved = {};
let db, league, linking, office, settings, maker, reminders, posts, edits, clock, roles, failSends;

const channel = (id) => ({
  id,
  isTextBased: () => true,
  guild: { roles: { cache: roles }, members: { me: {} } },
  permissionsFor: () => ({ has: () => false }),
  send: async (m) => { if (failSends) throw new Error('no access'); posts.push({ channel: id, ...m }); return { id: `m${posts.length}` }; },
  messages: { fetch: async (mid) => ({ edit: async (m) => edits.push({ id: mid, ...m }) }) },
});
const client = Object.assign(new EventEmitter(), { channels: { fetch: async (id) => channel(id) } });
const settle = () => new Promise((r) => setTimeout(r, 60));
const staffMember = { permissions: { has: () => false }, roles: { cache: [] } };

/** A stand-in for a slash command or a button press. out.last is what the person sees. */
function interaction({ sub, opts = {}, customId, staff = true, user = '1' }) {
  const out = { last: null, private: false };
  const show = (m) => { out.last = typeof m === 'string' ? { content: m } : m; if (m?.flags) out.private = true; };
  return Object.assign(out, {
    customId,
    user: { id: user },
    guild: { members: { me: {} } },
    channel: channel('here'),
    member: staff ? { ...staffMember, roles: { cache: [{ name: config.transactionRoleNames[0] }] } } : staffMember,
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null, getChannel: (n) => opts[n] ?? null },
    deferReply: async (m) => { out.private = !!m?.flags; },
    deferUpdate: async () => {},
    reply: async (m) => show(m),
    editReply: async (m) => show(m),
    followUp: async (m) => show(m),
  });
}
const build = async (opts, more = {}) => { const i = interaction({ sub: 'build', opts: { start: '2027-02-05', nights: 'Fri 8pm', ...opts }, ...more }); await handleSeasonBuild(i, { seasonSchedule: maker, league }); return i; };
const press = async (customId, more = {}) => { const i = interaction({ customId, ...more }); await handleSeasonButton(i, { seasonSchedule: maker, league }); await settle(); return i; };
const buttonsOf = (i) => i.last.components[0].components.map((b) => b.data.custom_id);
const count = async () => Number((await db('games').count({ c: '*' }).first()).c);
const checkin = async (user, g, said, at = g.startsAt) => { const i = interaction({ customId: `checkin:${g.id}:${at}:${said}`, user, staff: false }); await handleCheckinButton(i, { reminders }); return i.last.content; };

before(() => { for (const k of ['scheduleChannelId', 'resultsChannelIds']) saved[k] = config[k]; Object.assign(config, { scheduleChannelId: 'schedule', resultsChannelIds: ['league-games'] }); });
after(async () => { reminders?.stop(); await db?.destroy(); Object.assign(config, saved); });
beforeEach(async () => {
  reminders?.stop();
  await db?.destroy();
  db = await freshDb();
  clock = T0; posts = []; edits = []; roles = []; failSends = false;
  const now = () => clock;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  let n = 0;
  for (const [code, name] of Object.entries(NAMES)) {
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true });
    for (let p = 1; p <= 4; p++) {
      n++;
      await db('roster').insert({ season: 31, team: code, player_name: `${code}_${p}`, player_key: `${code}_${p}`.toLowerCase(), roblox_user_id: String(n), role: 'P', joined_at: T0 });
      // The fourth player on each team never linked.
      if (p < 4) await db('account_links').insert({ roblox_user_id: String(n), roblox_username: `${code}_${p}`, discord_user_id: `d${code}${p}`, link_type: 'main', linked_at: T0 });
    }
  }
  league = createLeague(db, { now, resolveNames: null });
  linking = createLinking(db, { now });
  office = createOffice(db, league, linking, { now });
  settings = createSettings(db);
  maker = createSeasonSchedule({ db, league, office, settings, now });
  reminders = createReminders({ db, league, linking, settings, logger: quiet, now });
  office.events.removeAllListeners();
  wireOfficeEvents(client, { office, league, linking, logger: quiet });
  reminders.start(client, { office, everyMs: 1e9 });
});

// ---------------------------------------------------------------- the schedule maker
test('a draft is private and adds nothing until a button is pressed', async () => {
  const i = await build({ times_each: 2, per_week: 2 });
  assert.ok(i.private);
  assert.match(i.last.embeds[0].data.title, /Season 1: 20 games/);
  assert.match(i.last.files[0].attachment.toString(), /WEEK 1\nFri, Feb 5\n {2}8:00 PM/);
  assert.equal(await count(), 0);
  assert.equal(posts.length, 0);
});

test('adding without a post stays silent; games have the shape /schedule add gives them', async () => {
  const i = await build({ times_each: 1 });
  const add = buttonsOf(i).find((b) => b.startsWith('season:add'));
  assert.match((await press(add)).last.content, /Added \*\*10 games\*\*/);
  assert.equal(await count(), 10);
  assert.equal(posts.length, 0);
  const made = await db('games').orderBy('starts_at').first();
  const byHand = await office.scheduleGame({ home: made.away, away: made.home, startsAt: Number(made.starts_at), actor: { staff: true } });
  const row = await db('games').where({ id: byHand.id }).first();
  assert.deepEqual(Object.entries(made).map(([k, v]) => [k, typeof v]).filter(([k]) => k !== 'week'), Object.entries(row).map(([k, v]) => [k, typeof v]).filter(([k]) => k !== 'week'));
  assert.equal(made.id.replace(/-.*-/, ''), row.id.replace(/-.*-/, ''));
  assert.match((await press(add)).last.content, /replaced or already used/, 'a second press does nothing');
  assert.equal(await count(), 11);
});

test('two people pressing at once add the season once', async () => {
  const add = buttonsOf(await build({})).find((b) => b.startsWith('season:add'));
  const both = await Promise.all([press(add), press(add)]);
  assert.equal(both.filter((i) => /^Added/.test(i.last.content)).length, 1);
  assert.equal(await count(), 10);
});

test('adding with a post sends one message for the whole season', async () => {
  const i = await build({});
  await press(buttonsOf(i).find((b) => b.startsWith('season:post')));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].channel, 'schedule');
  assert.match(posts[0].embeds[0].data.title, /10 games/);
  assert.deepEqual(posts[0].allowedMentions, { parse: [] });
});

test('teams by code or name, groups, and clear messages for mistakes', async () => {
  const d = await maker.build({ start: '2027-02-05', nights: 'Fri 8pm', teams: 'phi, New York Knights / tor KYO', timesEach: 2, timesOther: 1 });
  assert.deepEqual(d.groups.map((g) => [...g].sort()), [['NYK', 'PHI'], ['KYO', 'TOR']]);
  assert.equal(d.games.length, 8);
  assert.match((await build({ teams: 'PHI XYZ' })).last.content, /no team called "xyz".*KYO/s);
  assert.match((await build({ nights: 'Fri 8' })).last.content, /isn't a time/);
  assert.match((await build({}, { staff: false })).last.content, /^Only/);
});

test('shuffle replaces the draft, discard drops it, and an old one cannot be used', async () => {
  const i = await build({});
  const of = (x, what) => buttonsOf(x).find((b) => b.startsWith(`season:${what}`));
  const add = of(i, 'add'), shuffle = of(i, 'shuffle');
  const again = await press(shuffle);
  assert.notEqual(of(again, 'add'), add);
  assert.match((await press(add)).last.content, /replaced or already used/);
  await press(of(again, 'discard'));
  const open = interaction({ sub: 'draft' });
  await handleSeasonBuild(open, { seasonSchedule: maker, league });
  assert.match(open.last.content, /no draft/);
});

test('a draft from before /new-season is refused, and a test season is pointed out', async () => {
  const add = buttonsOf(await build({})).find((b) => b.startsWith('season:add'));
  await league.startSeason({ name: 'Test', number: 32, test: true });
  assert.match((await press(add)).last.content, /season is now Test/);
  assert.match((await build({})).last.embeds[0].data.fields[0].value, /test season/);
});

test('clear asks first, and keeps played games and games added by hand', async () => {
  await press(buttonsOf(await build({})).find((b) => b.startsWith('season:add')));
  const hand = await office.scheduleGame({ home: 'PHI', away: 'TOR', startsAt: '2027-02-10 20:00', actor: { staff: true } });
  await settle(); posts = [];
  const first = await db('games').whereNot({ id: hand.id }).orderBy('starts_at').first();
  clock = Number(first.starts_at) - MIN;
  await db('games').insert({ ...first, id: 'result', status: 'final', schedule_id: first.id });
  const ask = interaction({ sub: 'clear' });
  await handleSeasonBuild(ask, { seasonSchedule: maker, league });
  assert.match(ask.last.content, /\*\*9 games\*\*/);
  assert.equal(await count(), 12);
  await press('season:clear:no');
  assert.equal(await count(), 12);
  await press('season:clear:yes');
  assert.deepEqual((await db('games').select('id')).map((g) => g.id).sort(), [hand.id, first.id, 'result'].sort());
  assert.equal(posts.length, 0);
});

// ---------------------------------------------------------------- reminders
const on = async (opts = {}) => { const i = interaction({ sub: 'on', opts: { channel: { id: 'pings', permissionsFor: () => ({ has: () => true }) }, ...opts } }); await handleReminders(i, { reminders, settings }); return i.last.content; };
const game = async (at = T0 + 8 * HOUR) => { const g = await office.scheduleGame({ home: 'PHI', away: 'TOR', startsAt: at, actor: { staff: true } }); await settle(); posts = []; return g; };

test('nothing is sent until staff turn it on, or in a test season', async () => {
  await game(T0 + HOUR);
  await reminders.tick();
  assert.equal(posts.length, 0);
  await db('seasons').update({ is_test: true });
  assert.match(await on(), /test season/);
  await reminders.tick();
  assert.equal(posts.length, 0);
});

test('the switch refuses the results channel, missing permissions and a late last call', async () => {
  assert.match(await on({ channel: { id: 'league-games' } }), /posts results/);
  assert.match(await on({ channel: { id: 'x', permissionsFor: () => ({ has: () => false }) } }), /can't post/);
  assert.match(await on({ hours_before: 1, last_call: 60 }), /after the first/);
  assert.equal((await settings.reminders()).on, false);
});

test('one reminder per game, on time, pinging only the two teams', async () => {
  const g = await game();
  await on();
  await reminders.tick();
  assert.equal(posts.length, 0, 'too early');
  clock = g.startsAt - 6 * HOUR;
  await reminders.tick(); await reminders.tick();
  // A restarted bot remembers.
  const again = createReminders({ db, league, linking, settings, logger: quiet, now: () => clock });
  again.start(client, { everyMs: 1e9 }); await again.tick(); again.stop();
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].allowedMentions, { parse: [], roles: [], users: ['dTOR1', 'dTOR2', 'dTOR3', 'dPHI1', 'dPHI2', 'dPHI3'] });
});

test('two copies of the bot during a deploy send one reminder', async () => {
  const g = await game();
  await on();
  clock = g.startsAt - 5 * HOUR;
  const other = createReminders({ db, league, linking, settings, logger: quiet, now: () => clock });
  other.start(client, { everyMs: 1e9 });
  await Promise.all([reminders.tick(), other.tick()]);
  other.stop();
  assert.equal(posts.length, 1);
});

test('pings the team role when it may', async () => {
  roles = [{ id: 'r1', name: NAMES.PHI, mentionable: true }, { id: 'r2', name: NAMES.TOR, mentionable: false }];
  const g = await game();
  await on();
  clock = g.startsAt - HOUR;
  await reminders.tick();
  assert.deepEqual(posts[0].allowedMentions, { parse: [], roles: ['r1'], users: ['dTOR1', 'dTOR2', 'dTOR3'] });
});

test('check-in, last call for those who did not answer, and who did not show', async () => {
  const g = await game();
  await on({ players: 3 });
  clock = g.startsAt - 6 * HOUR;
  await reminders.tick();
  for (const p of ['dPHI1', 'dPHI2', 'dPHI3', 'dTOR1']) assert.match(await checkin(p, g, 'in'), /You're in/);
  assert.match(await checkin('dTOR2', g, 'in'), /You're in/);
  assert.match(await checkin('dTOR2', g, 'out'), /can't make it/);
  assert.match(await checkin('dNYK1', g, 'in'), /either team/);
  assert.match(await checkin('stranger', g, 'in'), /Link your Roblox/);
  const fields = edits.at(-1).embeds[0].data.fields;
  assert.match(fields[0].value, /1 in.*Can't make it: TOR\\_2.*No answer: .*TOR\\_3.*Needs 2 more/s);
  assert.match(fields[1].value, /3 in/);
  clock = g.startsAt - 30 * MIN;
  await reminders.tick(); await reminders.tick();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].allowedMentions.users, ['dTOR3']);
  assert.match(posts[1].content, /Toronto Wizards have 1 in and need 2 more/);
  // Played: PHI_3 said yes and isn't in the box score.
  clock = g.startsAt + HOUR;
  assert.match(await checkin('dTOR3', g, 'in'), /closed/);
  await db('games').insert({ id: 'res', season: 31, home: 'PHI', away: 'TOR', status: 'final', schedule_id: g.id, starts_at: clock, updated_at: clock });
  for (const [id, name, team] of [['1', 'PHI_1', 'PHI'], ['2', 'PHI_2', 'PHI'], ['5', 'TOR_1', 'TOR']]) await db('stat_lines').insert({ game_id: 'res', team, player_name: name, roblox_user_id: id, pos: 'F' });
  const i = interaction({ sub: 'checkins', opts: { game: g.id } });
  await handleReminders(i, { reminders, settings });
  assert.equal(i.last.embeds[0].data.fields[2].value, 'PHI\\_3 (PHI)');
});

test('a moved game closes the old message and asks again; a cancelled one is marked', async () => {
  const g = await game();
  await on();
  clock = g.startsAt - 5 * HOUR;
  await reminders.tick();
  await checkin('dPHI1', g, 'in');
  edits = [];
  const moved = await office.rescheduleGame({ id: g.id, startsAt: g.startsAt + 24 * HOUR, actor: { staff: true } });
  await settle();
  assert.match(edits[0].content, /moved/);
  assert.deepEqual(edits[0].components, []);
  assert.match(await checkin('dPHI1', g, 'in'), /moved to/);
  posts = [];
  await reminders.tick();
  assert.equal(posts.length, 0);
  clock = moved.startsAt - 5 * HOUR;
  await reminders.tick();
  assert.equal(posts.length, 1);
  assert.match(posts[0].embeds[0].data.fields[1].value, /0 in/, 'an old yes does not count for the new time');
  edits = [];
  await office.cancelGame({ id: g.id, actor: { staff: true } });
  await settle();
  assert.match(edits[0].content, /cancelled/);
  assert.match(await checkin('dPHI1', moved, 'in'), /cancelled/);
});

test('a played game is not announced, a late one skips the last call, and a failed send is retried', async () => {
  const g = await game(T0 + 20 * MIN);
  await on();
  failSends = true;
  await reminders.tick();
  failSends = false;
  await reminders.tick();
  assert.equal(posts.length, 1);
  clock += 5 * MIN;
  await reminders.tick();
  assert.equal(posts.length, 1, 'no last call minutes after the check-in');
  const h = await office.scheduleGame({ home: 'NYK', away: 'KYO', startsAt: clock + HOUR, actor: { staff: true } });
  await settle(); posts = [];
  await db('games').insert({ id: 'early', season: 31, home: 'NYK', away: 'KYO', status: 'final', schedule_id: h.id, starts_at: clock, updated_at: clock });
  await reminders.tick();
  assert.equal(posts.length, 0);
  assert.ok(g);
});
