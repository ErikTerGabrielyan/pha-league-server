// When the owners can draft: who is asked, what an answer is, and the times they share.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createSettings } from '../src/settings.js';
import { createSignups } from '../src/signups.js';
import { createStarVotes } from '../src/star-votes.js';
import { createStats } from '../src/stats.js';
import { createDraftTimes } from '../src/draft-times.js';
import { describe, handleDraftTime } from '../src/bot/draft-time-commands.js';
import { config } from '../src/config.js';

const code = (c) => (e) => e.code === c;
const SLOT = 1_800_000;
const et = (day, hour) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00-05:00`) / SLOT;
let db, hub, times, settings, clock, roles;
before(() => { roles = config.transactionRoleNames; config.transactionRoleNames = ['Board of Directors']; });
after(async () => { config.transactionRoleNames = roles; await db?.destroy(); });
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = Date.parse('2027-01-03T17:00:00Z'); // noon on a Sunday
  const now = () => clock;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, is_test: false, team_star_cap: 25 });
  for (const [c, owner] of [['AAA', '1'], ['BBB', '2'], ['CCC', '3'], ['DDD', null]]) await db('teams').insert({ code: c, slug: c, name: `Team ${c}`, abbreviation: c, active: true, owner_roblox_id: owner });
  for (const [id, who, type] of [['1', 'd1', 'main'], ['2', 'd2', 'main'], ['22', 'd2', 'alt'], ['3', 'd3', 'main'], ['4', 'd4', 'main'], ['9', 'd9', 'main']]) await db('account_links').insert({ roblox_user_id: id, roblox_username: `user_${id}`, discord_user_id: who, link_type: type, linked_at: 1 });
  const league = createLeague(db, { now, resolveNames: null }), linking = createLinking(db, { now });
  settings = createSettings(db);
  const signups = createSignups({ db, settings, now }), stats = createStats({ league, now });
  const stars = createStarVotes({ db, league, linking, signups, settings, stats, now, waitMs: 50 });
  stars.connect(async (id) => id === 'd9');
  const office = createOffice(db, league, linking, { now });
  times = createDraftTimes({ db, league, office, linking, signups, settings, stars, now });
  hub = createHub({ db, league, office, linking, signups, stats, stars, draftTimes: times });
  await settings.set('signups', { season: 'Season 1', open: false });
});
const page = async (user) => (await hub.view(user)).draftTimes;
const mark = async (user, ...spans) => {
  const { from, length } = await page(user);
  const free = Array.from({ length }, (_, i) => (spans.some(([a, b]) => from + i >= a && from + i < b) ? '1' : '0')).join('');
  return hub.act({ user, action: 'draft_times', from, free });
};

test('only owners and the board see it, and only once staff ask', async () => {
  assert.equal(await page('1'), null);
  await assert.rejects(hub.act({ user: '1', action: 'draft_times', from: 1, free: '1' }), code('not_open'));
  await times.open();
  const p = await page('1');
  assert.deepEqual([p.open, p.me, p.days.length, p.days[0], p.length, p.owners.length, p.owners[0].free], [true, '1', 7, '2027-01-03', 388, 3, null]);
  assert.equal((await page('9')).me, null);
  assert.equal((await page('22')).me, '2'); // an owner's alt
  assert.equal(await page('4'), null);
  await assert.rejects(hub.act({ user: '4', action: 'draft_times', from: p.from, free: '0'.repeat(388) }), code('forbidden'));
  await assert.rejects(hub.act({ user: '9', staff: true, action: 'draft_times', from: p.from, free: '0'.repeat(388) }), code('forbidden'));
  for (const free of ['', '1', 'x'.repeat(388), null]) await assert.rejects(hub.act({ user: '1', action: 'draft_times', from: p.from, free }), code('bad_request'));
  await assert.rejects(hub.act({ user: '1', action: 'draft_times', from: p.from + 1, free: '0'.repeat(388) }), code('season_changed'));
});

test('the week covers the same calendar days in every time zone', async () => {
  await times.open({ first: '2027-01-04', days: 2 });
  const p = await page('1');
  assert.ok(p.from * SLOT <= Date.parse('2027-01-04T00:00:00+14:00'));
  assert.ok((p.from + p.length) * SLOT >= Date.parse('2027-01-06T00:00:00-12:00'));
});

test('best times need the whole draft, and name who is missing', async () => {
  await times.open({ first: '2027-01-04', hours: 2 });
  await mark('1', [et('2027-01-09', 18), et('2027-01-09', 23)]);
  await mark('22', [et('2027-01-09', 19), et('2027-01-09', 22)]);
  await mark('3', [et('2027-01-09', 21), et('2027-01-09', 23)], [et('2027-01-08', 12), et('2027-01-08', 13)]);
  const { best, owners } = await page('1');
  assert.ok(owners.every((o) => o.free));
  assert.deepEqual(best, [{ at: et('2027-01-09', 19) * SLOT, until: et('2027-01-09', 22) * SLOT, free: 2, missing: ['user_3'] }]);
  await mark('3', [et('2027-01-09', 19), et('2027-01-09', 21)]); // changed
  assert.deepEqual((await page('3')).best[0], { at: et('2027-01-09', 19) * SLOT, until: et('2027-01-09', 21) * SLOT, free: 3, missing: [] });
  clock = et('2027-01-09', 20) * SLOT; // too late to start at 7
  assert.ok((await page('3')).best.every((b) => b.at >= clock));
});

test('moving the days keeps the answers that still fit, and owners come and go', async () => {
  await times.open({ first: '2027-01-04' });
  await mark('1', [et('2027-01-09', 18), et('2027-01-09', 22)]);
  await times.open({ first: '2027-01-08', days: 3 });
  let p = await page('1');
  assert.equal(p.best[0].at, et('2027-01-09', 18) * SLOT);
  assert.equal(p.owners[0].free.length, p.length);
  await db('teams').where({ code: 'AAA' }).update({ owner_roblox_id: '4' });
  p = await page('4');
  assert.deepEqual([p.me, p.owners.find((o) => o.id === '4').free, p.best.length], ['4', null, 0]);
  assert.equal(await page('1'), null);
  await times.open({ first: '2027-02-01' });
  assert.ok((await page('4')).owners.every((o) => !o.free));
  await assert.rejects(times.open({ first: '2027-01-01' }), code('bad_request'));
});

test("a test season's owners aren't asked, only the ones revealed", async () => {
  await db('seasons').update({ is_test: true });
  await settings.set('owner_reveals', { teams: { AAA: { id: '1', name: 'user_1', postedAt: 5 }, BBB: { id: '2', name: 'user_2', postedAt: null }, CCC: { id: '8', name: 'x', postedAt: 5 } } });
  await times.open();
  assert.deepEqual((await page('1')).owners.map((o) => o.id), ['1']);
  assert.equal(await page('2'), null);
  await settings.set('owner_reveals', null);
  assert.match(describe(await times.status()), /Nobody can answer yet/);
});

test('/draft-time', async () => {
  const run = async (sub, opts = {}, staff = true) => {
    let said;
    const pick = (k) => opts[k] ?? null;
    await handleDraftTime({ member: { roles: { cache: staff ? [{ name: 'Board of Directors' }] : [] }, permissions: { has: () => false } }, memberPermissions: { has: () => false }, inGuild: () => true,
      options: { getSubcommand: () => sub, getString: pick, getInteger: pick }, reply: async (m) => { said = m.content; }, deferReply: async () => {}, editReply: async (m) => { said = m.content; } }, { draftTimes: times });
    return said.replaceAll('\\', '');
  };
  assert.match(await run('open', {}, false), /Only Board of Directors/);
  assert.match(await run('status'), /haven't been asked/);
  assert.match(await run('open', { 'first-day': '2027-01-04', days: 3 }), /Mon, Jan 4 to Wed, Jan 6, for a draft of 2 hours[\s\S]*0 of 3\. Waiting for user_1, user_2, user_3/);
  await mark('1', [et('2027-01-05', 19), et('2027-01-05', 22)]);
  assert.match(await run('status'), /1 of 3\. Waiting for user_2, user_3[\s\S]*1 of 1 free/);
  assert.match(await run('open', { 'first-day': 'friday' }), /isn't a date/);
  assert.match(await run('close', { time: 'soon' }), /YYYY-MM-DD/);
  await run('close');
  assert.equal(await page('1'), null);
  assert.ok(await page('9'));
  assert.match(await run('close', { time: '2027-01-05 8:00 pm' }), new RegExp(`<t:${et('2027-01-05', 20) * 1800}:F>`));
  assert.deepEqual([(await page('1')).open, (await page('1')).at], [false, et('2027-01-05', 20) * SLOT]);
  await assert.rejects(mark('1'), code('not_open'));
  clock = Date.parse('2027-01-08T00:00:00Z');
  assert.equal(await page('1'), null);
});
