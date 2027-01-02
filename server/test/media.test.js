import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { parseResultEmbed } from '../src/results-parser.js';
import { createMedia, wireMedia, gameMessage, pruneCache, mediaRoutes } from '../src/media.js';
import { config } from '../src/config.js';
import { game1, game3 } from './fixtures/results.js';
import express from 'express';

process.env.FBL_RECAP_WRITER = 'template'; // never call Claude from tests

let db, league, dir;
const rendered = [];
// Stands in for Chromium: writes a tiny file where the PNG would go.
const renderer = { render: async (template, data, out) => (rendered.push({ template, data }), fs.writeFileSync(out, `png:${template}`)) };
const quiet = { log() {}, warn() {}, error() {} };

before(async () => {
  db = await freshDb();
  league = createLeague(db, { resolveNames: async () => new Map() });
  await db('seasons').insert({ number: 31, name: 'Test Season', is_current: true, team_star_cap: 25 });
  for (const [code, name] of [['PHI', 'Philadelphia Phantoms'], ['NOR', 'Northern Nightmares']])
    await db('teams').insert({ code, slug: code.toLowerCase(), name, abbreviation: code, active: true, primary_color: '#111111', secondary_color: '#FF8C00' });
  await league.ingestResult(parseResultEmbed(game1), { season: 31 });
  await league.ingestResult(parseResultEmbed(game3), { season: 31 });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-media-'));
});
after(async () => {
  await db.destroy();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a saved game is rebuilt from the database with its awards, overtime and goalkeeper minutes', async () => {
  const media = createMedia({ db, league, dir, renderer, logger: quiet });
  const r = await media.gameResult('20261212-015316-0d5832');
  assert.deepEqual(r.teams, ['Northern Nightmares', 'Philadelphia Phantoms']);
  assert.deepEqual(r.score, { 'Northern Nightmares': 18, 'Philadelphia Phantoms': 20 });
  assert.equal(r.overtime, true);
  assert.equal(r.winner, 'Philadelphia Phantoms');
  assert.equal(r.awards.mvp.player, 'p2kuru');
  assert.equal(r.awards.goalkeeper.player, 'xWideRecieverx');
  assert.equal(r.awards.defensive.player, 's0nguapo');
  const phi = r.box['Philadelphia Phantoms'].players;
  assert.equal(phi.reduce((a, p) => a + p.pts, 0), 20);
  assert.equal(phi.reduce((a, p) => a + p.sv, 0), 12); // field players who kept goal keep their saves
  assert.equal(await media.gameResult('nope'), null);
});

test('renders the three images and a recap once, then serves them from the cache', async () => {
  const media = createMedia({ db, league, dir, renderer, logger: quiet });
  rendered.length = 0;
  const out = await media.renderGame('20261212-015316-0d5832');
  assert.deepEqual(rendered.map((x) => x.template), ['final', 'boxscore', 'potg']);
  const data = rendered[0].data;
  assert.deepEqual([data.away, data.home, data.ot, data.potg.name, data.potg.team], ['NOR', 'PHI', true, 'p2kuru', 'NOR']);
  assert.equal(data.teams.PHI.jersey, 'philadelphia_home_alt1'); // arena jersey on top of DB colours
  assert.match(out.recap.headline, /Philadelphia Phantoms .* Northern Nightmares 20-18 in OT/);
  assert.ok(fs.existsSync(path.join(out.dir, 'recap.json')));
  const again = await media.renderGame('20261212-015316-0d5832');
  assert.equal(again.cached, true);
  assert.equal(rendered.length, 3);
  const msg = gameMessage(again);
  assert.match(msg.content, /FINAL \(OT\).*Northern Nightmares 18 - 20 Philadelphia Phantoms/);
  assert.equal(msg.files.length, 3);
  assert.equal(msg.embeds[0].image.url, 'attachment://final.png');
});

test('posts only for a new final, only when a channel is set, never for backfills', async () => {
  const sent = [];
  const client = { channels: { fetch: async (id) => ({ send: async (m) => sent.push({ id, m }) }) } };
  const office = { events: new EventEmitter() };
  const media = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-media-')), renderer, logger: quiet });
  const settle = () => new Promise((r) => setTimeout(r, 50));
  const old = config.mediaChannelId;
  try {
    config.mediaChannelId = '';
    wireMedia(client, { office, league, db, media, logger: quiet });
    office.events.emit('final', { gameId: '20261212-010220-0d5832', created: true });
    await settle();
    assert.equal(sent.length, 0);

    config.mediaChannelId = '123';
    const office2 = { events: new EventEmitter() };
    wireMedia(client, { office: office2, league, db, media, logger: quiet });
    office2.events.emit('final', { gameId: '20261212-010220-0d5832', created: true, backfill: true });
    office2.events.emit('final', { gameId: '20261212-010220-0d5832', created: false });
    await settle();
    assert.equal(sent.length, 0);
    office2.events.emit('final', { gameId: '20261212-010220-0d5832', created: true });
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, '123');
    // A broken channel is logged, not thrown.
    const office3 = { events: new EventEmitter() };
    wireMedia({ channels: { fetch: async () => { throw new Error('Missing Access'); } } }, { office: office3, league, db, media, logger: quiet });
    office3.events.emit('final', { gameId: '20261212-010220-0d5832', created: true });
    await settle();
  } finally {
    config.mediaChannelId = old;
  }
});

test('players of the week and standings come from this season\'s games', async () => {
  const media = createMedia({ db, league, dir, renderer, logger: quiet });
  const week = await media.weekData({ until: Date.now() + 1000 });
  const [old] = await db('games').where({ status: 'final' });
  await db('games').where({ id: old.id }).update({ starts_at: Date.now() - 20 * 86400000 }); // edited today, played weeks ago
  const later = await media.weekData({ until: Date.now() + 1000 });
  await db('games').where({ id: old.id }).update({ starts_at: old.starts_at });
  assert.notDeepEqual(later, week);
  assert.ok(week.cards.length >= 1 && week.cards.length <= 4);
  assert.equal(new Set(week.cards.map((c) => c.name.toLowerCase())).size, week.cards.length);
  assert.ok(week.teams[week.cards[0].team]?.name);
  const st = await media.standingsData();
  const phi = st.groups[0].rows.find((r) => r.team === 'PHI');
  assert.deepEqual([phi.w, phi.l], [2, 0]);
});

test('preview routes answer 404 for unknown games and 503 when rendering fails', async () => {
  const app = express();
  const broken = createMedia({ db, league, dir: fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-media-')), renderer: { render: async () => { throw new Error('no Chromium'); } }, logger: quiet });
  mediaRoutes(app, broken, quiet);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/media/games/nope/final.png`)).status, 404);
    assert.equal((await fetch(`${base}/media/games/20261212-010220-0d5832/secret.txt`)).status, 404);
    assert.equal((await fetch(`${base}/media/games/20261212-010220-0d5832/final.png`)).status, 503);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test('the cache drops its oldest entries past the size cap', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-cache-'));
  for (const [i, name] of ['a', 'b', 'c'].entries()) {
    fs.mkdirSync(path.join(d, name));
    fs.writeFileSync(path.join(d, name, 'x.png'), Buffer.alloc(1000));
    const t = new Date(Date.now() - (3 - i) * 60000);
    fs.utimesSync(path.join(d, name), t, t);
  }
  assert.equal(pruneCache(d, 2500), 1);
  assert.deepEqual(fs.readdirSync(d).sort(), ['b', 'c']);
  fs.rmSync(d, { recursive: true, force: true });
});

test('standings leave out folded teams that never played', async () => {
  await db('teams').insert({ code: 'WPG', slug: 'wpg', name: 'Winnipeg Snowpiercers', abbreviation: 'WPG', active: false });
  const media = createMedia({ db, league, dir, renderer, logger: quiet });
  const st = await media.standingsData();
  assert.ok(!st.groups[0].rows.some((r) => r.team === 'WPG'));
  assert.ok(st.groups[0].rows.some((r) => r.team === 'NOR'));
});

test('cached images made with an older look are rendered again', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-media-'));
  const media = createMedia({ db, league, dir: d, renderer, logger: quiet });
  const first = await media.renderGame('20261212-010220-0d5832');
  assert.equal((await media.renderGame('20261212-010220-0d5832')).cached, true);
  fs.writeFileSync(path.join(first.dir, 'version'), 'old-look');
  assert.equal((await media.renderGame('20261212-010220-0d5832')).cached, false);
});

test('draft picks get a card with the team, owner and the player\'s profile, posted only when set up', async () => {
  await db('draft_picks').insert({ season: 31, overall: 3, round: 1, team: 'PHI', player_name: 'bobe_rt', player_key: 'bobe_rt', roblox_user_id: null, stars: 4.5, roster_id: 1, transaction_id: 1, created_at: Date.now() });
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-media-'));
  const media = createMedia({ db, league, dir: d, renderer, logger: quiet });
  const data = await media.pickData(31, 3);
  assert.deepEqual([data.overall, data.round, data.team, data.player.name, data.player.stars], [3, 1, 'PHI', 'bobe_rt', 4.5]);
  assert.equal(data.teams.PHI.name, 'Philadelphia Phantoms');
  assert.equal(await media.pickData(31, 99), null);
  rendered.length = 0;
  assert.ok((await media.renderPick(31, 3)).file.endsWith('31-3.png'));
  assert.equal(rendered[0].template, 'pick');

  const sent = [];
  const client = { channels: { fetch: async (id) => ({ send: async (m) => sent.push({ id, m }) }) } };
  const settle = () => new Promise((r) => setTimeout(r, 50));
  const old = [config.mediaChannelId, config.mediaDraftChannelId, config.mediaDraftRounds];
  try {
    const office = { events: new EventEmitter() };
    config.mediaChannelId = ''; config.mediaDraftChannelId = ''; config.mediaDraftRounds = 0;
    wireMedia(client, { office, league, db, media, logger: quiet });
    office.events.emit('transaction', { kind: 'draft', overall: 3, round: 1, result: { season: 31 } });
    await settle();
    assert.equal(sent.length, 0); // no channel: nothing posts

    const office2 = { events: new EventEmitter() };
    config.mediaDraftChannelId = '77'; config.mediaDraftRounds = 2;
    wireMedia(client, { office: office2, league, db, media, logger: quiet });
    office2.events.emit('transaction', { kind: 'draft', overall: 30, round: 3, result: { season: 31 } }); // past the rounds setting
    office2.events.emit('transaction', { kind: 'sign', result: {} });
    office2.events.emit('transaction', { kind: 'draft', overall: 3, round: 1, result: { season: 31 } });
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].id, '77');
    assert.match(sent[0].m.content, /Round 1, pick 3.*Philadelphia Phantoms select \*\*bobe_rt\*\*/);
  } finally {
    [config.mediaChannelId, config.mediaDraftChannelId, config.mediaDraftRounds] = old;
  }
});

test('the graphics never type a symbol their Latin-only fonts lack: the server would draw an empty box', () => {
  const dir = new URL('../media/templates/', import.meta.url);
  for (const f of fs.readdirSync(dir)) {
    const odd = fs.readFileSync(new URL(f, dir), 'utf8').match(/[\u2190-\u2bff\u{1f000}-\u{1faff}]|&star|&#9733|\\u26/gu);
    assert.equal(odd, null, `${f} types ${odd}. Draw it instead, like FBL.star()`);
  }
});
