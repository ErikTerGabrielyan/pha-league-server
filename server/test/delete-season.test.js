// /delete-season: a finished test season goes for good, everything else stays, and a restart can't bring it back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './helpers.js';
import { createBackups } from '../src/backup.js';
import { handleDeleteSeason, handleDeleteSeasonButton } from '../src/bot/season-commands.js';
import { refreshFromSeed } from '../src/db/import-league.js';
import { openDb } from '../src/db/index.js';
import { createSeasonDelete } from '../src/delete-season.js';
import { createLeague } from '../src/league.js';
import { createLiveFeed } from '../src/live-feed.js';
import { createSignups } from '../src/signups.js';

const seed = (f) => JSON.parse(fs.readFileSync(new URL(`../seed/${f}`, import.meta.url), 'utf8'));
const data = seed('league.json'), liveSeed = seed('live.json');
const quiet = { log() {}, error() {}, warn() {} };
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fbl-delete-')), 'fbl.sqlite');
const backups = createBackups({ file, databaseUrl: '', commit: '', log: quiet });
const KEPT = ['account_links', 'signups', 'star_votes', 'owner_applications', 'facilities', 'facility_servers', 'facility_guests', 'history_claims', 'player_positions', 'roblox_names', 'team_names', 'players'];

let db, league, del, feed0, kept0;
const restart = () => refreshFromSeed(db, data, { live: liveSeed, log() {} });
const open = async () => { db = await openDb({ databaseUrl: '', sqliteFile: file }); league = createLeague(db, { resolveNames: null, leagueTeamsOnly: false }); del = createSeasonDelete({ db, league, backups }); };
const keptRows = async () => Object.fromEntries(await Promise.all([...KEPT, 'teams'].map(async (t) => [t, await db(t)])));
/** The public feed without season 0 and without what always changes. */
function history(feed) {
  const old = (l) => l.filter((x) => Number(x.s ?? x.n ?? x.season) >= 1 && Number(x.s ?? x.n ?? x.season) <= 30);
  return {
    seasons: old(feed.seasons), transactions: old(feed.transactions), rosters: feed.rosters['30'], hof: feed.hof, records: feed.records, champions: feed.champions, awards: feed.awards, draft: feed.draft, teams: feed.teams, aka: feed.aka, avatars: feed.avatars,
    players: feed.players.map((p) => ({ name: p.name, f: old(p.f ?? []), gk: old(p.gk ?? []) })).filter((p) => p.f.length + p.gk.length).sort((a, b) => (a.name < b.name ? -1 : 1)),
  };
}
const result = (gameId, postedAt) => ({ gameId, postedAt, teams: ['Toronto', 'Kyoto'].map((c) => liveTeams[c]), score: { [liveTeams.Toronto]: 3, [liveTeams.Kyoto]: 1 }, box: {}, awards: {} });
const liveTeams = { Toronto: data.teams.TOR.name, Kyoto: data.teams.KYO.name };

before(async () => {
  await open();
  await restart();
  const at = Date.now();
  await db('account_links').insert({ roblox_user_id: '10', roblox_username: 'Ten', discord_user_id: '1000000', link_type: 'main', linked_at: at });
  const signups = createSignups({ db });
  await signups.setOpen(true);
  await signups.add({ user: '10', name: 'TenTen', position: 'Goalkeeper', experience: 'New' });
  await db('star_votes').insert({ round: 'Season 1', roblox_user_id: '10', discord_user_id: '5', stars: 3, updated_at: at });
  await db('bot_settings').insert({ key: 'star_final:season 1', value: JSON.stringify({ season: 'Season 1', closedAt: at, players: [{ id: '10', name: 'TenTen', stars: 3, exact: 3, votes: 1 }] }), updated_at: at });
  await db('facilities').insert({ team: 'TOR', server_id: 'x', status: 'open', updated_at: at });
  await db('teams').where({ code: 'TOR' }).update({ logo_asset_id: '77' });
  const g = liveSeed.games[0].id;
  await db('games').insert({ id: 'next', season: 0, status: 'scheduled', home: 'TOR', away: 'KYO', starts_at: at + 1e7, updated_at: at });
  await db('stories').insert([{ id: 'a', title: 'test', game_id: g, created_at: at }, { id: 'b', title: 'general', game_id: null, created_at: at }]);
  await db('checkins').insert({ game_id: 'next', starts_at: 1, roblox_user_id: '10', player_name: 'TenTen', team: 'TOR', answer: 'in', updated_at: at });
  await db('reminder_posts').insert({ game_id: 'next', starts_at: 1, kind: 'checkin', status: 'posted', updated_at: at });
  for (const [kind, ref] of [['recap', g], ['preview', 'next@2027-01-02'], ['weekly', '2026-12-28']]) await db('media_posts').insert({ kind, ref, status: 'posted', updated_at: at });
  await db('offers').insert({ season: 0, kind: 'move', from_team: 'TOR', to_team: 'KYO', game_id: 'next', payload: '{}', created_at: at, expires_at: at + 1e9 });
  await db('ratings').insert({ season: 0, player_key: 'tenten', player_name: 'TenTen', stars: 1, rated_at: at });
  const post = { season: 0, roblox_user_id: '10', note: '', background: 'x', card: '{}', created_at: at };
  await db('portal_posts').insert({ ...post, kind: 'lft', discord_user_id: '1000000' });
  await db('portal_interest').insert({ post_id: 1, roblox_user_id: '11', player_name: 'El', created_at: at });
  await db('trade_block').insert({ ...post, team: 'TOR', player_name: 'TenTen', added_by: '1' });
  for (const [key, value] of [['schedule_made:0', ['next']], ['schedule_draft', { id: 'd', season: { number: 0 } }], ['draft_pool', 'linked']]) await db('bot_settings').insert({ key, value: JSON.stringify(value), updated_at: at });
  await createLiveFeed(db).decorate({ games: [], season: 0 }); // makes its table
  const replay = { job: 'j', home: 'TOR', away: 'KYO', status: 'final', started_at: 1, data: Buffer.from('x') };
  await db('live_games').insert([{ ...replay, id: 'r1', result_id: g, updated_at: at }, { ...replay, id: 'r2', result_id: null, updated_at: 5 }, { ...replay, id: 'r3', result_id: null, updated_at: at }]);
  feed0 = await league.publicLeague();
  kept0 = await keptRows();
});
after(() => db.destroy());

test('the current season and real seasons are refused', async () => {
  await assert.rejects(del.preview(0), { code: 'current_season' });
  await assert.rejects(del.remove(0), { code: 'current_season' });
  await assert.rejects(del.remove(30), { code: 'real_season' });
  await assert.rejects(del.remove(99), { code: 'no_season' });
  assert.equal(backups.list().filter((b) => b.reason === 'before-delete').length, 0);
});

test('after /new-season it asks first, only for staff, and nothing goes without a copy', async () => {
  const r = await league.startSeason({ name: 'Season 1' });
  assert.deepEqual([r.number, r.rated], [31, 1]);
  assert.deepEqual(await del.choices(), [{ number: 0, name: 'FBL Test Season 0' }]);
  await assert.rejects(createSeasonDelete({ db, league, backups: { enabled: false } }).remove(0), { code: 'no_backup' });
  await assert.rejects(createSeasonDelete({ db, league, backups: { enabled: true, make() { throw new Error('disk full'); } } }).remove(0), /disk full/);
  const i = (admin) => { const sent = []; const say = (m) => { sent.push(m); }; return { sent, customId: 'delseason:0', user: { id: '9' }, memberPermissions: { has: () => admin }, member: { permissions: { has: () => admin }, roles: { cache: [] } }, options: { getInteger: () => 0 }, deferReply() {}, reply: say, editReply: say, update: say }; };
  const no = i(false);
  await handleDeleteSeason(no, { seasonDelete: del });
  await handleDeleteSeasonButton(no, { seasonDelete: del });
  assert.ok(no.sent.length === 2 && no.sent.every((m) => /can't delete/.test(m.content)));
  const yes = i(true);
  await handleDeleteSeason(yes, { seasonDelete: del });
  const text = yes.sent[0].embeds[0].toJSON().description;
  assert.match(text, /\*\*15\*\* games/);
  assert.match(text, /Still have an owner:\*\* .*Toronto/);
  assert.equal((await db('games').where({ season: 0 })).length, 15, 'looking deletes nothing');
  await handleDeleteSeasonButton(yes, { seasonDelete: del });
  assert.match(yes.sent.at(-1), /^Deleted\. \*\*15\*\* games/);
});

test('everything of the season is gone and everything else is as it was', async () => {
  for (const t of ['roster', 'transactions', 'games', 'offers', 'ratings', 'draft_picks', 'portal_posts', 'trade_block']) assert.equal((await db(t).where({ season: 0 })).length, 0, t);
  for (const t of ['stat_lines', 'checkins', 'reminder_posts', 'portal_interest']) assert.equal((await db(t)).length, 0, t);
  assert.deepEqual((await db('stories')).map((s) => s.id), ['b']);
  assert.deepEqual((await db('media_posts')).map((s) => s.kind), ['weekly']);
  assert.deepEqual((await db('live_games')).map((s) => s.id), ['r3'], 'a game played since keeps its replay');
  const keys = (await db('bot_settings')).map((s) => s.key);
  assert.ok(!keys.includes('schedule_made:0') && !keys.includes('schedule_draft') && keys.includes('draft_pool') && keys.includes('star_final:season 1') && keys.includes('signups'));
  assert.deepEqual(await keptRows(), kept0);
  assert.deepEqual((await db('ratings')).map((r) => [Number(r.season), r.player_name, Number(r.stars)]), [[31, 'TenTen', 3]]);
  assert.equal((await db('transactions').where({ season: 30 })).length, 48);

  const feed = await league.publicLeague();
  assert.deepEqual(history(feed), history(feed0));
  assert.ok(history(feed).players.length > 300);
  assert.deepEqual([feed.league.currentSeason, feed.league.currentSeasonName], [31, 'Season 1']);
  assert.ok(!feed.seasons.some((s) => s.n === 0) && !feed.rosters['0'] && !/Test Season/.test(JSON.stringify(feed)));
  assert.ok(!feed.players.some((p) => [...(p.f ?? []), ...(p.gk ?? [])].some((r) => r.s === 0)));
  const live = await league.publicLive();
  assert.deepEqual([live.season, live.games, live.transactions, live.rosters], [31, [], [], {}]);
});

test('restarts, a changed history file and old result posts do not bring it back', async () => {
  const snap = async () => JSON.stringify({ ...(await league.publicLeague()), updatedAt: 0 });
  const was = await snap();
  assert.equal(await restart(), false, 'nothing to import');
  assert.equal(await snap(), was);
  assert.equal(await refreshFromSeed(db, { ...data, hof: [...data.hof, { class: 99, player: 'New' }] }, { live: liveSeed, log() {} }), true);
  assert.equal(await restart(), true);
  assert.equal(await snap(), was);
  assert.deepEqual((await db('seasons').where({ is_current: true })).map((s) => s.number), [31]);
  assert.equal((await db('roster')).length, 0, 'nor does a past season get rosters back');

  const last = Math.max(...liveSeed.games.map((g) => Date.parse(`${g.date}T${g.time ?? '12:00'}:00-05:00`)));
  await assert.rejects(league.ingestResult(result(liveSeed.games[0].id, last + 1e9), { source: 'game' }), { code: 'deleted_season' });
  await assert.rejects(league.ingestResult(result('never-saved', last - 1000)), { code: 'deleted_season' });
  assert.equal((await league.ingestResult(result('new-one', last + 1e9))).season, 31);
  await db('games').where({ id: 'new-one' }).del();
  assert.equal(await league.nextSeasonNumber(), 32);
});

test('the copy from before brings all of it back, and a restart keeps it', async () => {
  const [copy] = backups.list().filter((b) => b.reason === 'before-delete');
  backups.requestRestore(copy.name);
  await db.destroy();
  backups.onStart();
  await open();
  assert.equal(await restart(), false);
  assert.equal((await db('games').where({ season: 0 })).length, 15);
  const feed = await league.publicLeague();
  assert.deepEqual(history(feed), history(feed0));
  assert.deepEqual(feed.seasons.find((s) => s.n === 0), feed0.seasons.find((s) => s.n === 0));
  assert.deepEqual(feed.players, feed0.players);
  assert.deepEqual(await keptRows(), kept0);
  await del.remove(0); // and it can be deleted again
  assert.equal((await db('games')).length, 0);
});
