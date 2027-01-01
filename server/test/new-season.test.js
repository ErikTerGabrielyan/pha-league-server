import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
// /new-season: used numbers are refused, and a season can start with no owners.
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { importLeague } from '../src/db/import-league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { handleSchedule } from '../src/bot/office-bot.js';
import { handleNewSeason } from '../src/bot/season-commands.js';

let db, league, office;
const seasons = [{ n: 0, name: 'Test', test: true, standings: [] }, { n: 1, standings: [] }, { n: 30, standings: [] }];
before(async () => {
  db = await freshDb();
  await importLeague(db, { league: { currentSeason: 0, starCap: 25 }, teams: { AAA: { name: 'Alphas' }, BBB: { name: 'Betas' } }, seasons, rosters: { 0: { AAA: [{ name: 'p1', stars: 2 }], BBB: [{ name: 'p2', stars: 1 }] } } }, { log: () => {} });
  league = createLeague(db, { resolveNames: null });
  office = createOffice(db, league, { linksFor: async () => [] });
  await office.setOwner({ team: 'AAA', robloxUserId: '10' });
  await office.setOwner({ team: 'BBB', robloxUserId: '20' });
  for (const kind of ['sign', 'trade', 'move']) {
    await db('offers').insert({ kind, season: 0, status: 'pending', from_team: 'AAA', to_player: '30', payload: '{}', created_at: Date.now(), expires_at: Date.now() + 1e9 });
  }
});
after(() => db.destroy());

const owners = async () => (await db('teams').whereNotNull('owner_roblox_id').orderBy('code')).map((t) => t.owner_roblox_id);
async function run(options) {
  let sent;
  const get = (k) => options[k] ?? null;
  await handleNewSeason({ options: { getString: get, getInteger: get, getNumber: get, getBoolean: get }, reply: (m) => (sent = m) }, { league });
  return sent.embeds[0].toJSON().description;
}

test('a number already in the history is refused and nothing changes', async () => {
  const before = await db('seasons').orderBy('number');
  await assert.rejects(run({ name: 'Season 1', number: 1, clear_owners: true }), { code: 'season_exists' });
  await assert.rejects(run({ name: 'Season 1', number: 0 }), { code: 'season_exists' }, 'nor can a test season become a real one');
  await db('seasons').where({ number: 30 }).del(); // still known from the seeded history
  await assert.rejects(run({ name: 'Season 1', number: 30 }), { code: 'season_exists' });
  await db('seasons').insert(before.find((s) => s.number === 30));
  assert.deepEqual(await db('seasons').orderBy('number'), before);
  assert.deepEqual(await owners(), ['10', '20']);
  assert.equal((await db('offers').where({ status: 'pending' })).length, 3);
});

test('owners stay unless asked, and the reply says so', async () => {
  assert.match(await run({ name: 'Test', number: 0, test: true }), /2 teams\*\* kept their owner/);
  assert.deepEqual(await owners(), ['10', '20']);
});

test('Season 1 starts on a free number with no owners, and the reply lists who they were', async () => {
  const text = await run({ name: 'Season 1', clear_owners: true });
  assert.match(text, /AAA \(Roblox ID 10\), BBB \(Roblox ID 20\)/);
  assert.match(text, /withdrawn: \*\*2\*\*/);
  const cur = await db('seasons').where({ is_current: true });
  assert.deepEqual(cur.map((s) => [s.number, s.name]), [[31, 'Season 1']]);
  assert.deepEqual(await owners(), []);
  assert.deepEqual(await office.teamsManagedBy({ robloxUserId: '10' }), []);
  assert.deepEqual((await db('offers').where({ status: 'pending' })).map((o) => o.kind), ['move']);
  assert.equal((await db('roster').where({ season: 0 })).length, 2, 'the old rosters are kept');
  assert.equal((await db('roster').where({ season: 31 })).length, 0);
});

test('the test season stays out of the new one, and its stats can still be looked up', async () => {
  const at = Date.now();
  const game = (id, season, status, more = {}) => db('games').insert({ id, season, status, home: 'AAA', away: 'BBB', home_score: 2, away_score: 1, starts_at: at + (status === 'final' ? -1e6 : 1e6), updated_at: at, ...more });
  await game('t-final', 0, 'final'); await game('t-next', 0, 'scheduled'); await game('t-late', 0, 'postponed');
  await game('s-final', 31, 'final'); await game('s-next', 31, 'scheduled'); await game('s-late', 31, 'postponed');
  await db('stat_lines').insert({ game_id: 't-final', player_name: 'p1', team: 'AAA', pos: 'F', pts: 2, min: 10 });
  for (const [title, game_id] of [['old', 't-final'], ['new', 's-final'], ['general', null]]) await db('stories').insert({ kicker: 'K', title, dek: '', body: '[]', game_id, created_at: at });

  const hub = createHub({ db, league, office, linking: { getLinkByRoblox: async () => null } });
  const v = await hub.view('');
  assert.deepEqual(v.schedule.map((g) => g.id).sort(), ['s-final', 's-next']);
  assert.ok(!JSON.stringify(v).includes('t-'), 'nothing else names a test game');
  assert.match(JSON.stringify(v), /s-late/);
  let sent;
  await handleSchedule({ options: { getSubcommand: () => 'list', getString: () => null }, reply: (m) => (sent = m) }, { office, league });
  const text = sent.embeds[0].toJSON().description;
  assert.match(text, /s-next/); assert.doesNotMatch(text, /t-next/);
  assert.deepEqual((await league.publicLive()).stories.map((s) => s.title).sort(), ['general', 'new']);

  const old = await hub.stats.leaders({ season: 0 });
  assert.equal(old.leaders.find((l) => l.players.length).players[0].name, 'p1');
  assert.deepEqual(old.seasons.find((s) => s.n === 0), { n: 0, name: 'Test', test: true });
  assert.equal('test' in old.seasons.find((s) => s.n === 31), false);

  // While the test season is the current one, it shows as before.
  await run({ name: 'Test', number: 0, test: true });
  assert.deepEqual((await hub.view('')).schedule.map((g) => g.id).sort(), ['t-final', 't-next']);
  assert.ok((await league.publicLive()).stories.some((s) => s.title === 'old'));
});
