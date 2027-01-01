import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { freshDb } from './helpers.js';
import { createLeague } from '../src/league.js';
import { createOffice } from '../src/office.js';
import { createHub } from '../src/hub.js';
import { createApi } from '../src/api.js';
import { importLeague } from '../src/db/import-league.js';
import { addUp, awardRaces, createStats } from '../src/stats.js';

const feed = (over = {}) => ({
  league: { currentSeason: 3 },
  teams: { AAA: { name: 'Alpha Apes', primary: '#111111', secondary: '#FFFFFF' }, BBB: { name: 'Beta Bears', primary: '#222222' }, OLD: { name: 'Old Owls', primary: '#333333' } },
  seasons: [{ n: 0, name: 'Test Season 0', short: 'TS0', test: true }, { n: 1 }, { n: 2 }, { n: 3, name: 'Season 3' }],
  players: [
    { name: 'Vet', f: [{ s: 0, t: 'AAA', pts: 99, ast: 9, gp: 5 }, { s: 1, t: 'OLD', pts: 20, ast: 5, gp: null }, { s: 2, t: 'OLD', pts: 30, ast: 6, tka: 4, int: 3, gp: 10, as: 'OldVet' }, { s: 3, t: 'AAA', pts: 40, ast: 10, tka: 5, int: 5, gp: 4 }], gk: [] },
    { name: 'Newbie', f: [{ s: 0, t: 'BBB', pts: 5, ast: 1, gp: 1 }, { s: 3, t: 'BBB', pts: 30, ast: 4, tka: 2, int: 2, gp: 4 }], gk: [] },
    { name: 'Wall', f: [{ s: 3, t: 'BBB', pts: 0, ast: 2, tka: 20, int: 9, gp: 4 }], gk: [] },
    { name: 'Keeper', f: [{ s: 2, t: 'OLD', pts: 0, ast: 1, gp: 9 }], gk: [{ s: 2, t: 'OLD', sv: 120, ga: 90, gp: 9 }, { s: 3, t: 'AAA', sv: 50, ga: 30, w: 3, l: 1, gp: 4 }] },
    { name: 'Mixer', f: [{ s: 2, t: 'OLD', pts: 1, ast: 0, gp: 1 }, { s: 3, t: 'BBB', pts: 15, ast: 5, tka: 3, int: 3, gp: 4 }], gk: [{ s: 3, t: 'BBB', sv: 25, ga: 30, w: 1, l: 3, gp: 3 }] },
  ],
  awards: { 2: [{ award: 'Most Valuable Player', player: 'OldVet', team: 'Old Owls' }] },
  champions: [{ s: 2, team: 'Old Owls', mvp: 'Keeper', coMvp: 'Vet' }],
  champRosters: { 2: ['OldVet', 'Keeper'] },
  hof: [{ class: '', player: 'Vet' }],
  avatars: { vet: { id: 77, name: 'Vet' } },
  aka: { Vet: ['OldVet'] },
  ...over,
});
const stats = (f = feed()) => createStats({ league: { publicLeague: async () => f } });

test('untracked stats stay unknown, and averages only use games where the stat was kept', () => {
  const o = addUp([{ gp: null, pts: 20 }, { gp: 10, pts: 30, tka: 4 }], ['gp', 'pts', 'tka', 'int']);
  assert.equal(o.pts, 50);
  assert.equal(o.int, null);
  assert.deepEqual(o.per.pts, { avg: 3, games: 10 });
});

test('a player page: career without the test season, old names, awards and titles', async () => {
  const p = await stats().player({ name: 'oldvet' });
  assert.equal(p.name, 'Vet');
  assert.equal(p.id, '77');
  assert.equal(p.seasons, 3);
  assert.equal(p.field.career.pts, 90);
  assert.equal(p.field.career.min, null);
  assert.deepEqual(p.field.seasons.map((r) => r.season), ['S3', 'S2', 'S1', 'TS0']);
  assert.equal(p.field.seasons[1].as, 'OldVet');
  assert.equal(p.goal.career, null);
  assert.deepEqual(p.awards.map((a) => a.award), ['Finals MVP', 'Most Valuable Player']);
  assert.deepEqual(p.titles, [{ season: 'S2', team: 'Old Owls', code: 'OLD' }]);
  assert.deepEqual(p.hof, { class: null });
  assert.equal(p.teams.OLD.name, 'Old Owls');
  assert.equal((await stats().player({ id: '77' })).name, 'Vet');
  await assert.rejects(stats().player({ name: 'Nobody' }), /no league stats/);
});

test('leaders: this season, all-time without the test season, and per game', async () => {
  const s = stats();
  const now = await s.leaders();
  assert.equal(now.name, 'Season 3');
  assert.deepEqual(now.leaders[0].players.slice(0, 2).map((p) => [p.rank, p.name, p.value]), [[1, 'Vet', 40], [2, 'Newbie', 30]]);
  assert.equal((await s.leaders({ season: 'all' })).leaders[0].players[0].value, 90);
  assert.equal((await s.leaders({ season: '3', per: 'game' })).leaders[0].players[0].value, 10);
  await assert.rejects(s.leaders({ season: '55' }), /no stats/);
  await assert.rejects(s.leaders({ season: 'x' }), /no stats/);
});

test('award races', async () => {
  const r = await stats().races();
  const of = (id) => r.races.find((x) => x.id === id);
  const names = (id) => of(id).players.map((p) => p.name);
  assert.deepEqual(r.races.map((x) => x.id), ['mvp', 'opoty', 'dpoty', 'gkoty', 'roty', 'mdia', 'calvitronic']);
  assert.equal(names('mvp')[0], 'Vet');
  assert.ok(!names('opoty').includes('Vet'), 'the MVP leader is not in the OPOTY race');
  assert.equal(names('opoty')[0], 'Newbie');
  assert.equal(names('dpoty')[0], 'Wall');
  assert.equal(names('gkoty')[0], 'Keeper');
  assert.deepEqual(names('roty'), ['Newbie', 'Wall'], 'the test season does not use up a rookie year');
  assert.deepEqual(names('mdia'), ['Mixer']);
  assert.equal(names('calvitronic')[0], 'Vet');
  assert.deepEqual(of('mvp').last, { name: 'Vet', season: 'S2' });
  assert.equal(of('calvitronic').players[0].share, 67); // 50 of Alpha's 75
  assert.equal(of('calvitronic').players[0].times, 2); // and twice the keeper's 25
});

test('a carry needs numbers of their own, and a team of one still counts', () => {
  const one = (name, t, pts) => ({ name, team: t, gp: 3, pts, byTeam: [{ t, gp: 3, pts }] });
  const list = awardRaces([one('Star', 'AAA', 100), one('Second', 'AAA', 50), one('Lone', 'BBB', 30), one('Tiny', 'CCC', 4), one('Tinier', 'CCC', 1), one('Agent', 'FA', 90)]).find((r) => r.id === 'calvitronic').players;
  assert.deepEqual(list.map((p) => [p.name, p.times, p.share]), [['Lone', null, 100], ['Star', 2, 67]]);
});

test('best single seasons leave out test seasons and say which season', async () => {
  const d = await stats().leaders({ season: 'best' });
  assert.equal(d.season, 'best');
  assert.deepEqual(d.leaders[0].players.slice(0, 3).map((p) => [p.rank, p.name, p.season, p.team, p.value]), [[1, 'Vet', 'S3', 'AAA', 40], [2, 'Newbie', 'S3', 'BBB', 30], [2, 'Vet', 'S2', 'OLD', 30]].sort((a, b) => a[0] - b[0] || (a[2] < b[2] ? -1 : 1)));
  assert.ok(d.leaders[0].players.every((p) => p.value !== 99 && p.season !== 'TS0'));
});

test('every winner of each award, under the name they use now', async () => {
  const d = await stats().awards();
  assert.deepEqual(d.awards.map((a) => [a.name, a.winners.map((w) => w.name)]), [['Most Valuable Player', ['Vet']], ['Finals MVP', ['Keeper', 'Vet']]]);
  assert.deepEqual(d.awards[0].winners[0], { season: 'S2', name: 'Vet', id: '77', team: 'OLD' });
  assert.equal(d.teams.OLD.name, 'Old Owls');
  const f = feed({ awards: {}, champions: [] });
  assert.deepEqual((await stats(f).awards()).awards, []);
});

test('a season that starts again from 1 is still the newest, and its rookies are those without any other season', async () => {
  const f = feed();
  f.league.currentSeason = 31;
  f.seasons.push({ n: 31, name: 'Season 1' });
  f.players.push({ name: 'Fresh', f: [{ s: 31, t: 'AAA', pts: 3, gp: 1 }], gk: [] });
  f.players[0].f.push({ s: 31, t: 'BBB', pts: 9, gp: 1 });
  const s = stats(f);
  assert.deepEqual((await s.races()).races.find((x) => x.id === 'roty').players.map((p) => p.name), ['Fresh']);
  assert.equal((await s.player({ name: 'Vet' })).team, 'BBB');
});

test('no games yet: the races are empty, not an error', async () => {
  assert.ok(awardRaces([]).every((r) => r.players.length === 0));
  const f = feed();
  f.league.currentSeason = 9;
  f.seasons.push({ n: 9, name: 'Season 9' });
  const s = stats(f);
  assert.ok((await s.races()).races.every((r) => r.players.length === 0));
  assert.ok((await s.leaders()).leaders.every((l) => l.players.length === 0));
});

// The scores were chosen because they agree with who really won. If a change to them or to the history breaks that, say so.
test('the race scores agree with the real winners of Seasons 10 to 30', async () => {
  const data = JSON.parse(fs.readFileSync(new URL('../seed/league.json', import.meta.url)));
  const hits = {};
  for (let s = 10; s <= 30; s++) {
    const f = { ...structuredClone(data), league: { currentSeason: s } };
    f.players = f.players.map((p) => ({ ...p, f: (p.f ?? []).filter((r) => r.s > 0 && r.s <= s), gk: (p.gk ?? []).filter((r) => r.s > 0 && r.s <= s) }));
    const st = createStats({ league: { publicLeague: async () => f } });
    const known = new Set((await st.players()).players.filter((p) => p.now).map((p) => p.name));
    for (const r of (await st.races()).races) {
      const real = (data.awards[s] ?? []).find((a) => a.award === r.name)?.player;
      const p = real && (await st.player({ name: real }).catch(() => null));
      if (!p || !known.has(p.name)) continue; // no award or no stat line that season
      const h = (hits[r.id] ??= { n: 0, first: 0, top3: 0, top5: 0 });
      const at = r.players.findIndex((x) => x.name === p.name) + 1;
      h.n++;
      if (at === 1) h.first++;
      if (at && at <= 3) h.top3++;
      if (at) h.top5++;
    }
  }
  if (process.env.SHOW) console.log(hits);
  for (const [id, min] of Object.entries({ mvp: 0.9, opoty: 0.9, dpoty: 0.9, gkoty: 0.85, mdia: 0.9 })) assert.ok(hits[id].top3 / hits[id].n >= min, `${id}: ${JSON.stringify(hits[id])}`);
  assert.ok(hits.calvitronic.top3 / hits.calvitronic.n >= 0.65, JSON.stringify(hits.calvitronic));
});

test('the routes need the game key and answer with the contract', async () => {
  const db = await freshDb();
  await importLeague(db, { ...feed(), rosters: {}, draft: {}, transactions: [], league: { name: 'FBL', currentSeason: 3, starCap: 10 } }, { log: () => {} });
  const league = createLeague(db, { resolveNames: null });
  const hub = createHub({ db, league, office: createOffice(db, league, null), linking: null });
  const server = await new Promise((r) => { const x = createApi({ league, hub, gameApiKey: 'k'.repeat(32), logger: { error() {} } }).listen(0, () => r(x)); });
  const get = (path, k = 'k'.repeat(32)) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers: { 'X-FBL-Game-Key': k } });
  try {
    assert.equal((await get('/v1/stats/races', 'no')).status, 401);
    assert.equal((await (await get('/v1/stats/races')).json()).races.length, 7);
    assert.equal((await (await get('/v1/stats/leaders?season=all')).json()).season, 'all');
    assert.equal((await (await get('/v1/stats/leaders?season=best')).json()).season, 'best');
    assert.equal((await (await get('/v1/stats/awards')).json()).awards.length, 2);
    assert.equal((await get('/v1/stats/awards', 'no')).status, 401);
    assert.ok((await (await get('/v1/stats/players')).json()).players.length >= 5);
    assert.equal((await (await get('/v1/stats/player?name=Vet')).json()).name, 'Vet');
    assert.equal((await get('/v1/stats/player?name=Nobody')).status, 404);
    assert.equal((await get('/v1/stats/player?name=a&name=b')).status, 404);
    assert.equal((await get('/v1/stats/leaders?season=77')).status, 400);
    assert.equal((await (await get('/v1/hub?user=1')).json()).stats, true);
  } finally {
    server.closeAllConnections();
    server.close();
    await db.destroy();
  }
});
