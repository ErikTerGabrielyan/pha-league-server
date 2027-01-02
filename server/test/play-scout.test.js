// The draft room's table: projections from past seasons, awards, and the average draft position.
import assert from 'node:assert/strict';
import test from 'node:test';
import { blendAdp, createScout, perGame, practiceAdp } from '../src/play/scout.js';
import { world } from './play-helpers.js';

const row = (n, x) => ({ n, season: `S${n}`, test: false, team: 'AAA', gp: 10, pts: 50, ast: 20, tka: 20, int: 30, to: 40, shp: 50, ...x });
const page = (x) => ({ seasons: 1, field: { seasons: [], career: null }, goal: { seasons: [] }, awards: [], titles: [], allStar: 0, hof: null, ...x });
const PAGES = {
  1: page({ seasons: 2, field: { seasons: [row(31, { test: true, pts: 900 }), row(30), row(29, { to: null }), row(28, { gp: null, pts: 999 })] }, awards: [{ award: 'Most Valuable Player' }, { award: 'Finals MVP' }, { award: 'Most Valuable Player' }], titles: [{}], allStar: 3, hof: { class: 2 } }),
  2: page({ field: { seasons: [row(20)], career: row(0) } }),
  3: page({ field: { seasons: [row(30, { pts: 0, ast: 0, tka: 0, int: 0, to: 0 })], career: null }, goal: { seasons: [{ n: 30, season: 'S30', test: false, team: 'AAA', gp: 10, sv: 100, ga: 50, svp: 66.7 }] } }),
};
const stats = {
  leaders: async () => ({ seasons: [31, 30, 29, 28, 27, 26].map((n) => ({ n, ...(n === 31 ? { test: true } : {}) })) }),
  player: async ({ id }) => {
    if (!PAGES[id]) throw Object.assign(new Error('none'), { code: 'no_player' });
    return PAGES[id];
  },
};

test('projections: recent real seasons count, test seasons, old ones and games in goal do not', async () => {
  const scout = createScout({ stats });
  const people = ['1', '2', '3', '4'].map((ref) => ({ ref, kind: 'F', name: `P${ref}`, team: 'AAA', stars: null }));
  const past = await scout.pages(people);
  assert.equal(perGame(row(30)).fantasy, 17); // 5 pts, 2 ast, 2 tka, 3 int, 4 to a game
  assert.ok(scout.prior(people[0], past) > 14 && scout.prior(people[0], past) < 17);
  assert.equal(scout.prior(people[1], past), 11); // played long ago
  assert.equal(scout.prior(people[2], past), 11); // a goalkeeper
  assert.equal(scout.prior(people[3], past), 11); // new
  assert.ok(scout.unitPrior(people, past) > 15);
  const l = scout.line(people[0], people, past);
  assert.deepEqual(l.awards, [{ award: 'Most Valuable Player', count: 2 }, { award: 'Finals MVP', count: 1 }]);
  assert.deepEqual([l.last.season, l.last.pts, l.career.pts, l.titles, l.allStar, l.hof], ['S30', 5, 5, 1, 3, true]);
  assert.equal(l.career.to, 4); // only over the season that tracked it
  assert.deepEqual(scout.line({ kind: 'GK', ref: 't:AAA' }, people, past).keepers.map((k) => k.name), ['P3']);
  assert.equal(scout.line(people[3], people, past).last, null);
});

test('ADP: the same every time, better players earlier, and real drafts move it', () => {
  const players = [...Array.from({ length: 20 }, (_, i) => ({ ref: `p${i}`, kind: 'F', projected: 30 - i })), ...['a', 'b', 'c'].map((c) => ({ ref: `t:${c}`, kind: 'GK', projected: 15 }))];
  const adp = practiceAdp(players, 2);
  assert.deepEqual([...adp], [...practiceAdp(players, 2)]);
  assert.ok(adp.get('p0') < adp.get('p5') && adp.get('p5') < adp.get('p19'));
  assert.ok(adp.get('p19') <= 11); // 2 managers make 10 picks
  const real = Object.assign(new Map([['p9', 1]]), { picks: 10 });
  const now = blendAdp(adp, [real, real, real]);
  assert.ok(now.get('p9') < blendAdp(adp, []).get('p9'));
  assert.ok(now.get('p0') > blendAdp(adp, []).get('p0')); // nobody took p0 in those
});

test('the table over a real league, before and after its draft', async () => {
  const w = await world();
  await w.play.configure({ on: true, regularEnd: '2027-03-14' });
  for (const [i, c] of ['AAA', 'BBB', 'CCC'].entries()) for (let k = 1; k <= 4; k++) await w.league.sign({ player: `User${900 + i * 4 + k}`, robloxUserId: String(900 + i * 4 + k), team: c, stars: k, by: 'test' });
  for (const u of ['1', '2']) await w.link(u);
  await w.act('1', 'league_create', { stage: 'season', size: 2, name: [0, 0] });
  const id = (await w.play.view('1')).fantasy.season.id;
  await w.act('2', 'league_join', { code: (await w.play.view('1')).fantasy.season.code });
  const before = await w.play.players('1', 'season');
  assert.equal(before.drafts, 0);
  assert.equal(before.managers, 2);
  assert.equal(before.players.filter((p) => p.kind === 'F').length, 12);
  assert.deepEqual(before.players.map((p) => p.rank), before.players.map((_, i) => i + 1));
  await w.act('1', 'draft_start', { leagueId: id });
  w.clock.now += 20 * 60_000; // the clock makes every pick
  await w.play.fantasy.tick();
  assert.equal((await w.play.players('1', 'season')).drafts, 1);
  await assert.rejects(w.play.players('1', 'nope'), { code: 'bad_request' });
});
