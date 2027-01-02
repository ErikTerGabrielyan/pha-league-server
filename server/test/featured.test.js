// The Game of the Week: when it's picked, which game it is, when it changes, and who is shown on it.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { freshDb } from './helpers.js';
import { createApi } from '../src/api.js';
import { createLeague } from '../src/league.js';
import { createLinking } from '../src/linking.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createMedia, inUniform } from '../src/media.js';
import { createSettings } from '../src/settings.js';
import { createDesk } from '../src/media-desk.js';
import { createFeatured, rankGames, weekOf } from '../src/featured.js';
import { createWatch, lineOf } from '../src/watch.js';
import { dayText } from '../src/season-plan.js';
import { handleMedia } from '../src/bot/media-commands.js';
import { config } from '../src/config.js';

const HOUR = 3600_000, DAY = 24 * HOUR;
const MON = Date.parse('2027-02-01T17:30:00Z'); // Monday 12:30 PM in league time
const quiet = { log() {}, warn() {}, error() {} };
const staff = { staff: true };
const was = { robloxLookup: config.robloxLookup, resultsChannelIds: config.resultsChannelIds };
Object.assign(config, { robloxLookup: false, resultsChannelIds: [] });
let db, league, office, settings, media, featured, desk, sent, edits, clock, rendered;

const client = { channels: { fetch: async (id) => ({ id, send: async (m) => { sent.push(m); return { id: `m${sent.length}` }; }, messages: { fetch: async (mid) => ({ edit: async (m) => edits.push({ id: mid, ...m }) }) } }) } };
async function setUp({ test: isTest = false } = {}) {
  desk?.stop();
  await db?.destroy();
  db = await freshDb();
  clock = MON; sent = []; edits = []; rendered = [];
  const now = () => clock;
  await db('seasons').insert({ number: 31, name: 'Season 1', is_current: true, team_star_cap: 25, is_test: isTest });
  // PHI and TOR have the best rated players, NOR and KYO the worst.
  for (const [i, [code, stars]] of Object.entries({ PHI: 5, TOR: 4.5, NOR: 2, KYO: 1 }).entries()) {
    await db('teams').insert({ code, slug: code, name: `Team ${code}`, abbreviation: code, active: true, primary_color: '#111111', secondary_color: '#FF8C00' });
    for (const k of [1, 2]) await db('roster').insert({ season: 31, team: code, player_name: `${code}_${k}`, player_key: `${code}_${k}`.toLowerCase(), roblox_user_id: String(i * 10 + k), role: 'P', stars: stars - (k - 1) * 0.5, joined_at: MON });
  }
  league = createLeague(db, { now, resolveNames: null });
  office = createOffice(db, league, createLinking(db), { now });
  settings = createSettings(db);
  media = createMedia({ db, league, logger: quiet, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'featured-')), renderer: { render: async (t, d, out) => { rendered.push([t, d]); await new Promise((r) => setTimeout(r, 60)); fs.writeFileSync(out, 'png'); } } });
  featured = createFeatured({ db, league, storylines: media.storylines, settings, now });
  desk = createDesk({ db, league, media, settings, featured, logger: quiet, now });
  desk.start(client, { everyMs: 1e9 });
}
beforeEach(() => setUp());
after(async () => { desk.stop(); await db.destroy(); Object.assign(config, was); });
const add = (home, away, at) => office.scheduleGame({ home, away, startsAt: at, actor: staff });
const on = () => settings.setMediaBot({ on: true, channel: 'news' });
const posts = () => sent.filter((m) => /GAME OF THE WEEK/.test(m.content) && m.files[0]?.name === 'game-of-the-week.png');

test('weeks run Monday to Sunday in league time', () => {
  assert.equal(dayText(weekOf(MON)), '2027-02-01');
  assert.equal(dayText(weekOf(Date.parse('2027-02-08T04:59:00Z'))), '2027-02-01'); // Sunday 11:59 PM
  assert.equal(dayText(weekOf(Date.parse('2027-02-08T05:00:00Z'))), '2027-02-08');
});

test('picks the best matchup of this week once the schedule has settled, and posts it once', async () => {
  await on();
  await add('NOR', 'KYO', MON + 1 * DAY);
  const best = await add('PHI', 'TOR', MON + 3 * DAY);
  await add('PHI', 'TOR', MON + 9 * DAY); // next week
  await desk.tick();
  assert.equal(await featured.current(), null, 'staff may still be adding games');
  clock = MON + 31 * 60_000;
  await desk.tick(); await desk.tick();
  assert.equal((await featured.current()).id, best.id);
  assert.equal(posts().length, 1);
  assert.match(posts()[0].embeds[0].title, /^Team TOR @ Team PHI$/);
});

test('nothing is picked before Monday noon, in a test season, or from hidden weeks', async () => {
  await add('PHI', 'TOR', MON + 3 * DAY);
  clock = MON - HOUR;
  assert.equal(await featured.refresh(), null);
  clock = MON + 3 * HOUR;
  await db('games').update({ status: 'planned' });
  assert.equal(await featured.refresh(), null);
  await setUp({ test: true });
  await add('PHI', 'TOR', MON + 3 * DAY);
  clock = MON + 3 * HOUR;
  assert.equal(await featured.refresh(), null);
});

test('the pick stays when other things change, and the post follows a new time, a postponement and a cancellation', async () => {
  await on();
  const other = await add('NOR', 'KYO', MON + 2 * DAY);
  const best = await add('PHI', 'TOR', MON + 3 * DAY);
  clock = MON + HOUR;
  await desk.tick();
  await office.rescheduleGame({ id: best.id, startsAt: MON + 4 * DAY, actor: staff });
  clock += 2 * 60_000;
  await desk.tick();
  assert.equal(edits.length, 1);
  assert.match(edits[0].embeds[0].description, new RegExp(String(Math.floor((MON + 4 * DAY) / 1000))));
  await office.postponeGame({ id: best.id, actor: staff });
  clock += 2 * 60_000;
  await desk.tick();
  assert.equal((await featured.current()).id, other.id);
  assert.match(edits[1].content, /Team KYO @ Team NOR/);
  await office.cancelGame({ id: other.id, actor: staff });
  clock += 2 * 60_000;
  await desk.tick(); await desk.tick();
  assert.match(edits[2].content, /That game is off/);
  assert.deepEqual([edits.length, posts().length], [3, 1]);
});

test('staff can choose another game, and go back to the automatic pick', async () => {
  const other = await add('NOR', 'KYO', MON + 2 * DAY);
  const best = await add('PHI', 'TOR', MON + 3 * DAY);
  clock = MON + HOUR;
  const run = async (game) => {
    let said;
    await handleMedia({ member: { permissions: { has: () => true } }, options: { getSubcommand: () => 'feature', getString: () => game }, deferReply: async () => {}, reply: async (m) => (said = m), editReply: async (m) => (said = m) }, { desk, settings });
    return said;
  };
  assert.match(await run(other.id), /Game of the Week/);
  await desk.tick();
  assert.equal((await featured.current()).id, other.id);
  assert.match(await run('nope'), /can't find that game/);
  assert.match(await run(null), /automatically/);
  await desk.tick();
  assert.equal((await featured.current()).id, best.id);
});

test('the hub and the website get the pick, with the score once it is played', async (t) => {
  const g = await add('PHI', 'TOR', MON + 3 * DAY);
  clock = MON + HOUR;
  await desk.tick(); // the media bot is off: the pick is still made
  const hub = createHub({ db, league, office, linking: createLinking(db), featured });
  const mine = (await hub.view('1')).featured;
  assert.deepEqual([mine.gameId, mine.away.id, mine.home.id, mine.status, mine.away.score], [g.id, 'TOR', 'PHI', 'scheduled', null]);
  assert.equal(mine.home.player.name, 'PHI_1');
  const server = createApi({ linking: {}, league, hub, media, featured, gameApiKey: 'k', logger: quiet }).listen(0);
  t.after(() => { server.closeAllConnections(); server.close(); }); // also when a check fails
  const at = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual((await (await fetch(`${at}/public/live`)).json()).featured, mine);
  assert.equal((await fetch(at + mine.image)).status, 200);
  await fetch(at + mine.image);
  assert.equal(rendered.length, 1, 'drawn once while nothing on it changes');
  await db('teams').where({ code: 'PHI' }).update({ name: 'Renamed' });
  clock += 2 * 60_000;
  const burst = await Promise.all(Array.from({ length: 10 }, () => fetch(at + mine.image)));
  assert.ok(burst.every((r) => r.status === 200));
  assert.equal(rendered.length, 2, 'many requests at once after a change share one drawing');
  await db('games').insert({ id: 'R1', season: 31, home: 'PHI', away: 'TOR', status: 'final', home_score: 12, away_score: 9, starts_at: MON + 3 * DAY, updated_at: MON + 3 * DAY, schedule_id: g.id });
  clock = MON + 3 * DAY + HOUR;
  await desk.tick();
  const done = await featured.view();
  assert.deepEqual([done.gameId, done.status, done.away.score, done.home.score], [g.id, 'final', 9, 12]);
});

test('records and players decide it: two strong, even teams beat a mismatch', () => {
  const side = (w, gp, score) => ({ w, gp, roster: 3, star: { score, stars: 3, current: true } });
  const m = (id, a, h) => ({ id, away: 'A', home: 'H', startsAt: 1, sides: { A: a, H: h } });
  const ids = rankGames([m('mismatch', side(8, 8, 9), side(0, 8, 2)), m('weak', side(1, 8, 2), side(1, 8, 2)), m('top', side(7, 8, 8), side(6, 8, 8))]).map((x) => x.m.id);
  assert.deepEqual(ids, ['top', 'mismatch', 'weak']);
});

test('the player to watch: best per game this season, older numbers by rating before that, and goalkeepers as goalkeepers', async () => {
  const row = (n, season, gp, pts, more = {}) => ({ n, season, test: false, gp, pts, ast: gp, tka: null, int: gp, ...more });
  const keeper = lineOf([row(31, 'S31', 4, 0)], [{ gp: 4, sv: 30, ga: 20, ast: 4 }]);
  assert.deepEqual([keeper.pos, keeper.stats.map((s) => [s.key, s.value])], ['GK', [['sv', 7.5], ['svp', 60], ['ga', 5], ['ast', 1]]]);
  const pages = {
    once: [row(31, 'S1', 1, 15)], steady: [row(31, 'S1', 6, 36)], vet: [row(30, 'S30', 10, 70)], rated: [row(0, 'T', 5, 99, { test: true }), row(29, 'S29', 8, 16)], new: [],
  };
  const watch = (names) => createWatch({ league: { activeRoster: async () => names.map((name, i) => ({ name, robloxUserId: null, role: 'P', stars: { rated: 5, vet: 3 }[name] ?? null })) }, stats: { player: async ({ name }) => ({ id: null, field: { seasons: pages[name] }, goal: { seasons: [] } }) } });
  const now = await watch(['once', 'steady', 'rated']).star(31, 'PHI', 6);
  assert.deepEqual([now.name, now.season, now.stats[0].value], ['steady', null, 6], 'one big night is not a season');
  assert.ok(!now.stats.some((s) => s.key === 'tka'), 'a stat nobody tracked is left out');
  const before = await watch(['vet', 'rated', 'new']).star(31, 'PHI', 0);
  assert.deepEqual([before.name, before.season, before.stats[0].value], ['rated', 'Season 29', 2], 'not the test season');
  assert.deepEqual([(await watch(['new']).star(31, 'PHI')).stats, await watch([]).star(31, 'PHI')], [[], null]);
});

test('players are shown in uniform: their own picture in the kit, or a faceless player in it, never their everyday avatar', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uniforms-'));
  fs.mkdirSync(path.join(root, 'PHI'));
  fs.writeFileSync(path.join(root, 'PHI', '1-home.webp'), 'home');
  assert.deepEqual(inUniform({ id: '1' }, 'PHI', 'home', root), { src: '../assets/uniforms/PHI/1-home.webp', size: 4 });
  assert.equal(inUniform({ id: '1' }, 'PHI', 'away', root).src, '../assets/uniforms/PHI/1-home.webp', 'the other kit beats no kit');
  fs.writeFileSync(path.join(root, 'PHI', '1-away.webp'), 'away!');
  assert.equal(inUniform({ id: '1' }, 'PHI', 'away', root).src, '../assets/uniforms/PHI/1-away.webp');
  assert.equal(inUniform({ id: '1' }, 'TOR', 'home', root), null, 'a traded player needs a picture in the new kit');
  for (const p of [null, { id: null }, { id: '../PHI/1' }]) assert.equal(inUniform(p, 'PHI', 'home', root), null);

  await add('TOR', 'PHI', MON + 2 * DAY);
  clock = MON + HOUR;
  await featured.refresh();
  const lookup = config.robloxLookup, real = globalThis.fetch;
  config.robloxLookup = true;
  globalThis.fetch = async () => assert.fail('no avatar is looked up');
  try {
    await media.renderFeatured(await featured.current());
  } finally {
    Object.assign(config, { robloxLookup: lookup });
    globalThis.fetch = real;
  }
  const [name, drawn] = rendered.at(-1);
  assert.equal(name, 'featured');
  assert.deepEqual(drawn.avatars, { PHI: null, TOR: null });
  assert.deepEqual(drawn.kits, { PHI: '../assets/jerseys/philadelphia_away_kit.png', TOR: '../assets/jerseys/toronto_home_kit.png' });
});

test('the card still goes up when a figure cannot be drawn', async () => {
  const dir = new URL('../media/templates/', import.meta.url);
  const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8');
  const side = { star: { name: 'Someone', pos: 'F', gp: 0, stats: [] }, gp: 0 };
  const team = (name) => ({ name, nick: name, primary: '#7700FF', secondary: '#00C4FF' });
  const card = { innerHTML: '' };
  let ready;
  const drawn = new Promise((done) => (ready = done));
  const window = { __DATA__: { away: 'PHX', home: 'KYO', stage: 'Season 1', startsAt: MON, sides: { PHX: side, KYO: side }, teams: { PHX: team('Prophecy'), KYO: team('Kitsune') } } };
  const figure3d = async ({ toRight }) => { if (toRight) throw new Error('no canvas'); return 'data:drawn'; };
  const page = vm.createContext({ window, document: { getElementById: () => card }, figure3d, console: quiet, Intl, Date, Promise });
  vm.runInContext(read('lib.js'), page);
  page.FBL = window.FBL ?? vm.runInContext('FBL', page);
  page.FBL.ready = ready;
  vm.runInContext(read('featured.html').match(/<script>([\s\S]*?)<\/script>/)[1], page);
  await drawn;
  assert.match(card.innerHTML, /Prophecy @ Kitsune/);
  assert.deepEqual(card.innerHTML.match(/data-trim src="[^"]*"/g), ['data-trim src="data:drawn"']);
});
