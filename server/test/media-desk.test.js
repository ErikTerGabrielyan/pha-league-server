// The media bot: which games it covers, what it posts, and the storylines it finds.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createMedia, wireMedia } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { createDesk, leagueClock } from '../src/media-desk.js';
import { createLiveFeed } from '../src/live-feed.js';
import { handleMedia } from '../src/bot/media-commands.js';
import { config } from '../src/config.js';

process.env.FBL_RECAP_WRITER = 'template';
const HOUR = 3600_000;
const T0 = Date.parse('2027-02-02T01:00:00Z'); // Monday Feb 1, 8 PM in league time
const quiet = { log() {}, warn() {}, error() {} };
const NAMES = { PHI: 'Philadelphia Phantoms', NOR: 'Northern Nightmares', TOR: 'Toronto Wizards', KYO: 'Kyoto Kitsune' };
const saved = {};
let db, league, office, settings, media, desk, sent, clock, renderFails, n = 0;

const message = (id, m) => ({ id, m, edit: async (x) => sent.push({ edited: id, m: x }) });
const client = {
  channels: {
    fetch: async (id) => ({
      id,
      send: async (m) => { const x = message(`msg${sent.length + 1}`, m); sent.push({ channel: id, m }); return x; },
      messages: { fetch: async (mid) => message(mid) },
    }),
  },
};
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 15)); };

/** Play a game: [away, points, home, points], optionally with its players. */
async function play(away, as, home, hs, { at = clock, players = {}, emit = true, id } = {}) {
  const line = (name, pts, more = {}) => ({ name, id: null, min: 20, pts, ast: 1, sm: pts, sa: pts + 4, tka: 1, int: 1, to: 1, sv: 0, ga: 0, ...more });
  const box = {};
  for (const [code, score] of [[away, as], [home, hs]]) box[NAMES[code]] = { players: players[code] ?? [line(`${code}_one`, Math.ceil(score / 2)), line(`${code}_two`, Math.floor(score / 2))] };
  const r = await league.ingestResult({ gameId: id ?? `20270201-${String(++n).padStart(6, '0')}-aaaaaa`, teams: [NAMES[away], NAMES[home]], score: { [NAMES[away]]: as, [NAMES[home]]: hs }, overtime: false, winner: as > hs ? NAMES[away] : NAMES[home], awards: {}, box, postedAt: at }, { source: 'game' });
  if (emit) { office.announceFinal(r); await settle(); }
  return r;
}
const texts = async (id) => (await media.storylines.forGame(id)).map((a) => a.text);

before(async () => {
  for (const k of ['mediaChannelId', 'robloxLookup', 'leagueTeamsOnly', 'resultsChannelIds']) saved[k] = config[k];
  Object.assign(config, { mediaChannelId: '', robloxLookup: false, resultsChannelIds: ['league-games'] });
});
after(() => Object.assign(config, saved));
beforeEach(async () => {
  await db?.destroy();
  db = await freshDb();
  clock = T0; sent = []; renderFails = false;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25 });
  for (const [code, name] of Object.entries(NAMES)) await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true, primary_color: '#111111', secondary_color: '#FF8C00' });
  const now = () => clock;
  league = createLeague(db, { resolveNames: null, now });
  office = createOffice(db, league, createLinking(db), { now });
  settings = createSettings(db);
  const renderer = { render: async (_t, _d, out) => { if (renderFails) throw new Error('no browser'); fs.writeFileSync(out, 'png'); } };
  media = createMedia({ db, league, logger: quiet, renderer, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-desk-')) });
  desk = createDesk({ db, league, media, settings, logger: quiet, now });
  desk.start(client, { everyMs: 1e9 });
  wireMedia(client, { office, league, db, media, settings, desk, logger: quiet });
});
after(async () => { desk.stop(); await db.destroy(); });

const schedule = (home, away, at) => office.scheduleGame({ home, away, startsAt: at, actor: { staff: true } });

test('off by default; once on, only scheduled games in a real season are covered', async () => {
  await schedule('PHI', 'TOR', T0);
  await play('TOR', 9, 'PHI', 12);
  assert.equal(sent.length, 0, 'off until staff turn it on');

  await settings.setMediaBot({ on: true, channel: 'news' });
  await play('TOR', 9, 'PHI', 13); // second game of the same night, sides the other way round on the schedule or not
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channel, 'news');
  assert.equal(sent[0].m.files.length, 3);

  const scrim = await play('NOR', 5, 'KYO', 6);
  assert.equal(sent.length, 1, 'two league teams, but not on the schedule');
  assert.match((await db('media_posts').where({ ref: scrim.id }).first()).note, /schedule/);
  assert.deepEqual([(await desk.postGame(scrim.id)).ok, sent.length], [true, 2]);
  assert.match((await desk.postGame(scrim.id)).why, /already posted/);

  await db('seasons').where({ number: 31 }).update({ is_test: true });
  const t = await play('TOR', 4, 'PHI', 6);
  assert.equal(sent.length, 2);
  assert.match((await db('media_posts').where({ ref: t.id }).first()).note, /test season/);
});

test("a result sent under the schedule entry's own ID stays in the feed and is covered", async () => {
  await settings.setMediaBot({ on: true, channel: 'news' });
  const entry = await schedule('PHI', 'TOR', T0);
  const id = entry.id ?? entry.game.id;
  await play('TOR', 9, 'PHI', 12, { id });
  const feed = (await league.publicLive()).games.filter((g) => g.id === id);
  assert.deepEqual(feed.map((g) => g.status), ['final']);
  assert.equal(sent.length, 1);
});

test('a covered game posts once, in place of the plain recap, and a correction edits it', async () => {
  await settings.setMediaBot({ on: true, channel: 'news' });
  await settings.setChannel('recaps', 'recaps');
  await schedule('PHI', 'TOR', T0);
  const g = await play('TOR', 9, 'PHI', 12);
  assert.deepEqual(sent.map((s) => s.channel), ['news']);
  await play('TOR', 9, 'PHI', 12, { id: g.id }); // the same result again
  assert.equal(sent.length, 1);
  await play('TOR', 9, 'PHI', 14, { id: g.id }); // corrected
  assert.equal(sent.length, 2);
  assert.equal(sent[1].edited, 'msg1');
  assert.match(sent[1].m.content, /14/);

  office.announceFinal({ ...g, created: true }, { backfill: true });
  await settle();
  assert.equal(sent.length, 2, '/import-results never posts');

  await play('NOR', 5, 'KYO', 6); // not covered, so the plain recap still does its job
  assert.equal(sent.at(-1).channel, 'recaps');
});

test('without Chromium the words still go out, and a Discord failure is tried again', async () => {
  await settings.setMediaBot({ on: true, channel: 'news' });
  await schedule('PHI', 'TOR', T0);
  renderFails = true;
  await play('TOR', 9, 'PHI', 12);
  assert.equal(sent[0].m.files.length, 0);
  assert.equal(sent[0].m.embeds[0].image, undefined);

  const fetch = client.channels.fetch;
  client.channels.fetch = async () => { throw new Error('Missing Access'); };
  const g = await play('TOR', 9, 'PHI', 13);
  client.channels.fetch = fetch;
  assert.equal((await db('media_posts').where({ ref: g.id }).first()).status, 'failed');
  await desk.tick();
  assert.equal(sent.length, 2);
});

test('a result is tied to its schedule entry, which then leaves the upcoming list', async () => {
  const first = await schedule('PHI', 'TOR', T0);
  const second = await schedule('TOR', 'PHI', T0 + HOUR);
  const nextWeek = await schedule('PHI', 'TOR', T0 + 7 * 24 * HOUR);
  const entry = async (r) => (await db('games').where({ id: r.id }).first()).schedule_id;
  assert.equal(await entry(await play('TOR', 9, 'PHI', 12, { at: T0 + 25 * 60_000 })), first.id);
  assert.equal(await entry(await play('PHI', 9, 'TOR', 12, { at: T0 + 85 * 60_000 })), second.id);
  assert.deepEqual((await office.upcoming({ team: 'PHI' })).map((g) => g.id), [nextWeek.id]);
  assert.ok(!(await league.publicLive()).games.some((g) => g.id === first.id));
  assert.equal(await entry(await play('TOR', 9, 'PHI', 12, { at: T0 + 30 * HOUR })), null);
});

test('previews go out once, in the three hours before a game, and again only if it moves to another day', async () => {
  await settings.setMediaBot({ on: true, channel: 'news' });
  const g = await schedule('PHI', 'TOR', T0 + 5 * HOUR);
  await desk.tick();
  assert.equal(sent.length, 0);
  clock = T0 + 3 * HOUR;
  await desk.tick();
  await desk.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.content, /GAME DAY.*Toronto Wizards @ Philadelphia Phantoms/);
  assert.match(sent[0].m.embeds[0].description, /first game of the season/);
  await db('games').where({ id: g.id }).update({ starts_at: T0 + 5 * HOUR + 24 * HOUR });
  clock += 24 * HOUR;
  await desk.tick();
  assert.equal(sent.length, 2);
  await settings.setMediaBot({ on: false });
  await schedule('NOR', 'KYO', clock + HOUR);
  await desk.tick();
  assert.equal(sent.length, 2);
});

test('the roundup comes on Monday at noon, once, and only for a week with season games', async () => {
  await settings.setMediaBot({ on: true, channel: 'news' });
  await schedule('PHI', 'TOR', T0);
  await play('TOR', 9, 'PHI', 12, { emit: false });
  await play('NOR', 1, 'KYO', 30, { emit: false }); // unscheduled: must not count
  const noon = Date.parse('2027-02-08T17:00:00Z');
  assert.deepEqual(leagueClock(noon), { day: '2027-02-08', weekday: 'Mon', hour: 12 });
  clock = noon - HOUR;
  await desk.tick();
  assert.equal(sent.length, 0);
  clock = noon;
  await desk.tick();
  await desk.tick();
  assert.equal(sent.length, 1);
  assert.match(sent[0].m.embeds[0].title, /^1 game this week/);
  assert.match(sent[0].m.embeds[0].description, /Team of the week:\*\* Philadelphia Phantoms/);
  clock = noon + 7 * 24 * HOUR;
  await desk.tick();
  assert.equal(sent.length, 1);
});

test('storylines: streaks, upsets, first wins, the season series and first place', async () => {
  const day = (d) => ({ at: T0 + d * 24 * HOUR, emit: false });
  await play('TOR', 9, 'PHI', 12, day(0));
  await play('NOR', 9, 'PHI', 12, day(1));
  const third = await play('KYO', 9, 'PHI', 12, day(2));
  assert.ok((await texts(third.id)).includes('Philadelphia Phantoms are still unbeaten at 3-0.'));
  await play('TOR', 9, 'PHI', 10, day(3));
  await play('TOR', 3, 'NOR', 10, day(4));
  await play('TOR', 3, 'KYO', 10, day(5));
  const upset = await play('TOR', 11, 'PHI', 10, day(6));
  const t = await media.storylines.forGame(upset.id);
  assert.equal(t[0].headline, "Toronto Wizards snap Philadelphia Phantoms' 4-game streak, 11-10");
  assert.ok(t.some((a) => a.text === 'It was an upset: Toronto Wizards came in 0-4, and Philadelphia Phantoms came in 4-0.'));
  // The same words for an old game after more are played.
  assert.ok((await texts(third.id)).includes('Philadelphia Phantoms are still unbeaten at 3-0.'));
});

test('storylines: career milestones count earlier seasons once, and skip test seasons', async () => {
  const star = (pts) => ({ players: { PHI: [{ name: 'star', id: null, min: 20, pts, ast: 0, sm: pts, sa: pts, tka: 0, int: 0, to: 0, sv: 0, ga: 0 }] }, emit: false });
  await db('league_archive').insert({ key: 'league', json: JSON.stringify({ league: {}, teams: {}, seasons: [{ n: 30, standings: [], teams: [] }], players: [{ name: 'star', f: [{ s: 30, t: 'TOR', gp: 20, pts: 490 }], gk: [] }] }), updated_at: 1 });
  const g = await play('TOR', 3, 'PHI', 12, star(12));
  await play('NOR', 3, 'PHI', 12, { ...star(12), at: T0 + 24 * HOUR });
  const t = await media.storylines.forGame(g.id);
  assert.equal(t[0].text, 'star passed 500 career points and now has 502.');
  assert.ok(t.some((a) => /used to play for/.test(a.text)));
  await db('seasons').where({ number: 31 }).update({ is_test: true });
  assert.ok(!(await texts(g.id)).some((x) => /career/.test(x)));
});

test('storylines: a comeback and the winning goal come from live coverage, if it matches the final score', async () => {
  const live = createLiveFeed(db, { logger: quiet });
  const goal = (i, sc, over = {}) => ({ n: i, t: i * 10, pd: 1, ck: i * 10, type: 'goal', side: 'H', p: 1, pts: 1, sc, ...over });
  const batch = (plays) => ({ game: { home: NAMES.PHI, away: NAMES.TOR, job: 'aaaaaa' }, roster: [['hero', 1, 'H', 0], ['rival', 2, 'A', 0]], frames: [[1, 1, 1, 0, 0, 0, 0, 0, 1, [1, 0, 0]]], plays, final: true });
  await live.ingest('live-000001', batch([goal(1, [0, 5], { side: 'A', p: 2, pts: 5 }), goal(2, [3, 5]), goal(3, [6, 5], { pd: 2, ck: 130 })]));
  const g = await play('TOR', 5, 'PHI', 6, { emit: false });
  await live.linkResult(g.id, g);
  const t = await media.storylines.forGame(g.id);
  assert.equal(t[0].headline, 'Philadelphia Phantoms erase a 5-point deficit to beat Toronto Wizards 6-5');
  assert.ok(t.some((a) => a.text === 'hero scored the goal that put Philadelphia Phantoms ahead for good, 2:10 into the second half.'));
  await db('games').where({ id: g.id }).update({ home_score: 7 });
  assert.ok(!(await texts(g.id)).some((x) => /trailed|for good/.test(x)));
  live.stop();
});

test('storylines: a restored game never gets a made-up comeback or run from its live coverage', async () => {
  const live = createLiveFeed(db, { logger: quiet });
  const goal = (i, sc, over = {}) => ({ n: i, t: i * 10, pd: 2, ck: i * 10, type: 'goal', side: 'H', p: 1, pts: 3, sc, ...over });
  const cases = {
    'undone goals (same server)': ['bbbbbb', [goal(1, [3, 0]), goal(2, [3, 7], { side: 'A', p: 2, pts: 7 }), goal(3, [6, 0])]],
    'coverage from 9-0 on (new server)': ['cccccc', [goal(1, [12, 0])]],
  };
  for (const [what, [job, plays]] of Object.entries(cases)) {
    await live.ingest(`live-${job}`, { game: { home: NAMES.PHI, away: NAMES.TOR, job }, roster: [['hero', 1, 'H', 0], ['rival', 2, 'A', 0]], frames: [[1, 1, 1, 0, 0, 0, 0, 0, 1, [1, 0, 0]]], plays, final: true });
    const g = await play('TOR', 0, 'PHI', plays.at(-1).sc[0], { emit: false });
    await live.linkResult(g.id, g);
    const row = await db('live_games').where({ id: `live-${job}` }).first();
    if (row.result_id !== g.id) await db('live_games').where({ id: `live-${job}` }).update({ result_id: g.id });
    assert.ok(!(await texts(g.id)).some((x) => /trailed|unanswered|for good/.test(x)), what);
  }
  live.stop();
});

test('/media is for staff, refuses the results channel, and says when a test season keeps it quiet', async () => {
  const run = async (opts, staff = true) => {
    const i = {
      member: { permissions: { has: () => false }, roles: { cache: staff ? [{ name: config.transactionRoleNames[0] }] : [] } },
      guild: { members: { me: {} } },
      options: { getSubcommand: () => opts.sub, getString: (k) => opts[k], getChannel: () => ({ id: opts.channel, permissionsFor: () => ({ has: () => true }) }) },
      deferReply: async () => {}, reply: async (m) => (i.said = m.content), editReply: async (m) => (i.said = typeof m === 'string' ? m : m.embeds[0].data?.description ?? m),
    };
    await handleMedia(i, { desk, settings });
    return i.said;
  };
  assert.match(await run({ sub: 'on', channel: 'news' }, false), /^Only /);
  assert.match(await run({ sub: 'on', channel: 'league-games' }), /twice/);
  assert.equal((await settings.mediaBot()).on, false);
  await db('seasons').where({ number: 31 }).update({ is_test: true });
  assert.match(await run({ sub: 'on', channel: 'news' }), /stays quiet for now: \*\*Season 1\*\* is a test season/);
  assert.match(await run({ sub: 'status' }), /on, in <#news>/);
  assert.match(await run({ sub: 'preview', what: 'recap' }), /nothing to show/);
  await run({ sub: 'off' });
  assert.deepEqual(await settings.mediaBot(), { on: false, channel: 'news' });
  assert.equal(sent.length, 0);
});
