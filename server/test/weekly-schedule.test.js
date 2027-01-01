// Weekly releases, and teams agreeing on new times: through the hub, /public/live and Discord, with made-up data.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague, scheduleEntryFor } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { createSeasonSchedule } from '../src/season-schedule.js';
import { config } from '../src/config.js';
import { wireOfficeEvents, handleOfferButton, handleSchedule } from '../src/bot/office-bot.js';
import { handleSeasonBuild, handleSeasonButton } from '../src/bot/season-builder.js';
import { gmAutocomplete } from '../src/bot/gm-commands.js';

const HOUR = 3600_000, DAY = 24 * HOUR;
const T0 = Date.parse('2027-02-01T17:00:00Z'); // Monday noon in league time
const et = (s) => Date.parse(`${s}-05:00`);
const NAMES = { PHI: 'Philadelphia Phantoms', TOR: 'Toronto Wizards', NOR: 'Northern Nightmares', KYO: 'Kyoto Kitsune' };
const OWNER = { PHI: '101', TOR: '102', NOR: '103', KYO: '104' };
const staff = { staff: true };
const saved = {};
let db, league, linking, office, hub, settings, maker, clock, posts, dms;

const client = {
  channels: { fetch: async (id) => ({ isTextBased: () => true, send: async (m) => { posts.push({ channel: id, ...m }); return { id: 'm' }; } }) },
  users: { fetch: async (id) => ({ send: async (m) => dms.push({ id, ...m }) }) },
};
const settle = () => new Promise((r) => setTimeout(r, 50));
const view = (code, more) => hub.view(OWNER[code] ?? '999', more);
const act = (code, action, body = {}) => hub.act({ user: OWNER[code], action, ...body });
const fails = (p, why) => assert.rejects(p, (e) => { assert.match(e.message, why); return true; });
function discord({ sub, opts = {}, customId, who = 'staff', fields, message }) {
  const isStaff = who === 'staff';
  const i = {
    customId, message, last: null, modal: null, commandName: 'schedule',
    user: { id: isStaff ? '1' : `d${who}` },
    member: { permissions: { has: () => false }, roles: { cache: isStaff ? [{ name: config.transactionRoleNames[0] }] : [] } },
    fields: { getTextInputValue: () => fields },
    options: { getSubcommand: () => sub, getString: (n) => opts[n] ?? null, getInteger: (n) => opts[n] ?? null, getBoolean: (n) => opts[n] ?? null, getFocused: () => ({ name: 'game', value: '' }) },
    deferReply: async () => {}, deferUpdate: async () => {},
    showModal: async (m) => { i.modal = m.toJSON(); },
    respond: async (m) => { i.last = m; },
  };
  for (const k of ['reply', 'editReply', 'followUp', 'update']) i[k] = async (m) => { i.last = typeof m === 'string' ? { content: m } : m; };
  return i;
}
/** Two weeks, every team once a week, saved hidden. */
async function season() {
  const d = await maker.build({ start: '2027-02-05', nights: 'Fri 8pm', gamesPerTeam: 2 });
  await maker.publish(d.id, { weekly: true, actor: staff });
  await settle();
}
const game = async () => { const g = await office.scheduleGame({ home: 'PHI', away: 'TOR', startsAt: '2027-02-05 20:00', actor: staff }); await settle(); posts = []; return g; };
const row = (id) => db('games').where({ id }).first();

before(() => { saved.ch = config.scheduleChannelId; config.scheduleChannelId = 'schedule'; });
after(async () => { maker.stop(); await db.destroy(); config.scheduleChannelId = saved.ch; });
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = T0; posts = []; dms = [];
  const now = () => clock;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  for (const [code, name] of Object.entries(NAMES)) {
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true, owner_roblox_id: OWNER[code] });
    await db('account_links').insert({ roblox_user_id: OWNER[code], roblox_username: `Owner${code}`, discord_user_id: `d${code}`, link_type: 'main', linked_at: T0 });
  }
  league = createLeague(db, { now, resolveNames: null });
  linking = createLinking(db, { now });
  office = createOffice(db, league, linking, { now });
  hub = createHub({ db, league, office, linking });
  settings = createSettings(db);
  maker = createSeasonSchedule({ db, league, office, settings, now });
  wireOfficeEvents(client, { office, league, linking, logger: { log() {}, warn() {} } });
});

// ---------------------------------------------------------------- weekly release
test('unreleased weeks are nowhere but the staff view', async () => {
  await season();
  assert.equal(posts.length, 0);
  const v = await view('PHI');
  assert.deepEqual([v.schedule, v.postponed, v.nextRelease], [[], [], null]);
  assert.deepEqual((await view('PHI', { staff: true })).schedule, []);
  assert.deepEqual((await league.publicLive()).games, []);
  const list = discord({ sub: 'list', who: 'PHI' });
  await handleSchedule(list, { office, league });
  assert.match(list.last.embeds[0].data.description, /Nothing scheduled/);
  const typing = discord({ who: 'PHI' });
  await gmAutocomplete(typing, { office, league, linking });
  assert.deepEqual(typing.last, []);
  const asStaff = discord({});
  await gmAutocomplete(asStaff, { office, league, linking });
  assert.equal(asStaff.last.length, 4);
  assert.match(asStaff.last[0].name, /not released/);
  const hidden = await db('games').first();
  await fails(act(hidden.home, 'offer_move', { gameId: hidden.id, at: T0 + 9 * DAY }), /not on the schedule/);
});

test('staff release one week by button: one post, and only that week shows', async () => {
  await season();
  const weeks = discord({ sub: 'weeks' });
  await handleSeasonBuild(weeks, { seasonSchedule: maker, league });
  assert.match(weeks.last.embeds[0].data.description, /off\..*Week 1.*2 games.*Week 2/s);
  const [withPost] = weeks.last.components[0].components.map((b) => b.data.custom_id);
  const press = discord({ customId: withPost });
  await handleSeasonButton(press, { seasonSchedule: maker, league });
  await settle();
  assert.match(press.last.content, /Week 1 is out: 2 games/);
  assert.equal(posts.length, 1);
  assert.match(posts[0].embeds[0].data.title, /Week 1/);
  const v = await view('PHI');
  assert.equal(v.schedule.length, 2);
  assert.ok(v.schedule.every((g) => g.week === 1));
  assert.equal((await league.publicLive()).games.length, 2);
  const again = discord({ customId: withPost });
  await handleSeasonButton(again, { seasonSchedule: maker, league });
  assert.match(again.last.content, /already released/);
  const nobody = discord({ customId: 'season:week:31.2', who: 'PHI' });
  await handleSeasonButton(nobody, { seasonSchedule: maker, league });
  assert.match(nobody.last.content, /^Only/);
});

test('automatic release: each week on the chosen day before its games, once', async () => {
  await season();
  const on = discord({ sub: 'auto-release', opts: { when: 'Mon 6pm' } });
  await handleSeasonBuild(on, { seasonSchedule: maker, league });
  assert.match(on.last.content, /come out by themselves/);
  assert.match(on.last.embeds[0].data.description, /Monday 6:00.PM/);
  await maker.tick();
  assert.equal((await maker.hidden()).length, 2);
  clock = et('2027-02-01T18:00:00');
  await Promise.all([maker.tick(), maker.tick()]);
  await settle();
  assert.equal(posts.length, 1);
  const left = await maker.hidden();
  assert.deepEqual(left.map((w) => [w.week, w.at]), [[2, et('2027-02-08T18:00:00')]]);
  assert.deepEqual((await view('PHI')).nextRelease, { week: 2, at: et('2027-02-08T18:00:00') });
  await maker.setAuto('off');
  clock = et('2027-02-09T18:00:00');
  await maker.tick();
  assert.equal((await maker.hidden()).length, 1);
  await fails(maker.setAuto('Mon 6pm 7pm'), /one day and time/);
});

test('staff can change and take back hidden games without anyone hearing', async () => {
  await season();
  const [a, b] = await office.planned();
  await office.rescheduleGame({ id: a.id, startsAt: '2027-02-06 21:00', actor: staff });
  await office.cancelGame({ id: b.id, actor: staff });
  await settle();
  assert.equal(posts.length, 0);
  assert.equal((await row(a.id)).status, 'planned');
  assert.equal((await maker.clear(staff)).length, 3);
});

test('a second part of the season keeps counting weeks', async () => {
  await season();
  const d = await maker.build({ start: '2027-03-05', nights: 'Fri 8pm' });
  await maker.publish(d.id, { weekly: true, actor: staff });
  assert.deepEqual((await maker.hidden()).map((w) => w.week), [1, 2, 3, 4, 5]);
});

// ---------------------------------------------------------------- agreeing on a time
test('offer, other time, other time, accept: as many rounds as they need', async () => {
  const g = await game();
  const t1 = et('2027-02-06T20:00:00'), t2 = et('2027-02-07T15:00:00'), t3 = et('2027-02-07T17:30:00');
  assert.match(await act('TOR', 'offer_move', { gameId: g.id, at: t1 }), /Offered Philadelphia Phantoms/);
  await settle();
  assert.deepEqual(dms.map((d) => d.id), ['dPHI']);
  let o = (await view('PHI')).offers[0];
  assert.ok(o.canAnswer && o.canCounter);
  await fails(act('TOR', 'counter', { offerId: o.id, at: t2 }), /yours to answer/);
  await fails(act('NOR', 'counter', { offerId: o.id, at: t2 }), /yours to answer/);
  await fails(act('PHI', 'counter', { offerId: o.id, at: t1 }), /Accept it instead/);
  await fails(act('PHI', 'counter', { offerId: o.id, at: g.startsAt }), /already is/);
  assert.match(await act('PHI', 'counter', { offerId: o.id, at: t2 }), /instead/);
  await fails(act('PHI', 'answer', { offerId: o.id, accept: true }), /Another time was offered/);
  o = (await view('TOR')).offers[0];
  assert.ok(o.canAnswer);
  assert.match(o.text, /offer Toronto Wizards another time/);
  assert.equal((await view('TOR')).schedule[0].move.at, t2);
  await act('TOR', 'counter', { offerId: o.id, at: t3 });
  o = (await view('PHI')).offers[0];
  assert.match(await act('PHI', 'answer', { offerId: o.id, accept: true }), /moved to/);
  await settle();
  assert.equal(Number((await row(g.id)).starts_at), t3);
  assert.equal(posts.length, 1, 'Discord hears only the result');
  assert.equal((await view('PHI')).offers.length, 0);
  const pub = (await league.publicLive()).games[0];
  assert.deepEqual([pub.date, pub.time], ['2027-02-07', '17:30']);
});

test('postpone, then agree on a time later, even after the old one has passed', async () => {
  const g = await game();
  await act('PHI', 'offer_move', { gameId: g.id, postpone: true });
  let v = await view('TOR');
  assert.equal(v.schedule[0].move.postpone, true);
  assert.equal(v.schedule[0].move.at, g.startsAt, 'older hubs still get a time to show');
  assert.match(await act('TOR', 'answer', { offerId: v.offers[0].id, accept: true }), /postponed/);
  await settle();
  assert.match(posts[0].embeds[0].data.author.name, /POSTPONED/);
  v = await view('TOR');
  assert.equal(v.schedule.length, 0);
  assert.equal(v.postponed[0].id, g.id);
  assert.deepEqual((await league.publicLive()).games, []);
  await fails(act('TOR', 'offer_move', { gameId: g.id, postpone: true }), /already postponed/);
  clock = g.startsAt + 3 * DAY;
  const at = clock + DAY;
  await act('TOR', 'offer_move', { gameId: g.id, at });
  v = await view('PHI');
  assert.match(v.offers[0].text, /play their game on/);
  await act('PHI', 'answer', { offerId: v.offers[0].id, accept: true });
  assert.deepEqual([(await row(g.id)).status, Number((await row(g.id)).starts_at)], ['scheduled', at]);
});

test('answering a move with "postpone it" works, and a decline leaves the game alone', async () => {
  const g = await game();
  await act('PHI', 'offer_move', { gameId: g.id, at: T0 + 6 * DAY });
  await act('TOR', 'counter', { offerId: (await view('TOR')).offers[0].id, postpone: true });
  const o = (await view('PHI')).offers[0];
  assert.match(o.text, /postpone/);
  await fails(act('PHI', 'counter', { offerId: o.id, postpone: true }), /Offer a time/);
  await act('PHI', 'answer', { offerId: o.id, accept: false });
  assert.deepEqual([(await row(g.id)).status, Number((await row(g.id)).starts_at)], ['scheduled', g.startsAt]);
});

test('both asking at once: the second ask answers the first', async () => {
  const g = await game();
  await act('PHI', 'offer_move', { gameId: g.id, at: T0 + 6 * DAY });
  await act('TOR', 'offer_move', { gameId: g.id, at: T0 + 7 * DAY });
  const o = (await view('PHI')).offers;
  assert.equal(o.length, 1);
  assert.ok(o[0].canAnswer);
  await fails(act('TOR', 'offer_move', { gameId: g.id, at: T0 + 8 * DAY }), /already asked/);
});

test('times that cannot work are refused, without giving a hidden week away', async () => {
  await season();
  const g = await office.scheduleGame({ home: 'PHI', away: 'TOR', startsAt: '2027-02-03 20:00', actor: staff });
  const hidden = (await office.planned())[0].startsAt;
  await fails(act('PHI', 'offer_move', { gameId: g.id, at: hidden }), /^One of the two teams can't play at that time/);
  await fails(act('PHI', 'offer_move', { gameId: g.id, at: T0 - HOUR }), /future/);
  await fails(act('PHI', 'offer_move', { gameId: g.id, at: T0 + 200 * DAY }), /four months/);
  await fails(act('PHI', 'offer_move', { gameId: g.id, at: g.startsAt }), /already is/);
  await fails(act('NOR', 'offer_move', { gameId: g.id, at: T0 + 4 * DAY }), /two teams/);
  // Free when asked, taken by the time it's accepted.
  const at = et('2027-02-04T20:00:00');
  await act('PHI', 'offer_move', { gameId: g.id, at });
  await office.scheduleGame({ home: 'TOR', away: 'NOR', startsAt: at, actor: staff });
  await fails(act('TOR', 'answer', { offerId: (await view('TOR')).offers[0].id, accept: true }), /can't play at that time/);
});

test('a schedule request can go back and forth and keeps its home team', async () => {
  await act('PHI', 'offer_game', { teamId: 'TOR', at: T0 + 2 * DAY });
  await act('TOR', 'counter', { offerId: (await view('TOR')).offers[0].id, at: T0 + 3 * DAY });
  await act('PHI', 'answer', { offerId: (await view('PHI')).offers[0].id, accept: true });
  const [g] = (await view('PHI')).schedule;
  assert.deepEqual([g.homeId, g.awayId, g.at], ['PHI', 'TOR', T0 + 3 * DAY]);
});

test('staff moving, postponing or cancelling a game settles open requests', async () => {
  const g = await game();
  for (const [sub, opts, status] of [['move', { when: '2027-02-06 20:00' }, 'scheduled'], ['postpone', {}, 'postponed'], ['move', { when: '2027-02-07 20:00' }, 'scheduled'], ['cancel', {}, undefined]]) {
    await act('PHI', 'offer_move', { gameId: g.id, at: T0 + 9 * DAY });
    const i = discord({ sub, opts: { game: g.id, ...opts } });
    await handleSchedule(i, { office, league });
    assert.match(i.last.content, /^(Moved|Postponed|Cancelled)/);
    assert.equal((await row(g.id))?.status, status);
    assert.equal((await view('TOR')).offers.length, 0, sub);
  }
});

test('a result between two teams settles their postponed game', async () => {
  const g = await game();
  await office.postponeGame({ id: g.id, actor: staff });
  const at = T0 + 30 * DAY;
  assert.equal(await scheduleEntryFor(db, { id: 'r', season: 31, home: 'TOR', away: 'PHI', at }), g.id);
  assert.equal(await scheduleEntryFor(db, { id: 'r', season: 31, home: 'TOR', away: 'NOR', at }), null);
  await db('games').insert({ id: 'r', season: 31, home: 'TOR', away: 'PHI', status: 'final', schedule_id: g.id, starts_at: at, updated_at: at });
  assert.equal((await view('PHI')).postponed.length, 0);
  await fails(act('PHI', 'offer_move', { gameId: g.id, at: at + DAY }), /already been played/);
});

test("a result from before the postponement doesn't settle the game, one after it does", async () => {
  const g = await game();
  clock = T0 + DAY;
  await office.postponeGame({ id: g.id, actor: staff });
  const find = (at) => scheduleEntryFor(db, { id: 'r', season: 31, home: 'TOR', away: 'PHI', at });
  assert.equal(await find(T0 + HOUR), null);
  assert.equal(await find(T0 + DAY + HOUR), g.id);
});

test('a hidden game that gets played is settled, and its week is released without it', async () => {
  await season();
  const [first] = await maker.hidden();
  const rows = await db('games').where({ week: first.week, status: 'planned' });
  const g = rows[0];
  const at = Number(g.starts_at) + HOUR;
  assert.equal(await scheduleEntryFor(db, { id: 'r', season: 31, home: g.away, away: g.home, at }), g.id);
  await db('games').insert({ id: 'r', season: 31, home: g.away, away: g.home, status: 'final', schedule_id: g.id, starts_at: at, updated_at: at });
  await office.releaseWeek({ week: first.week, announce: true, actor: staff });
  await settle();
  assert.equal(posts.length, 1);
  const open = await office.upcoming({ limit: 100 });
  assert.equal(open.length, rows.length - 1);
  assert.equal((await row(g.id)).status, 'planned');
});

test('a postponed game leaves its old time free for the schedule maker', async () => {
  const g = await game();
  const first = async () => Math.min(...(await maker.build({ start: '2027-02-05', nights: 'Fri 8pm', gamesPerTeam: 1 })).games.filter((x) => [x.home, x.away].includes('PHI')).map((x) => x.at));
  assert.ok((await first()) > g.startsAt);
  await office.postponeGame({ id: g.id, actor: staff });
  assert.equal(await first(), g.startsAt);
});

test('accept and another time at the same moment: only one goes through', async () => {
  const g = await game();
  await act('TOR', 'offer_move', { gameId: g.id, at: T0 + 6 * DAY });
  const id = (await view('PHI')).offers[0].id;
  const done = await Promise.allSettled([act('PHI', 'answer', { offerId: id, accept: true }), act('PHI', 'counter', { offerId: id, at: T0 + 7 * DAY })]);
  assert.equal(done.filter((d) => d.status === 'fulfilled').length, 1);
  const moved = Number((await row(g.id)).starts_at) === T0 + 6 * DAY;
  assert.equal(moved, done[0].status === 'fulfilled');
  assert.equal((await db('offers').where({ status: 'pending' })).length, moved ? 0 : 1);
  await settle();
});

test('an accept that fails leaves the request open', async () => {
  const g = await game();
  await act('TOR', 'offer_move', { gameId: g.id, at: T0 + 6 * DAY });
  const id = (await view('PHI')).offers[0].id;
  await office.scheduleGame({ home: 'PHI', away: 'NOR', startsAt: T0 + 6 * DAY, actor: staff });
  await fails(act('PHI', 'answer', { offerId: id, accept: true }), /can't play at that time/);
  assert.equal((await view('PHI')).offers[0].canAnswer, true);
  await act('PHI', 'counter', { offerId: id, at: T0 + 7 * DAY });
  await settle();
});

test('staff can find a game by typing, however long the season is', async () => {
  const games = Array.from({ length: 150 }, (_, i) => ({ id: `h${i}`, season: 31, week: 1, home: i === 149 ? 'KYO' : 'PHI', away: 'TOR', status: 'planned', starts_at: T0 + (i + 1) * HOUR, updated_at: T0 }));
  await db.batchInsert('games', games, 50);
  const i = discord({});
  i.options.getFocused = () => ({ name: 'game', value: 'kyoto' });
  await gmAutocomplete(i, { office, league, linking });
  assert.deepEqual(i.last.map((c) => c.value), ['h149']);
});

test('Discord: the DM has a button for another time, which opens a form', async () => {
  const g = await game();
  await act('TOR', 'offer_move', { gameId: g.id, at: T0 + 6 * DAY });
  await settle();
  const ids = dms[0].components[0].components.map((b) => b.data.custom_id);
  assert.equal(ids.length, 3);
  const open = discord({ customId: ids.find((x) => x.endsWith(':counter')), who: 'PHI' });
  await handleOfferButton(open, { office, linking });
  assert.match(open.modal.custom_id, /^offer:\d+:time$/);
  const message = { embeds: [], components: [] };
  const wrong = discord({ customId: open.modal.custom_id, who: 'PHI', fields: 'tomorrow', message });
  await handleOfferButton(wrong, { office, linking });
  assert.match(wrong.last.content, /YYYY-MM-DD/);
  const sent = discord({ customId: open.modal.custom_id, who: 'PHI', fields: '2027-02-07 8:30 pm', message });
  await handleOfferButton(sent, { office, linking });
  await settle();
  assert.match(sent.last.embeds[0].data.fields[0].value, /You offered/);
  assert.equal(dms.at(-1).id, 'dTOR');
  assert.equal((await view('TOR')).schedule[0].move.at, et('2027-02-07T20:30:00'));
});
