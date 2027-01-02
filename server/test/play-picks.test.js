import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, HOUR, MON, world } from './play-helpers.js';
import { weekOf, weekStart } from '../src/play/rules.js';
import { createApi } from '../src/api.js';

const TIP = MON + DAY + 19 * HOUR; // Tuesday 7 PM Eastern
const code = (c) => (e) => e.code === c;
async function open(o) {
  const w = await world(o);
  await w.play.configure({ on: true, regularEnd: '2027-03-28', playoffsFirst: '2027-03-29', playoffsEnd: '2027-04-11' });
  return w;
}
const top = async (w, which = 'season') => Object.fromEntries((await w.play.board(which)).map((r) => [r.id, r.points]));

test('weeks run Monday to Sunday in league time, also across the clock change', () => {
  const w = weekOf(MON);
  assert.equal(weekStart(w), MON);
  assert.equal(weekOf(MON - 1), w - 1);
  assert.equal(weekOf(MON + 7 * DAY - 1), w);
  const spring = weekOf(Date.UTC(2027, 2, 15, 12)); // clocks go forward on 14 March 2027
  assert.equal(weekStart(spring), Date.UTC(2027, 2, 15, 4));
  assert.equal(weekStart(spring) - weekStart(spring - 1), 7 * DAY - HOUR);
});

test('closed until staff open it, and again in a new season', async () => {
  const w = await world();
  await w.link('1');
  const g = await w.schedule('AAA', 'BBB', TIP);
  assert.deepEqual(await w.play.view('1'), { on: false });
  assert.deepEqual(await w.play.publicView(), { on: false });
  await assert.rejects(w.act('1', 'pick', { gameId: g, teamId: 'AAA' }), code('not_open'));
  await assert.rejects(w.play.configure({ on: true }), code('bad_request'));
  await w.play.configure({ on: true, regularEnd: '2027-03-28' });
  await w.act('1', 'pick', { gameId: g, teamId: 'AAA' });
  await w.league.startSeason({ name: 'Season 2' });
  assert.deepEqual(await w.play.view('1'), { on: false });
});

test('picks: linked accounts only, alts play as their main, never against your own team', async () => {
  const w = await open();
  await w.link('1');
  await w.link('2', '10000000000000001');
  const main = await w.linking.getLinkByRoblox('1');
  await w.linking.unlink({ robloxUserId: '2', actor: 'test' });
  await w.link('2', main.discordUserId);
  const g = await w.schedule('AAA', 'BBB', TIP);
  await assert.rejects(w.act('9', 'pick', { gameId: g, teamId: 'AAA' }), code('not_linked'));
  await w.act('1', 'pick', { gameId: g, teamId: 'AAA' });
  await w.act('2', 'pick', { gameId: g, teamId: 'BBB' });
  assert.equal((await w.db('play_picks')).length, 1);
  assert.equal((await w.play.view('2')).games[0].mine.teamId, 'BBB');
  await w.league.sign({ player: 'User1', robloxUserId: '1', team: 'AAA', stars: 3, by: 'test' });
  await assert.rejects(w.act('1', 'pick', { gameId: g, teamId: 'BBB' }), code('own_team'));
  await w.act('1', 'pick', { gameId: g, teamId: 'AAA' });
  await assert.rejects(w.act('1', 'pick', { gameId: g, teamId: 'CCC' }), code('bad_request'));
  await w.act('1', 'pick', { gameId: g });
  assert.equal((await w.db('play_picks')).length, 0);
});

test('picks lock at the real start: on time, moved, postponed, live early and played early', async () => {
  const w = await open();
  for (const u of ['1', '2']) await w.link(u);
  const g = await w.schedule('AAA', 'BBB', TIP);
  const pick = (u, t) => w.act(u, 'pick', { gameId: g, teamId: t });
  await pick('1', 'AAA');
  w.clock.now = TIP;
  await assert.rejects(pick('2', 'BBB'), code('locked'));
  await w.office.rescheduleGame({ id: g, startsAt: TIP + 2 * HOUR, actor: { staff: true } });
  await pick('2', 'BBB');
  await w.office.postponeGame({ id: g, actor: { staff: true } });
  await assert.rejects(pick('2', 'AAA'), code('not_open'));
  await w.office.rescheduleGame({ id: g, startsAt: TIP + 2 * DAY, actor: { staff: true } });
  w.clock.now = TIP + 2 * DAY - 20 * 60_000;
  await pick('2', 'AAA');
  // The arena starts sending the game before its time.
  await w.db.schema.createTable('live_games', (t) => { for (const c of ['id', 'home', 'away', 'status', 'result_id']) t.string(c); t.bigInteger('started_at'); t.bigInteger('updated_at'); });
  await w.db('live_games').insert({ id: 'L', home: 'BBB', away: 'AAA', status: 'live', started_at: w.clock.now, updated_at: w.clock.now });
  await assert.rejects(pick('2', 'BBB'), code('locked'));
  await w.db('live_games').del();
  // A second game, played an hour and a half before its time: the pick made while it was on doesn't count.
  const h = await w.schedule('CCC', 'DDD', TIP + 3 * DAY);
  await w.act('1', 'pick', { gameId: h, teamId: 'CCC' });
  w.clock.now = TIP + 3 * DAY - 100 * 60_000;
  await w.act('2', 'pick', { gameId: h, teamId: 'CCC' });
  w.clock.now = TIP + 3 * DAY - 90 * 60_000;
  await w.result({ home: 'CCC', away: 'DDD', score: [9, 3] });
  // The link to the schedule only reaches an hour ahead, so this one is filed by hand like staff would.
  await w.db('games').where({ id: 'G1' }).update({ schedule_id: h });
  assert.deepEqual(await top(w), { 1: 10, 2: 0 });
  assert.equal((await w.play.view('2')).games.find((x) => x.id === h).mine.result, 'void');
});

test('points: right, double, upset, perfect week, ties and forfeits, and a corrected score', async () => {
  const w = await open();
  const users = ['1', '2', '3', '4', '5', '6'];
  for (const u of users) await w.link(u);
  const games = [];
  for (const [i, [h, a]] of [['AAA', 'BBB'], ['CCC', 'DDD'], ['EEE', 'FFF'], ['AAA', 'CCC']].entries()) games.push(await w.schedule(h, a, TIP + i * 2 * HOUR));
  const pick = (u, i, teamId, star) => w.act(u, 'pick', { gameId: games[i], teamId, star });
  // Game 1: only users 1 and 2 of 6 take AAA. AAA win = an upset.
  for (const u of users) await pick(u, 0, ['1', '2'].includes(u) ? 'AAA' : 'BBB');
  for (const i of [1, 2]) await pick('1', i, ['', 'CCC', 'EEE'][i]);
  await pick('2', 1, 'CCC', true);
  await pick('2', 2, 'FFF', true); // moves the double
  await pick('1', 3, 'AAA');
  assert.deepEqual((await w.play.view('2')).games.map((g) => [g.mine?.star ?? null, g.picks]), [[false, null], [false, null], [true, null], [null, null]]);
  const play1 = async (i, score, more = {}) => {
    w.clock.now = TIP + i * 2 * HOUR + 30 * 60_000;
    const [home, away] = [['AAA', 'BBB'], ['CCC', 'DDD'], ['EEE', 'FFF'], ['AAA', 'CCC']][i];
    await w.result({ home, away, score, gameId: `R${i}`, ...more });
  };
  await play1(0, [5, 4]);
  assert.deepEqual(await top(w), { 1: 15, 2: 15, 3: 0, 4: 0, 5: 0, 6: 0 });
  await assert.rejects(pick('2', 0, 'BBB'), code('locked'));
  await play1(1, [7, 2]);
  await play1(2, [1, 8]);
  await play1(3, [4, 4], { decided: 'TIE' });
  assert.deepEqual(await top(w), { 1: 25, 2: 45, 3: 0, 4: 0, 5: 0, 6: 0 }); // 2: 15 + 10 + 20
  assert.deepEqual((await w.play.view('1')).games.map((g) => g.mine.result), ['right', 'right', 'wrong', 'void']);
  // Staff correct game 3: EEE won after all. User 1 then has every game of the week, which pays once the week is over.
  await play1(2, [8, 1]);
  w.clock.now = TIP + 8 * HOUR;
  assert.equal((await top(w))[1], 35);
  assert.equal((await top(w))[2], 25);
  w.clock.now = MON + 7 * DAY;
  assert.equal((await top(w))[1], 55);
  assert.deepEqual(await top(w, 'week'), {});
  const pub = await w.play.publicView();
  assert.deepEqual(pub.games[0].picks, { AAA: 2, BBB: 4 });
  assert.ok(!('mine' in pub.games[0]));
});

test("a started double can't move, and playoff games pay more and have their own board", async () => {
  const w = await open({ start: Date.UTC(2027, 2, 29, 4) });
  await w.link('1');
  const at = w.clock.now + 19 * HOUR;
  const a = await w.schedule('AAA', 'BBB', at);
  const b = await w.schedule('CCC', 'DDD', at + 3 * HOUR);
  await w.act('1', 'pick', { gameId: a, teamId: 'AAA', star: true });
  w.clock.now = at + 30 * 60_000;
  await assert.rejects(w.act('1', 'pick', { gameId: b, teamId: 'CCC', star: true }), code('locked'));
  await w.act('1', 'pick', { gameId: b, teamId: 'CCC' });
  await w.result({ home: 'AAA', away: 'BBB', score: [3, 1] });
  assert.deepEqual(await top(w, 'playoffs'), { 1: 30 });
  assert.equal((await w.play.view('1')).boards.playoffs.me.rank, 1);
});

test('a hidden week never shows, and the API answers with its own errors', async () => {
  const w = await open();
  await w.link('1');
  const g = await w.schedule('AAA', 'BBB', TIP);
  await w.db('games').where({ id: g }).update({ status: 'planned' });
  const key = 'test-key-0123456789abcdefghijkl';
  const server = createApi({ linking: w.linking, league: w.league, play: w.play, hub: { view: async () => ({ me: {} }), act: async () => '' }, gameApiKey: key }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = async (body) => {
    const r = await fetch(`${base}/v1/play/action`, { method: 'POST', headers: { 'X-FBL-Game-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return [r.status, await r.json()];
  };
  assert.deepEqual((await (await fetch(`${base}/v1/play?user=1`, { headers: { 'X-FBL-Game-Key': key } })).json()).games, []);
  assert.equal((await fetch(`${base}/v1/play?user=1`)).status, 401);
  assert.equal((await send({ user: '1', action: 'pick', gameId: g, teamId: 'AAA' }))[0], 404);
  assert.equal((await send({ user: '1', action: 'constructor' }))[0], 400);
  await w.db('games').where({ id: g }).update({ status: 'scheduled' });
  assert.deepEqual(await send({ user: '1', action: 'pick', gameId: g, teamId: 'AAA' }), [200, { ok: true, message: 'You picked the Alpha Aces.' }]);
  assert.equal((await (await fetch(`${base}/public/play`)).json()).on, true);
  const hub = async () => (await fetch(`${base}/v1/hub?user=1`, { headers: { 'X-FBL-Game-Key': key } })).json();
  assert.equal((await hub()).play, true); // the Play tab shows
  await w.play.configure({ on: false });
  assert.equal('play' in (await hub()), false);
  server.closeAllConnections();
  server.close();
});
